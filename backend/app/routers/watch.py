from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timedelta, timezone
from secrets import compare_digest

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel

from app.db import Database
from app.taiwan import TAIWAN_TIME, as_deadline

router = APIRouter(prefix="/watch", tags=["watch"])
log = logging.getLogger("uvicorn.error")
NO_STORE = {"Cache-Control": "no-store"}
LEAD_TIME = timedelta(minutes=5)


class WatchReminder(BaseModel):
    student_id: str
    task_id: int
    task_name: str
    notify_at: str


def client_address(request: Request) -> str:
    """Who is asking. Railway's proxy makes the connection, and names the client in a header.

    Without that proxy anyone can write the header, so the connection's own address stays beside it.
    """
    peer = request.client.host if request.client else "unknown"
    named = request.headers.get("X-Real-IP")
    return f"{named} via {peer}" if named else peer


def verify_watch_key(key: str | None, client: str) -> None:
    expected = os.getenv("WATCH_DEVICE_KEY")
    if not expected:
        raise HTTPException(503, "Watch not configured", headers=NO_STORE)
    if not key or not compare_digest(key.encode(), expected.encode()):
        log.warning("Watch credential rejected for client %s", client)
        raise HTTPException(401, "Invalid watch credential", headers=NO_STORE)


def notify_at(deadline: str, now: datetime) -> str:
    """Shortly before the deadline; inside that time the reminder is already late, so now."""
    due = datetime.fromisoformat(deadline).replace(tzinfo=TAIWAN_TIME)
    return max(due - LEAD_TIME, now).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.get("/students/{student_code}/reminders", response_model=list[WatchReminder])
def student_reminders(
    student_code: str,
    request: Request,
    response: Response,
    conn: Database,
    device_key: str | None = Header(default=None, alias="X-Watch-Key"),
) -> list[WatchReminder]:
    verify_watch_key(device_key, client_address(request))
    not_available = HTTPException(404, "Student not available", headers=NO_STORE)
    if not re.fullmatch(r"[0-9]{3}", student_code):
        raise not_available

    student = conn.execute(
        "SELECT user_id FROM users WHERE username = ? AND role = 'Student' AND is_active = 1",
        (f"student{student_code}",),
    ).fetchone()
    if student is None:
        raise not_available
    now = datetime.now(TAIWAN_TIME)
    rows = conn.execute(
        """
        SELECT t.task_id, t.title, t.deadline
        FROM cases c
        JOIN task_assignments a ON a.case_id = c.case_id
        JOIN tasks t ON t.assignment_id = a.assignment_id
        WHERE c.student_id = ? AND t.completed_at IS NULL AND t.deadline > ?
        ORDER BY t.deadline, t.task_id
        """,
        (student["user_id"], as_deadline(now)),
    )
    response.headers.update(NO_STORE)
    return [
        WatchReminder(
            student_id=student_code,
            task_id=row["task_id"],
            task_name=row["title"],
            notify_at=notify_at(row["deadline"], now),
        )
        for row in rows
    ]
