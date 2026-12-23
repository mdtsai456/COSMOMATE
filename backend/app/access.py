"""Who may see and change what: every case or task is looked up through here."""

from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import HTTPException, status


def _is_member(row: sqlite3.Row, user: dict[str, Any]) -> bool:
    return user["user_id"] in (row["student_id"], row["parent_id"], row["expert_id"])


def require_role(user: dict[str, Any], *roles: str, detail: str) -> None:
    if user["role"] not in roles:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail)


def require_case(conn: sqlite3.Connection, case_id: int, user: dict[str, Any]) -> sqlite3.Row:
    """The case, or 404 for anyone who is not its student, parent or expert."""
    case = conn.execute("SELECT * FROM v_case_details WHERE case_id = ?", (case_id,)).fetchone()
    if case is None or not _is_member(case, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found")
    return case


def require_task(conn: sqlite3.Connection, task_id: int, user: dict[str, Any]) -> sqlite3.Row:
    """The task with its case, or 404 for anyone outside that case."""
    task = conn.execute("SELECT * FROM v_task_details WHERE task_id = ?", (task_id,)).fetchone()
    if task is None or not _is_member(task, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    return task


def require_assigned_task(
    conn: sqlite3.Connection, task_id: int, user: dict[str, Any]
) -> sqlite3.Row:
    """The task, for the person who assigned it."""
    task = require_task(conn, task_id, user)
    if task["assigned_by"] != user["user_id"]:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the original assigner can modify this task"
        )
    return task
