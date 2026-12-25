from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.access import require_case, require_role
from app.auth import CurrentUser
from app.cases import keep_done_count, record_change
from app.db import Database
from app.schemas import CaseCreateRequest, CaseOut, Id, TaskOut
from app.tasks import fetch_tasks

router = APIRouter(prefix="/cases", tags=["cases"])


@router.get("", response_model=list[CaseOut])
def list_cases(user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    """The cases the user belongs to. An Admin belongs to none."""
    rows = conn.execute(
        """
        SELECT * FROM v_case_details
        WHERE ? IN (student_id, parent_id, expert_id)
        ORDER BY case_id DESC
        """,
        (user["user_id"],),
    )
    return [dict(row) for row in rows]


def _require_active_user(
    conn: sqlite3.Connection, user_id: int, role: str, role_name: str
) -> None:
    found = conn.execute(
        "SELECT 1 FROM users WHERE user_id = ? AND role = ? AND is_active = 1", (user_id, role)
    ).fetchone()
    if found is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"請選擇一位啟用中的{role_name}")


@router.post("", response_model=CaseOut, status_code=status.HTTP_201_CREATED)
def create_case(body: CaseCreateRequest, user: CurrentUser, conn: Database) -> dict[str, Any]:
    require_role(user, "Expert", detail="只有專家可以新增 Case")
    _require_active_user(conn, body.student_id, "Student", "學生")
    _require_active_user(conn, body.parent_id, "Parent", "家長")

    conn.execute(
        """
        INSERT INTO student_parent_links (student_id, parent_id)
        VALUES (?, ?)
        ON CONFLICT DO NOTHING
        """,
        (body.student_id, body.parent_id),
    )
    try:
        created = conn.execute(
            """
            INSERT INTO cases (case_name, student_id, parent_id, expert_id)
            VALUES (?, ?, ?, ?)
            """,
            (body.case_name, body.student_id, body.parent_id, user["user_id"]),
        )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "這位學生與家長已經有一個 Case"
        ) from exc
    conn.commit()
    return dict(require_case(conn, created.lastrowid, user))


@router.get("/{case_id}/tasks", response_model=list[TaskOut])
def list_case_tasks(case_id: Id, user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    require_case(conn, case_id, user)
    return fetch_tasks(conn, user["user_id"], "ta.case_id", case_id)


@router.delete("/{case_id}/tasks", status_code=status.HTTP_204_NO_CONTENT)
def clear_case_tasks(case_id: Id, user: CurrentUser, conn: Database) -> None:
    require_case(conn, case_id, user)
    require_role(user, "Expert", detail="只有本案專家可以清空紀錄")
    keep_done_count(conn, "ta.case_id", case_id)
    # Tasks, their comments and their notifications go with the assignments.
    conn.execute("DELETE FROM task_assignments WHERE case_id = ?", (case_id,))
    record_change(conn, case_id)
    conn.commit()
