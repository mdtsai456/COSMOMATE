from __future__ import annotations

from asyncio import to_thread
from typing import Any

from app.access import require_active_user, require_role
from app.auth import hash_new_password
from app.cases import hand_over
from app.routers import routes
from app.schemas import CaseUpdateRequest, UserCreateRequest, UserUpdateRequest
from app.users import add_user, change_user, user_json
from app.web import HTTPError, Request


def _require_admin(request: Request) -> None:
    require_role(request.user, "Admin", detail="需要管理者權限")


@routes.add("POST", "/admin/users", status=201)
async def create_user(request: Request) -> str:
    _require_admin(request)
    body = request.read(UserCreateRequest)
    password_hash = await to_thread(hash_new_password, body.password)
    conn = request.conn
    user_id = add_user(conn, body.username, body.display_name, body.role, password_hash)
    if user_id is None:
        raise HTTPError(409, f"帳號 {body.username} 已經存在")
    conn.commit()
    return user_json(conn, user_id)


@routes.add("PATCH", "/admin/users/{user_id}")
async def update_user(request: Request, user_id: int) -> str:
    _require_admin(request)
    body, conn = request.read(UserUpdateRequest), request.conn
    found = conn.execute("SELECT role FROM users WHERE user_id = ?", (user_id,)).fetchone()
    if found is None:
        raise HTTPError(404, "找不到這個帳號")
    # One Admin could otherwise lock out the others, or take their account over.
    if found["role"] == "Admin":
        raise HTTPError(403, "管理者的帳號只能在伺服器上修改")
    changes: dict[str, Any] = {name: getattr(body, name) for name in body.given}
    if not changes:
        raise HTTPError(422, "沒有要更新的內容")
    if "password" in changes:
        changes["password_hash"] = await to_thread(hash_new_password, changes.pop("password"))
    change_user(conn, user_id, **changes)
    conn.commit()
    return user_json(conn, user_id)


@routes.add("PATCH", "/admin/cases/{case_id}", status=204)
def update_case(request: Request, case_id: int) -> None:
    """Gives the case to another expert, as when the one it had has left."""
    _require_admin(request)
    conn, expert_id = request.conn, request.read(CaseUpdateRequest).expert_id
    case = conn.execute("SELECT * FROM cases WHERE case_id = ?", (case_id,)).fetchone()
    if case is None:
        raise HTTPError(404, "找不到這個 Case")
    require_active_user(conn, expert_id, "Expert", "專家")
    if expert_id != case["expert_id"]:
        hand_over(conn, case, expert_id)
        conn.commit()
