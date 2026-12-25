from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter

from app.auth import CurrentUser
from app.db import Database
from app.schemas import NotificationOut, NotificationsReadRequest, UnreadCountOut

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=list[NotificationOut])
def list_notifications(
    user: CurrentUser, conn: Database, unread_only: bool = False
) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT
            n.*,
            a.display_name AS actor_name,
            a.role AS actor_role,
            t.title AS task_title,
            CASE n.type
                WHEN 'task_assigned' THEN
                    (SELECT COUNT(*) FROM tasks s WHERE s.assignment_id = t.assignment_id)
                ELSE 1
            END AS task_count
        FROM notifications n
        JOIN users a ON a.user_id = n.actor_id
        JOIN tasks t ON t.task_id = n.task_id
        WHERE n.user_id = ? AND (n.is_read = 0 OR NOT ?)
        ORDER BY n.notification_id DESC
        LIMIT 100
        """,
        (user["user_id"], unread_only),
    )
    return [dict(row) for row in rows]


@router.get("/unread-count")
def unread_count(user: CurrentUser, conn: Database) -> UnreadCountOut:
    (count,) = conn.execute(
        "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0",
        (user["user_id"],),
    ).fetchone()
    return UnreadCountOut(count=count)


@router.post("/read")
def mark_notifications_read(
    body: NotificationsReadRequest, user: CurrentUser, conn: Database
) -> dict[str, int]:
    """Mark the given notifications as read, or all of them when no ids are given."""
    ids = None if body.ids is None else json.dumps(body.ids)
    updated = conn.execute(
        """
        UPDATE notifications
        SET is_read = 1
        WHERE user_id = :user_id
          AND is_read = 0
          AND (:ids IS NULL OR notification_id IN (SELECT value FROM json_each(:ids)))
        """,
        {"user_id": user["user_id"], "ids": ids},
    ).rowcount
    conn.commit()
    return {"updated": updated}
