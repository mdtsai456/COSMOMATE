"""Who may see and change what: every case or task is looked up through here."""

from __future__ import annotations

import sqlite3
from typing import Any

from app.web import HTTPError


def _is_member(row: sqlite3.Row, user: dict[str, Any]) -> bool:
    return user["user_id"] in (row["student_id"], row["parent_id"], row["expert_id"])


def require_role(user: dict[str, Any], *roles: str, detail: str) -> None:
    if user["role"] not in roles:
        raise HTTPError(403, detail)


def require_active_user(
    conn: sqlite3.Connection, user_id: int, role: str, role_name: str
) -> None:
    found = conn.execute(
        "SELECT 1 FROM users WHERE user_id = ? AND role = ? AND is_active = 1", (user_id, role)
    ).fetchone()
    if found is None:
        raise HTTPError(400, f"請選擇一位啟用中的{role_name}")


def require_assigner(
    case: sqlite3.Row, assigned_by: int, user: dict[str, Any], *, detail: str
) -> None:
    """What the parent assigned is theirs to change. All else is the expert's, whoever that is by now:
    a case can be handed to another."""
    theirs = case["parent_id"] if assigned_by == case["parent_id"] else case["expert_id"]
    if user["user_id"] != theirs:
        raise HTTPError(403, detail)


def require_case(conn: sqlite3.Connection, case_id: int, user: dict[str, Any]) -> sqlite3.Row:
    """The case, or 404 for anyone who is not its student, parent or expert."""
    case = conn.execute("SELECT * FROM cases WHERE case_id = ?", (case_id,)).fetchone()
    if case is None or not _is_member(case, user):
        raise HTTPError(404, "找不到這個 Case")
    return case


def require_task(conn: sqlite3.Connection, task_id: int, user: dict[str, Any]) -> sqlite3.Row:
    """The task and who is in its case, or 404 for anyone outside that case."""
    task = conn.execute(
        """
        SELECT t.task_id, t.assignment_id, t.deadline, t.completed_at, ta.assigned_by,
               c.case_id, c.student_id, c.parent_id, c.expert_id
        FROM tasks t
        JOIN task_assignments ta ON ta.assignment_id = t.assignment_id
        JOIN cases c ON c.case_id = ta.case_id
        WHERE t.task_id = ?
        """,
        (task_id,),
    ).fetchone()
    if task is None or not _is_member(task, user):
        raise HTTPError(404, "找不到這個任務")
    return task


def require_assigned_task(
    conn: sqlite3.Connection, task_id: int, user: dict[str, Any]
) -> sqlite3.Row:
    """The task, for the person who may change it."""
    task = require_task(conn, task_id, user)
    require_assigner(task, task["assigned_by"], user, detail="只有指派這個任務的人可以修改")
    return task
