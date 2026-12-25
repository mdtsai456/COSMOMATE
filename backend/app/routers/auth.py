from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException, status

from app.access import require_role
from app.auth import CurrentUser, create_access_token, hash_password, verify_password
from app.db import Database
from app.login_limit import forget, may_try
from app.schemas import LoginRequest, LoginResponse, UserOut

router = APIRouter(tags=["auth"])
NOBODYS_HASH = hash_password("nobody")


@router.post("/auth/login")
def login(body: LoginRequest, conn: Database) -> LoginResponse:
    if not may_try(body.username):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "嘗試次數太多，請幾分鐘後再試")
    user = conn.execute(
        "SELECT user_id, role, password_hash FROM users WHERE username = ? AND is_active = 1",
        (body.username,),
    ).fetchone()
    known_hash = user["password_hash"] if user else None
    # An unknown name takes as long as a wrong password, so the time tells nobody which it was.
    if not verify_password(body.password, known_hash or NOBODYS_HASH) or not known_hash:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "帳號或密碼不正確")
    forget(body.username)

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
    require_role(user, "Expert", "Admin", detail="只有專家與管理者可以查看使用者")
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
