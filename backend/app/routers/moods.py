from __future__ import annotations

from datetime import date, timedelta


from app import taiwan
from app.access import require_case, require_role
from app.cases import mood_json, moods_json, record_change
from app.routers import routes
from app.schemas import MoodUpsertRequest
from app.web import HTTPError, Request


def _parse_entry_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPError(422, "日期格式必須是 YYYY-MM-DD") from exc
    today = taiwan.today()
    if parsed > today:
        raise HTTPError(400, "不能寫未來的心情札記")
    if parsed < today - timedelta(days=366):
        raise HTTPError(400, "這一天太久以前，無法再記錄")
    return parsed


@routes.add("GET", "/cases/{case_id}/moods")
def list_moods(request: Request, case_id: int) -> str:
    require_case(request.conn, case_id, request.user)
    return moods_json(request.conn, case_id)


@routes.add("PUT", "/cases/{case_id}/moods")
def upsert_mood(request: Request, case_id: int) -> str:
    user, conn = request.user, request.conn
    body = request.read(MoodUpsertRequest)
    entry_date = _parse_entry_date(body.entry_date)
    require_case(conn, case_id, user)
    require_role(user, "Student", detail="只有本案學生可以寫心情札記")
    conn.execute(
        """
        INSERT INTO mood_journals (case_id, student_id, entry_date, mood, note)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (case_id, entry_date) DO UPDATE SET
            mood = excluded.mood,
            note = excluded.note,
            updated_at = CURRENT_TIMESTAMP
        """,
        (case_id, user["user_id"], entry_date.isoformat(), body.mood, body.note),
    )
    record_change(conn, case_id)
    conn.commit()
    return mood_json(conn, case_id, entry_date.isoformat())
