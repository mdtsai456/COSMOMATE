from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException, status

from app.access import require_role
from app.auth import CurrentUser, create_access_token, verify_password
from app.db import Database
from app.schemas import LoginRequest, LoginResponse, UserOut

router = APIRouter(tags=["auth"])


@router.post("/auth/login")
def login(body: LoginRequest, conn: Database) -> LoginResponse:
    user = conn.execute(
        "SELECT user_id, role, password_hash FROM users WHERE username = ? AND is_active = 1",
        (body.username,),
    ).fetchone()
    if (
        user is None
        or not user["password_hash"]
        or not verify_password(body.password, user["password_hash"])
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid username or password")

    return LoginResponse(
        access_token=create_access_token(user["user_id"], user["role"]),
        user_id=user["user_id"],
        role=user["role"],
    )


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> dict[str, Any]:
    return user


@router.get("/users", response_model=list[UserOut])
def list_users_by_role(
    user: CurrentUser, conn: Database, role: Literal["Student", "Parent"]
) -> list[dict[str, Any]]:
    require_role(user, "Expert", "Admin", detail="Only Expert or Admin can list users")
    rows = conn.execute(
        """
        SELECT user_id, username, display_name, role
        FROM users
        WHERE role = ? AND is_active = 1
        ORDER BY user_id
        """,
        (role,),
    )
    return [dict(row) for row in rows]
