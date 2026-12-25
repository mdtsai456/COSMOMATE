"""Reading tasks as the API returns them, and when the sessions of a repeating one are due."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from typing import Any, Literal


def expand_recurring_dates[Day: date](start: Day, times_per_week: int, weeks: int) -> list[Day]:
    """Sessions spread evenly over each week."""
    return [
        start + timedelta(days=week * 7 + session * 7 // times_per_week)
        for week in range(weeks)
        for session in range(times_per_week)
    ]


def fetch_tasks(
    conn: sqlite3.Connection,
    user_id: int,
    column: Literal["ta.case_id", "ta.assignment_id", "t.task_id"],
    value: int,
) -> list[dict[str, Any]]:
    """Matching tasks, newest first, with the comments this user has not read yet."""
    rows = conn.execute(
        f"""
        SELECT
            t.*,
            ta.assigned_by,
            ta.created_at AS assigned_at,
            a.display_name AS assigned_by_name,
            a.role AS assigned_by_role,
            (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.task_id) AS comment_count,
            (
                SELECT COUNT(*)
                FROM task_comments tc
                WHERE tc.task_id = t.task_id
                  AND tc.author_id != :user_id
                  AND tc.comment_id > COALESCE(
                    (
                        SELECT r.last_read_comment_id
                        FROM task_comment_reads r
                        WHERE r.user_id = :user_id AND r.task_id = t.task_id
                    ),
                    0
                  )
            ) AS unread_comment_count
        FROM tasks t
        JOIN task_assignments ta ON ta.assignment_id = t.assignment_id
        JOIN users a ON a.user_id = ta.assigned_by
        WHERE {column} = :value
        ORDER BY t.task_id DESC
        """,
        {"user_id": user_id, "value": value},
    )
    return [dict(row) for row in rows]


def fetch_task(conn: sqlite3.Connection, user_id: int, task_id: int) -> dict[str, Any]:
    return fetch_tasks(conn, user_id, "t.task_id", task_id)[0]
