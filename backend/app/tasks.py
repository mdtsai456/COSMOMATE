"""Reading tasks as the API returns them, and when the sessions of a repeating one are due."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from typing import Literal

from app.db import json_list, json_object

type By = Literal["ta.case_id", "ta.assignment_id", "t.task_id"]

_COLUMNS = (
    "task_id", "assignment_id", "title", "content", "deadline", "is_done", "completed_at",
    "created_at", "updated_at", "is_periodic",
)
_TASK = json_object(
    **{name: f"t.{name}" for name in _COLUMNS},
    assigned_by="ta.assigned_by",
    assigned_by_name="a.display_name",
    assigned_by_role="a.role",
    assigned_at="ta.created_at",
    comment_count="(SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.task_id)",
    unread_comment_count="""(
        SELECT COUNT(*) FROM task_comments tc
        WHERE tc.task_id = t.task_id AND tc.author_id != :user_id
          AND tc.comment_id > COALESCE(
            (SELECT r.last_read_comment_id FROM task_comment_reads r
             WHERE r.user_id = :user_id AND r.task_id = t.task_id), 0)
    )""",
)


def expand_recurring_dates[Day: date](start: Day, times_per_week: int, weeks: int) -> list[Day]:
    """Sessions spread evenly over each week."""
    return [
        start + timedelta(days=week * 7 + session * 7 // times_per_week)
        for week in range(weeks)
        for session in range(times_per_week)
    ]


def _find(conn: sqlite3.Connection, user_id: int, column: By, value: int) -> sqlite3.Cursor:
    return conn.execute(
        f"""
        SELECT {_TASK}
        FROM tasks t
        JOIN task_assignments ta ON ta.assignment_id = t.assignment_id
        JOIN users a ON a.user_id = ta.assigned_by
        WHERE {column} = :value
        ORDER BY t.task_id DESC
        """,
        {"user_id": user_id, "value": value},
    )


def tasks_json(conn: sqlite3.Connection, user_id: int, column: By, value: int) -> str:
    """Matching tasks, newest first, with the comments this user has not read yet."""
    return json_list(_find(conn, user_id, column, value))


def task_json(conn: sqlite3.Connection, user_id: int, task_id: int) -> str:
    return _find(conn, user_id, "t.task_id", task_id).fetchone()[0]
