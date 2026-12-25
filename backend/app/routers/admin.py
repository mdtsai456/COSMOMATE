from __future__ import annotations

from app.access import require_role
from app.cases import cases_json
from app.db import json_columns, json_list
from app.fields import one_of
from app.routers import routes
from app.schemas import ROLES
from app.web import Request

_USER = json_columns(
    "u", "user_id", "username", "display_name", "role", "email", "is_active", "created_at"
)


@routes.add("GET", "/admin/users")
def list_all_users(request: Request) -> str:
    require_role(request.user, "Admin", detail="需要管理者權限")
    role = request.query().get("role")
    if role is not None:
        role = one_of(*ROLES)(role, ["query", "role"])
    return json_list(
        request.conn.execute(
            f"SELECT {_USER} FROM users u WHERE :role IS NULL OR role = :role ORDER BY user_id",
            {"role": role},
        )
    )


@routes.add("GET", "/admin/cases")
def list_all_cases(request: Request) -> str:
    require_role(request.user, "Admin", detail="需要管理者權限")
    return cases_json(request.conn)
