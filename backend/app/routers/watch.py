from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timedelta, timezone
from hmac import compare_digest

from app.routers import routes
from app.taiwan import TAIWAN_TIME, as_deadline
from app.web import HTTPError, Request, Response, to_json

log = logging.getLogger("cosmomate")
NO_STORE = {"Cache-Control": "no-store"}
LEAD_TIME = timedelta(minutes=5)


def client_address(request: Request) -> str:
    """Who is asking. Railway's proxy makes the connection, and names the client in a header.

    Without that proxy anyone can write the header, so the connection's own address stays beside it.
    """
    named = request.headers.get("x-real-ip")
    return f"{named} via {request.client}" if named else request.client


def verify_watch_key(key: str | None, client: str) -> None:
    expected = os.getenv("WATCH_DEVICE_KEY")
    if not expected:
        raise HTTPError(503, "Watch not configured", NO_STORE)
    if not key or not compare_digest(key.encode(), expected.encode()):
        log.warning("Watch credential rejected for client %s", client)
        raise HTTPError(401, "Invalid watch credential", NO_STORE)


def notify_at(deadline: str, now: datetime) -> str:
    """Shortly before the deadline; inside that time the reminder is already late, so now."""
    due = datetime.fromisoformat(deadline).replace(tzinfo=TAIWAN_TIME)
    return max(due - LEAD_TIME, now).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@routes.add("GET", "/watch/students/{student_code:text}/reminders", public=True)
def student_reminders(request: Request, student_code: str) -> Response:
    conn = request.conn
    verify_watch_key(request.headers.get("x-watch-key"), client_address(request))
    not_available = HTTPError(404, "Student not available", NO_STORE)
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
    reminders = [
        {
            "student_id": student_code,
            "task_id": row["task_id"],
            "task_name": row["title"],
            "notify_at": notify_at(row["deadline"], now),
        }
        for row in rows
    ]
    return Response(to_json(reminders).encode(), headers=NO_STORE)
