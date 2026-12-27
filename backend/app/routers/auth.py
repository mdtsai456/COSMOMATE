from __future__ import annotations

import sqlite3
from asyncio import to_thread

from app.access import require_role
from app.auth import create_access_token, hash_new_password, login_cookie, verify_password
from app.db import json_columns, json_list
from app.fields import Invalid, one_of
from app.login_limit import forget, may_try
from app.routers import routes
from app.schemas import LoginRequest, PasswordChangeRequest
from app.users import change_user
from app.web import HTTPError, Request, Response

_USER = json_columns("u", "user_id", "username", "display_name", "role")
# The hash of a random password that was thrown away. No password is known to match it.
NOBODYS_HASH = "$2b$12$86Ze645WBqgnPIVZxn4sk.aKp8eukXuRVkswds198mnVlDNB5QxGS"


@routes.add("POST", "/auth/login", public=True)
async def login(request: Request) -> Response:
    body = request.read(LoginRequest)
    user = request.conn.execute(
        "SELECT user_id, password_hash FROM users WHERE username = ? AND is_active = 1",
        (body.username,),
    ).fetchone()
    if not may_try(body.username):
        raise HTTPError(429, "嘗試次數太多，請幾分鐘後再試")
    known_hash = user["password_hash"] if user else None
    # An unknown name takes as long as a wrong password, so the time tells nobody which it was.
    # Checking is slow on purpose. It is done aside, so everyone else is answered meanwhile.
    matches = await to_thread(verify_password, body.password, known_hash or NOBODYS_HASH)
    if not matches or not known_hash:
        raise HTTPError(401, "帳號或密碼不正確")
    forget(body.username)
    token = create_access_token(user["user_id"], known_hash)
    return Response(status=204, headers=login_cookie(request, token))


@routes.add("POST", "/auth/logout", public=True)
def logout(request: Request) -> Response:
    return Response(status=204, headers=login_cookie(request, ""))


def _password_hash(conn: sqlite3.Connection, user_id: int) -> str:
    return conn.execute(
        "SELECT password_hash FROM users WHERE user_id = ?", (user_id,)
    ).fetchone()["password_hash"]


@routes.add("POST", "/me/password")
async def change_password(request: Request) -> Response:
    """Ends every login of the user but this one, which goes on with a new cookie."""
    user, conn = request.user, request.conn
    body = request.read(PasswordChangeRequest)
    if not may_try(user["username"]):
        raise HTTPError(429, "嘗試次數太多，請幾分鐘後再試")
    known_hash = _password_hash(conn, user["user_id"])
    if not await to_thread(verify_password, body.current, known_hash):
        raise HTTPError(403, "目前的密碼不正確")
    forget(user["username"])
    new_hash = await to_thread(hash_new_password, body.new)
    # Hashing takes a while. A password an Admin gave the account meanwhile is there to stay.
    if _password_hash(conn, user["user_id"]) != known_hash:
        raise HTTPError(401, "登入已失效，請重新登入")
    change_user(conn, user["user_id"], password_hash=new_hash)
    conn.commit()
    return Response(status=204, headers=login_cookie(request, create_access_token(user["user_id"], new_hash)))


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
