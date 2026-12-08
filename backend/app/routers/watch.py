from __future__ import annotations

import os
import re
from contextlib import closing
from datetime import datetime, timedelta, timezone
from secrets import compare_digest

from fastapi import APIRouter, Header, HTTPException, Response
from pydantic import BaseModel

from app.db import get_connection

router = APIRouter(prefix="/watch", tags=["watch"])
TAIWAN_TIME = timezone(timedelta(hours=8))


class WatchReminder(BaseModel):
    student_id: str
    task_id: int
    task_name: str
    notify_at: str


def verify_watch_key(key: str | None) -> None:
    expected = os.getenv("WATCH_DEVICE_KEY")
    if not expected:
        raise HTTPException(503, "Watch not configured")
    if not key or not compare_digest(key.encode(), expected.encode()):
        raise HTTPException(401, "Invalid watch credential")


def reminder_time(deadline: str | None) -> datetime | None:
    if not deadline:
        return None
    value = deadline.strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}", value):
        return None
    try:
        due = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if due.tzinfo is None:
            due = due.replace(tzinfo=TAIWAN_TIME)
        return due.astimezone(timezone.utc) - timedelta(minutes=5)
    except (ValueError, OverflowError):
        return None


@router.get("/students/{student_code}/reminders", response_model=list[WatchReminder])
def student_reminders(
    student_code: str,
    response: Response,
    device_key: str | None = Header(default=None, alias="X-Watch-Key"),
) -> list[WatchReminder]:
    verify_watch_key(device_key)
    if not re.fullmatch(r"00[1-9]|010", student_code):
        raise HTTPException(404, "Student not available")

    with closing(get_connection()) as conn:
        rows = conn.execute(
            """
            SELECT t.task_id, t.title, t.deadline
            FROM cases c
            JOIN users s ON s.user_id = c.student_id
            LEFT JOIN task_assignments a ON a.case_id = c.case_id
            LEFT JOIN tasks t ON t.assignment_id = a.assignment_id AND t.completed_at IS NULL
            WHERE s.username = ? AND s.role = 'Student' AND s.is_active = 1
              AND c.status = 'active'
            """,
            (f"student{student_code}",),
        ).fetchall()

    if not rows:
        raise HTTPException(404, "Student not available")

    now = datetime.now(timezone.utc)
    reminders = []
    for row in rows:
        when = reminder_time(row["deadline"])
        if when is not None and when > now:
            reminders.append(WatchReminder(
                student_id=student_code,
                task_id=row["task_id"],
                task_name=row["title"],
                notify_at=when.strftime("%Y-%m-%dT%H:%M:%SZ"),
            ))
    response.headers["Cache-Control"] = "no-store"
    return sorted(reminders, key=lambda item: (item.notify_at, item.task_id))
