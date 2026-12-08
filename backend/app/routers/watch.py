from __future__ import annotations

import logging
import os
import re
from contextlib import closing
from datetime import datetime, timedelta, timezone
from secrets import compare_digest

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel

from app.db import get_connection

router = APIRouter(prefix="/watch", tags=["watch"])
log = logging.getLogger("uvicorn.error")
TAIWAN_TIME = timezone(timedelta(hours=8))
NO_STORE = {"Cache-Control": "no-store"}
LEAD_TIME = timedelta(minutes=5)
# A deadline is free text. Dates are read as leniently as the dashboard reads them;
# one without a time is due at 18:00, the time recurring tasks are given.
DEADLINE = re.compile(
    r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})"
    r"(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?"
)
DEFAULT_DUE_HOUR = 18


class WatchReminder(BaseModel):
    student_id: str
    task_id: int
    task_name: str
    notify_at: str


def verify_watch_key(key: str | None, client: str) -> None:
    expected = os.getenv("WATCH_DEVICE_KEY")
    if not expected:
        raise HTTPException(503, "Watch not configured", headers=NO_STORE)
    if not key or not compare_digest(key.encode(), expected.encode()):
        log.warning("Watch credential rejected for client %s", client)
        raise HTTPException(401, "Invalid watch credential", headers=NO_STORE)


def due_time(deadline: str | None) -> datetime | None:
    found = DEADLINE.match(deadline.strip()) if deadline else None
    if not found:
        return None
    year, month, day, hour, minute, second, zone = found.groups()
    if zone in (None, "Z"):
        tzinfo = timezone.utc if zone else TAIWAN_TIME
    else:
        offset = timedelta(hours=int(zone[1:3]), minutes=int(zone[-2:]))
        tzinfo = timezone(-offset if zone[0] == "-" else offset)
    try:
        due = datetime(
            int(year),
            int(month),
            int(day),
            DEFAULT_DUE_HOUR if hour is None else int(hour),
            int(minute or 0),
            int(second or 0),
            tzinfo=tzinfo,
        )
        return due.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None


@router.get("/students/{student_code}/reminders", response_model=list[WatchReminder])
def student_reminders(
    student_code: str,
    request: Request,
    response: Response,
    device_key: str | None = Header(default=None, alias="X-Watch-Key"),
) -> list[WatchReminder]:
    verify_watch_key(device_key, request.client.host if request.client else "unknown")
    not_available = HTTPException(404, "Student not available", headers=NO_STORE)
    if not re.fullmatch(r"[0-9]{3}", student_code):
        raise not_available

    with closing(get_connection()) as conn:
        student = conn.execute(
            "SELECT user_id FROM users WHERE username = ? AND role = 'Student' AND is_active = 1",
            (f"student{student_code}",),
        ).fetchone()
        if student is None:
            raise not_available
        rows = conn.execute(
            """
            SELECT t.task_id, t.title, t.deadline
            FROM cases c
            JOIN task_assignments a ON a.case_id = c.case_id
            JOIN tasks t ON t.assignment_id = a.assignment_id
            WHERE c.student_id = ? AND c.status = 'active' AND t.completed_at IS NULL
            """,
            (student["user_id"],),
        ).fetchall()

    now = datetime.now(timezone.utc)
    reminders = []
    for row in rows:
        due = due_time(row["deadline"])
        if due is not None and due > now:
            # Inside the lead time the reminder is already late, so it is due now.
            reminders.append(WatchReminder(
                student_id=student_code,
                task_id=row["task_id"],
                task_name=row["title"],
                notify_at=max(due - LEAD_TIME, now).strftime("%Y-%m-%dT%H:%M:%SZ"),
            ))
    response.headers.update(NO_STORE)
    return sorted(reminders, key=lambda item: (item.notify_at, item.task_id))
