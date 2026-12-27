from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta
from typing import Literal

from app.db import json_list, json_object
from app.taiwan import as_deadline

type NotificationType = Literal["task_assigned", "task_completed", "task_commented"]

REMIND_BEFORE = timedelta(minutes=30)

_NOTIFICATION = json_object(
    **{name: f"n.{name}" for name in (
        "notification_id", "type", "task_id", "case_id", "is_read", "created_at"
    )},
    actor_name="a.display_name",
    actor_role="a.role",
    task_title="t.title",
    deadline="t.deadline",
    # How many tasks it is about: all that are left of an assignment, or still open at a deadline.
    task_count="""CASE n.type
        WHEN 'task_assigned'
        THEN (SELECT COUNT(*) FROM tasks s WHERE s.assignment_id = t.assignment_id)
        WHEN 'task_due'
        THEN (SELECT COUNT(*) FROM tasks s JOIN task_assignments ta USING (assignment_id)
              WHERE ta.case_id = n.case_id AND s.deadline = t.deadline AND s.completed_at IS NULL)
        ELSE 1 END""",
)


def notify_case(
    conn: sqlite3.Connection,
    kind: NotificationType,
    case: sqlite3.Row,
    task_id: int,
    actor_id: int,
) -> None:
    """Tell everyone in the case except the person who acted."""
    members = (case["student_id"], case["parent_id"], case["expert_id"])
    conn.executemany(
        """
        INSERT INTO notifications (user_id, type, task_id, case_id, actor_id)
        VALUES (?, ?, ?, ?, ?)
        """,
        [
            (member, kind, task_id, case["case_id"], actor_id)
            for member in members
            if member != actor_id
        ],
    )


def notify_comment(
    conn: sqlite3.Connection, task: sqlite3.Row, task_id: int, actor_id: int
) -> None:
    """Each member hears of a task's comments once: the newest takes the place of the one before."""
    conn.execute(
        """
        DELETE FROM notifications
        WHERE task_id = ? AND type = 'task_commented' AND user_id != ?
        """,
        (task_id, actor_id),
    )
    notify_case(conn, "task_commented", task, task_id, actor_id)


def hand_on_assignment_news(conn: sqlite3.Connection, task: sqlite3.Row) -> None:
    """An assignment is told once, with one of its tasks. Before that one goes, another takes over."""
    conn.execute(
        """
        UPDATE notifications SET task_id = heir.task_id
        FROM (
            SELECT task_id FROM tasks
            WHERE assignment_id = :assignment_id AND task_id != :task_id
            ORDER BY task_id LIMIT 1
        ) AS heir
        WHERE notifications.task_id = :task_id AND type = 'task_assigned'
        """,
        {"assignment_id": task["assignment_id"], "task_id": task["task_id"]},
    )


def notifications_json(conn: sqlite3.Connection, user_id: int, unread_only: bool = False) -> str:
    """The latest hundred, newest first."""
    return json_list(
        conn.execute(
            f"""
            SELECT {_NOTIFICATION}
            FROM notifications n
            JOIN users a ON a.user_id = n.actor_id
            JOIN tasks t ON t.task_id = n.task_id
            WHERE n.user_id = ? AND (n.is_read = 0 OR NOT ?)
            ORDER BY n.notification_id DESC
            LIMIT 100
            """,
            (user_id, unread_only),
        )
    )


def remind_of_due_tasks(conn: sqlite3.Connection, now: datetime) -> int:
    """Tells a student, once, of the tasks of a case that are due soon at the same time.
    Returns how many reminders that made."""
    return conn.execute(
        """
        INSERT INTO notifications (user_id, type, task_id, case_id, actor_id)
        SELECT c.student_id, 'task_due', MIN(t.task_id), c.case_id, ta.assigned_by
        FROM tasks t
        JOIN task_assignments ta USING (assignment_id)
        JOIN cases c USING (case_id)
        WHERE t.completed_at IS NULL AND t.deadline > :now AND t.deadline <= :soon
          AND NOT EXISTS (
            SELECT 1 FROM notifications n JOIN tasks told ON told.task_id = n.task_id
            WHERE n.type = 'task_due' AND n.case_id = c.case_id AND told.deadline = t.deadline
          )
        GROUP BY c.case_id, t.deadline
        """,
        {"now": as_deadline(now), "soon": as_deadline(now + REMIND_BEFORE)},
    ).rowcount


