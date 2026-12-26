"""What a case remembers about its tasks, comments and moods."""

from __future__ import annotations

import sqlite3
from datetime import timedelta
from typing import Any, Literal

from app import taiwan
from app.db import json_columns, json_list, json_object

_PEOPLE = {
    name: f"v.{name}"
    for name in (
        "case_id", "case_name", "student_id", "student_name", "parent_id", "parent_name",
        "expert_id", "expert_name", "created_at",
    )
}
_CASE = json_object(**_PEOPLE)
# How far back a case tells of its moods beside the others: two weeks, to compare one with the other.
GLANCE_DAYS = 14
# What is overdue for longer than this is no news. It stays in the list of tasks.
OVERDUE_DAYS = 7
_AT_A_GLANCE = json_object(
    **_PEOPLE,
    overdue_count="COALESCE(g.overdue, 0)",
    today_count="COALESCE(g.today, 0)",
    today_done_count="COALESCE(g.today_done, 0)",
    unread_comment_count="COALESCE(u.unread, 0)",
    recent_moods="""json((
        SELECT json_group_array(json_object('entry_date', m.entry_date, 'mood', m.mood))
        FROM mood_journals m WHERE m.case_id = v.case_id AND m.entry_date > :moods_after
    ))""",
    # Over all of the student's cases, those of deleted tasks among them: their level is one.
    student_done_count="""(
        SELECT SUM(c.removed_done_count) FROM cases c WHERE c.student_id = v.student_id
    ) + (
        SELECT COUNT(*) FROM cases c
        JOIN task_assignments ta ON ta.case_id = c.case_id
        JOIN tasks t ON t.assignment_id = ta.assignment_id
        WHERE c.student_id = v.student_id AND t.completed_at IS NOT NULL
    )""",
)
_MOOD = json_columns("m", "journal_id", "case_id", "entry_date", "mood", "note")
_THEIRS = "(student_id = :id OR parent_id = :id OR expert_id = :id)"


def all_cases_json(conn: sqlite3.Connection) -> str:
    """Every case, newest first: who is in it, and nothing of what they do there."""
    return json_list(conn.execute(f"SELECT {_CASE} FROM v_case_details v ORDER BY case_id DESC"))


def cases_json(conn: sqlite3.Connection, member_id: int, case_id: int | None = None) -> str:
    """The cases someone belongs to, or that one of them, newest first, each with how it is going."""
    now = taiwan.now()
    values: dict[str, Any] = {
        "id": member_id,
        "case_id": case_id,
        "now": taiwan.as_deadline(now),
        "today": now.date().isoformat(),
        "moods_after": (now.date() - timedelta(days=GLANCE_DAYS)).isoformat(),
        "overdue_after": taiwan.as_deadline(now - timedelta(days=OVERDUE_DAYS)),
        "midnight": taiwan.midnight_in_utc(now),
    }
    # A day's tasks are those due on it, and those of any other day that were finished on it.
    finished_today = "date(t.completed_at, '+8 hours') = :today"
    of_today = f"(date(t.deadline) IS :today OR {finished_today})"
    return json_list(
        conn.execute(
            f"""
            WITH mine AS (
                SELECT case_id FROM cases
                WHERE {_THEIRS} AND (:case_id IS NULL OR case_id = :case_id)
            ), g AS (
                SELECT ta.case_id,
                       SUM(t.completed_at IS NULL AND t.deadline >= :overdue_after AND t.deadline < :now)
                           AS overdue,
                       SUM({of_today}) AS today,
                       SUM({of_today} AND t.completed_at IS NOT NULL) AS today_done
                FROM mine
                JOIN task_assignments ta USING (case_id)
                JOIN tasks t USING (assignment_id)
                -- All else counts for nothing here, and there is more of it every day.
                WHERE t.deadline >= :overdue_after OR t.completed_at >= :midnight
                GROUP BY ta.case_id
            ), u AS (
                SELECT ta.case_id, COUNT(*) AS unread
                FROM mine
                JOIN task_assignments ta USING (case_id)
                JOIN tasks t USING (assignment_id)
                JOIN task_comments tc USING (task_id)
                LEFT JOIN task_comment_reads r ON r.task_id = t.task_id AND r.user_id = :id
                WHERE tc.author_id != :id AND tc.comment_id > COALESCE(r.last_read_comment_id, 0)
                GROUP BY ta.case_id
            )
            SELECT {_AT_A_GLANCE}
            FROM mine
            JOIN v_case_details v USING (case_id)
            LEFT JOIN g USING (case_id)
            LEFT JOIN u USING (case_id)
            ORDER BY case_id DESC
            """,
            values,
        )
    )


def hand_over(conn: sqlite3.Connection, case: sqlite3.Row, expert_id: int) -> None:
    """Gives a case another expert. The one before is told of it no more, and what was said in it
    before is no news to the one who comes."""
    ids = {"case_id": case["case_id"], "before": case["expert_id"], "now": expert_id}
    conn.execute("UPDATE cases SET expert_id = :now WHERE case_id = :case_id", ids)
    conn.execute("DELETE FROM notifications WHERE case_id = :case_id AND user_id = :before", ids)
    conn.execute(
        """
        INSERT INTO task_comment_reads (user_id, task_id, last_read_comment_id)
        SELECT :now, t.task_id, MAX(tc.comment_id)
        FROM task_assignments ta
        JOIN tasks t USING (assignment_id)
        JOIN task_comments tc USING (task_id)
        WHERE ta.case_id = :case_id
        GROUP BY t.task_id
        ON CONFLICT (user_id, task_id) DO UPDATE SET
            last_read_comment_id = excluded.last_read_comment_id
        """,
        ids,
    )


def moods_json(conn: sqlite3.Connection, case_id: int) -> str:
    """The moods of a bit more than a year, which is as far back as one can be written."""
    return json_list(
        conn.execute(
            f"""
            SELECT {_MOOD} FROM mood_journals m
            WHERE case_id = ? ORDER BY entry_date DESC LIMIT 400
            """,
            (case_id,),
        )
    )


def mood_json(conn: sqlite3.Connection, case_id: int, day: str) -> str:
    found = conn.execute(
        f"SELECT {_MOOD} FROM mood_journals m WHERE case_id = ? AND entry_date = ?", (case_id, day)
    )
    return found.fetchone()[0]


def keep_done_count(
    conn: sqlite3.Connection, column: Literal["ta.case_id", "t.task_id"], value: int
) -> None:
    """Before tasks are deleted: the finished ones still count towards the student's level."""
    conn.execute(
        f"""
        UPDATE cases SET removed_done_count = removed_done_count + going.done
        FROM (
            SELECT ta.case_id, COUNT(*) AS done
            FROM tasks t
            JOIN task_assignments ta ON ta.assignment_id = t.assignment_id
            WHERE {column} = ? AND t.completed_at IS NOT NULL
            GROUP BY ta.case_id
        ) AS going
        WHERE cases.case_id = going.case_id
        """,
        (value,),
    )
