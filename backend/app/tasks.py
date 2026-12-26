"""Reading tasks as the API returns them, and when the sessions of a repeating one are due."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from typing import Literal

from app.db import json_list, json_object

type By = Literal["ta.case_id", "ta.assignment_id", "t.task_id"]

_COLUMNS = (
    "task_id", "assignment_id", "title", "content", "deadline", "is_done", "completed_at",
    "created_at", "is_periodic",
)
_TASK = json_object(
    **{name: f"t.{name}" for name in _COLUMNS},
    assigned_by="ta.assigned_by",
    assigned_by_name="a.display_name",
    assigned_by_role="a.role",
    comment_count="(SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.task_id)",
    unread_comment_count="""(
        SELECT COUNT(*) FROM task_comments tc
        WHERE tc.task_id = t.task_id AND tc.author_id != :user_id
          AND tc.comment_id > COALESCE(
            (SELECT r.last_read_comment_id FROM task_comment_reads r
             WHERE r.user_id = :user_id AND r.task_id = t.task_id), 0)
    )""",
)


_COMMENT = json_object(
    **{name: f"tc.{name}" for name in (
        "comment_id", "task_id", "parent_comment_id", "content", "created_at"
    )},
    author_name="u.display_name",
    author_role="u.role",
)


def expand_recurring_dates[Day: date](start: Day, weekdays: list[int], weeks: int) -> list[Day]:
    """Each of the weekdays, 1 for Monday, in the `weeks` weeks that begin with `start`."""
    days = (start + timedelta(days=number) for number in range(weeks * 7))
    return [day for day in days if day.isoweekday() in weekdays]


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


def comments_json(conn: sqlite3.Connection, case_id: int) -> str:
    """The comments on all tasks of a case, oldest first. A reply names the one it answers."""
    return json_list(
        conn.execute(
            f"""
            SELECT {_COMMENT}
            FROM task_assignments ta
            JOIN tasks t ON t.assignment_id = ta.assignment_id
            JOIN task_comments tc ON tc.task_id = t.task_id
            JOIN users u ON u.user_id = tc.author_id
            WHERE ta.case_id = ?
            ORDER BY tc.comment_id
            """,
            (case_id,),
        )
    )


def comment_json(conn: sqlite3.Connection, comment_id: int) -> str:
    found = conn.execute(
        f"""
        SELECT {_COMMENT} FROM task_comments tc JOIN users u ON u.user_id = tc.author_id
        WHERE tc.comment_id = ?
        """,
        (comment_id,),
    )
    return found.fetchone()[0]