def hand_on_due_news(conn: sqlite3.Connection, going: list[int]) -> None:
    """Before tasks are deleted or get another deadline: a reminder is not about them any more.
    Another task still open at that time takes it over, or else it goes."""
    told = conn.execute(
        """
        SELECT n.notification_id, (
            SELECT MIN(s.task_id) FROM tasks s JOIN task_assignments ta USING (assignment_id)
            WHERE ta.case_id = n.case_id AND s.deadline = t.deadline
              AND s.completed_at IS NULL
              AND s.task_id NOT IN (SELECT value FROM json_each(:going))
        ) AS heir
        FROM notifications n JOIN tasks t ON t.task_id = n.task_id
        WHERE n.type = 'task_due' AND t.task_id IN (SELECT value FROM json_each(:going))
        """,
        {"going": json.dumps(going)},
    ).fetchall()
    for row in told:
        if row["heir"] is None:
            conn.execute(
                "DELETE FROM notifications WHERE notification_id = ?", (row["notification_id"],)
            )
        else:
            conn.execute(
                "UPDATE notifications SET task_id = ? WHERE notification_id = ?",
                (row["heir"], row["notification_id"]),
            )


def remind_again(conn: sqlite3.Connection, case_id: int, deadline: str | None) -> None:
    """Before a task is moved to a time that was reminded of: that reminder did not tell of it."""
    conn.execute(
        """
        DELETE FROM notifications
        WHERE type = 'task_due' AND case_id = ?
          AND task_id IN (SELECT task_id FROM tasks WHERE deadline = ?)
        """,
        (case_id, deadline),
    )


def forget_due_news(conn: sqlite3.Connection, task_id: int) -> None:
    """Once a task is finished, a reminder that names it names another still open at that time.
    When nothing is left to do then, the reminder is as good as read."""
    conn.execute(
        """
        UPDATE notifications SET task_id = COALESCE((
            SELECT MIN(s.task_id) FROM tasks s JOIN task_assignments ta USING (assignment_id)
            WHERE ta.case_id = notifications.case_id AND s.completed_at IS NULL
              AND s.deadline = (SELECT deadline FROM tasks WHERE task_id = :task_id)
        ), task_id)
        WHERE type = 'task_due' AND task_id = :task_id
        """,
        {"task_id": task_id},
    )
    conn.execute(
        """
        UPDATE notifications SET is_read = 1
        WHERE is_read = 0 AND notification_id IN (
            SELECT n.notification_id
            FROM tasks done
            JOIN task_assignments ta ON ta.assignment_id = done.assignment_id
            JOIN notifications n ON n.case_id = ta.case_id AND n.type = 'task_due'
            JOIN tasks told ON told.task_id = n.task_id AND told.deadline = done.deadline
            WHERE done.task_id = :task_id AND NOT EXISTS (
                SELECT 1 FROM tasks left_over JOIN task_assignments la USING (assignment_id)
                WHERE la.case_id = ta.case_id AND left_over.deadline = done.deadline
                  AND left_over.completed_at IS NULL
            )
        )
        """,
        {"task_id": task_id},
    )


def recall_due_news(conn: sqlite3.Connection, task: sqlite3.Row, now: datetime) -> None:
    """Once a task is taken back, there is something to do again at its deadline, unless that is over.
    A reminder that names a finished task names this one instead."""
    conn.execute(
        """
        UPDATE notifications SET is_read = 0, task_id = (
            SELECT IIF(t.completed_at IS NULL, t.task_id, :task_id)
            FROM tasks t WHERE t.task_id = notifications.task_id
        )
        WHERE type = 'task_due' AND case_id = :case_id AND :deadline > :now
          AND (SELECT deadline FROM tasks t WHERE t.task_id = notifications.task_id) = :deadline
        """,
        {
            "task_id": task["task_id"], "case_id": task["case_id"],
            "deadline": task["deadline"], "now": as_deadline(now),
        },
    )
