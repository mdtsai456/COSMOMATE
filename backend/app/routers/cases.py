from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.access import require_case, require_role
from app.auth import CurrentUser
from app.db import Database
from app.schemas import CaseCreateRequest, CaseOut, TaskOut
from app.tasks import fetch_tasks

router = APIRouter(prefix="/cases", tags=["cases"])


@router.get("", response_model=list[CaseOut])
def list_cases(user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    require_role(user, "Student", "Parent", "Expert", detail="Unknown role")
    rows = conn.execute(
        """
        SELECT * FROM v_case_details
        WHERE ? IN (student_id, parent_id, expert_id)
        ORDER BY case_id DESC
        """,
        (user["user_id"],),
    )
    return [dict(row) for row in rows]


def _require_active_user(conn: sqlite3.Connection, user_id: int, role: str) -> None:
    found = conn.execute(
        "SELECT 1 FROM users WHERE user_id = ? AND role = ? AND is_active = 1", (user_id, role)
    ).fetchone()
    if found is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"{role.lower()}_id must be an active {role}"
        )


@router.post("", response_model=CaseOut, status_code=status.HTTP_201_CREATED)
def create_case(body: CaseCreateRequest, user: CurrentUser, conn: Database) -> dict[str, Any]:
    require_role(user, "Expert", detail="Only Expert can create a case")
    _require_active_user(conn, body.student_id, "Student")
    _require_active_user(conn, body.parent_id, "Parent")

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
            (
                (body.case_name or "").strip() or None,
                body.student_id,
                body.parent_id,
                user["user_id"],
            ),
        )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A case already exists for this student and parent"
        ) from exc
    conn.commit()
    return dict(require_case(conn, created.lastrowid, user))


@router.get("/{case_id}/tasks", response_model=list[TaskOut])
def list_case_tasks(case_id: int, user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    require_case(conn, case_id, user)
    return fetch_tasks(conn, user["user_id"], "ta.case_id", case_id)


@router.delete("/{case_id}/tasks", status_code=status.HTTP_204_NO_CONTENT)
def clear_case_tasks(case_id: int, user: CurrentUser, conn: Database) -> None:
    require_case(conn, case_id, user)
    require_role(user, "Expert", detail="Only this case's Expert can clear history")
    # Tasks, their comments and their notifications go with the assignments.
    conn.execute("DELETE FROM task_assignments WHERE case_id = ?", (case_id,))
    conn.commit()
