from __future__ import annotations

import sqlite3

from app.access import require_case, require_role
from app.cases import all_cases_json, cases_json, keep_done_count, moods_json
from app.notifications import notifications_json
from app.routers import routes
from app.schemas import CaseCreateRequest
from app.tasks import comments_json, tasks_json
from app.users import users_json
from app.web import HTTPError, Request, to_json


@routes.add("GET", "/cases")
def list_cases(request: Request) -> str:
    """The cases the user belongs to. An Admin belongs to none."""
    return cases_json(request.conn, request.user["user_id"])


@routes.add("GET", "/session")
def open_session(request: Request) -> str:
    """All the page shows, in one answer. `case` is the one it is about if the user has it, or the
    newest. The page asks again and again, and is told 304 for as long as nothing changed."""
    user, conn = request.user, request.conn
    if user["role"] == "Admin":
        return f'{{"user":{to_json(user)},"cases":{all_cases_json(conn)},"users":{users_json(conn)}}}'
    mine = [
        row["case_id"]
        for row in conn.execute(
            """
            SELECT case_id FROM cases
            WHERE student_id = :id OR parent_id = :id OR expert_id = :id
            ORDER BY case_id DESC
            """,
            {"id": user["user_id"]},
        )
    ]
    asked = request.query().get("case", "")
    shown = next((case_id for case_id in mine if str(case_id) == asked), mine[0] if mine else None)
    parts = {
        "user": to_json(user),
        "cases": cases_json(conn, user["user_id"]),
        "notifications": notifications_json(conn, user["user_id"]),
        "case_id": to_json(shown),
        "tasks": tasks_json(conn, user["user_id"], "ta.case_id", shown) if shown else "[]",
        "comments": comments_json(conn, shown) if shown else "[]",
        "moods": moods_json(conn, shown) if shown else "[]",
    }
    return f"{{{','.join(f'"{name}":{part}' for name, part in parts.items())}}}"


def _require_active_user(
    conn: sqlite3.Connection, user_id: int, role: str, role_name: str
) -> None:
    found = conn.execute(
        "SELECT 1 FROM users WHERE user_id = ? AND role = ? AND is_active = 1", (user_id, role)
    ).fetchone()
    if found is None:
        raise HTTPError(400, f"請選擇一位啟用中的{role_name}")


@routes.add("POST", "/cases", status=201)
def create_case(request: Request) -> str:
    user, conn = request.user, request.conn
    body = request.read(CaseCreateRequest)
    require_role(user, "Expert", detail="只有專家可以新增 Case")
    _require_active_user(conn, body.student_id, "Student", "學生")
    _require_active_user(conn, body.parent_id, "Parent", "家長")

    try:
        created = conn.execute(
            """
            INSERT INTO cases (case_name, student_id, parent_id, expert_id)
            VALUES (?, ?, ?, ?)
            """,
            (body.case_name, body.student_id, body.parent_id, user["user_id"]),
        )
    except sqlite3.IntegrityError as exc:
        raise HTTPError(409, "這位學生與家長已經有一個 Case") from exc
    conn.commit()
    return cases_json(conn, user["user_id"], created.lastrowid)[1:-1]


@routes.add("GET", "/cases/{case_id}/tasks")
def list_case_tasks(request: Request, case_id: int) -> str:
    user, conn = request.user, request.conn
    require_case(conn, case_id, user)
    return tasks_json(conn, user["user_id"], "ta.case_id", case_id)


@routes.add("DELETE", "/cases/{case_id}/tasks", status=204)
def clear_case_tasks(request: Request, case_id: int) -> None:
    user, conn = request.user, request.conn
    require_case(conn, case_id, user)
    require_role(user, "Expert", detail="只有本案專家可以清空紀錄")
    keep_done_count(conn, "ta.case_id", case_id)
    # Tasks, their comments and their notifications go with the assignments.
    conn.execute("DELETE FROM task_assignments WHERE case_id = ?", (case_id,))
    conn.commit()
