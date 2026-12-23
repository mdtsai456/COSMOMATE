from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.access import require_role
from app.auth import CurrentUser
from app.db import Database
from app.schemas import AdminUserOut, CaseOut, Role


def require_admin(user: CurrentUser) -> None:
    require_role(user, "Admin", detail="Admin access required")


router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("/users", response_model=list[AdminUserOut])
def list_all_users(conn: Database, role: Role | None = None) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT user_id, username, display_name, role, email, is_active, created_at
        FROM users
        WHERE :role IS NULL OR role = :role
        ORDER BY user_id
        """,
        {"role": role},
    )
    return [dict(row) for row in rows]


@router.get("/cases", response_model=list[CaseOut])
def list_all_cases(conn: Database) -> list[dict[str, Any]]:
    rows = conn.execute("SELECT * FROM v_case_details ORDER BY case_id DESC")
    return [dict(row) for row in rows]
