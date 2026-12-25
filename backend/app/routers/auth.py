from __future__ import annotations

from asyncio import to_thread

from app.access import require_role
from app.auth import create_access_token, verify_password
from app.db import json_columns, json_list
from app.fields import Invalid, one_of
from app.login_limit import forget, may_try
from app.routers import routes
from app.schemas import LoginRequest
from app.web import HTTPError, Request, to_json

_USER = json_columns("u", "user_id", "username", "display_name", "role")
# The hash of a random password that was thrown away. No password is known to match it.
NOBODYS_HASH = "$2b$12$86Ze645WBqgnPIVZxn4sk.aKp8eukXuRVkswds198mnVlDNB5QxGS"


@routes.add("POST", "/auth/login", public=True)
async def login(request: Request) -> str:
    body = request.read(LoginRequest)
    user = request.conn.execute(
        "SELECT user_id, role, password_hash FROM users WHERE username = ? AND is_active = 1",
        (body.username,),
    ).fetchone()
    # After the query, which is made again if the database is locked: that is still one try.
    if not may_try(body.username):
        raise HTTPError(429, "嘗試次數太多，請幾分鐘後再試")
    known_hash = user["password_hash"] if user else None
    # An unknown name takes as long as a wrong password, so the time tells nobody which it was.
    # Checking is slow on purpose. It is done aside, so everyone else is answered meanwhile.
    matches = await to_thread(verify_password, body.password, known_hash or NOBODYS_HASH)
    if not matches or not known_hash:
        raise HTTPError(401, "帳號或密碼不正確")
    forget(body.username)
    return to_json(
        {
            "access_token": create_access_token(user["user_id"], known_hash),
            "token_type": "bearer",
            "user_id": user["user_id"],
            "role": user["role"],
        }
    )


@routes.add("GET", "/me")
def me(request: Request) -> str:
    return to_json(request.user)


@routes.add("GET", "/users")
def list_users_by_role(request: Request) -> str:
    role = request.query().get("role")
    if role is None:
        raise Invalid(["query", "role"], "Field required", "missing")
    one_of("Student", "Parent")(role, ["query", "role"])
    require_role(request.user, "Expert", "Admin", detail="只有專家與管理者可以查看使用者")
    return json_list(
        request.conn.execute(
            f"SELECT {_USER} FROM users u WHERE role = ? AND is_active = 1 ORDER BY user_id",
            (role,),
        )
    )
