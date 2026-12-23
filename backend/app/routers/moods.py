from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.access import require_case, require_role
from app.auth import CurrentUser
from app.db import Database
from app.schemas import MoodJournalOut, MoodUpsertRequest

router = APIRouter(prefix="/cases", tags=["moods"])


def _parse_entry_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "entry_date must be YYYY-MM-DD"
        ) from exc
    today = date.today()
    # The student's local date can be a day ahead of the server's.
    if parsed > today + timedelta(days=1):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot write a future journal")
    if parsed < today - timedelta(days=366):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Date is too old")
    return parsed


@router.get("/{case_id}/moods", response_model=list[MoodJournalOut])
def list_moods(case_id: int, user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    require_case(conn, case_id, user)
    rows = conn.execute(
        "SELECT * FROM mood_journals WHERE case_id = ? ORDER BY entry_date DESC LIMIT 60",
        (case_id,),
    )
    return [dict(row) for row in rows]


@router.put("/{case_id}/moods", response_model=MoodJournalOut)
def upsert_mood(
    case_id: int, body: MoodUpsertRequest, user: CurrentUser, conn: Database
) -> dict[str, Any]:
    entry_date = _parse_entry_date(body.entry_date)
    require_case(conn, case_id, user)
    require_role(user, "Student", detail="Only the case Student can write a mood journal")
    saved = conn.execute(
        """
        INSERT INTO mood_journals (case_id, student_id, entry_date, mood, note)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (case_id, entry_date) DO UPDATE SET
            mood = excluded.mood,
            note = excluded.note,
            updated_at = CURRENT_TIMESTAMP
        RETURNING *
        """,
        (
            case_id,
            user["user_id"],
            entry_date.isoformat(),
            body.mood,
            (body.note or "").strip() or None,
        ),
    ).fetchone()
    conn.commit()
    return dict(saved)
