from __future__ import annotations

import sqlite3
from typing import Literal


def notify_case(
    conn: sqlite3.Connection,
    kind: Literal["task_assigned", "task_completed"],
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
