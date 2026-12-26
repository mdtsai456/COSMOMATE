from __future__ import annotations

from app.fields import Invalid
from app.notifications import notifications_json
from app.routers import routes
from app.schemas import NotificationsReadRequest
from app.web import Request, to_json

_TRUTH = {"true": True, "1": True, "on": True, "yes": True, "t": True, "y": True,
          "false": False, "0": False, "off": False, "no": False, "f": False, "n": False}


@routes.add("GET", "/notifications")
def list_notifications(request: Request) -> str:
    unread_only = _TRUTH.get(request.query().get("unread_only", "false").lower())
    if unread_only is None:
        raise Invalid(["query", "unread_only"], "Input should be a valid boolean", "bool_parsing")
    return notifications_json(request.conn, request.user["user_id"], unread_only)


@routes.add("POST", "/notifications/read")
def mark_notifications_read(request: Request) -> str:
    """Mark the given notifications as read, or all of them when no ids are given."""
    ids = request.read(NotificationsReadRequest).ids
    updated = request.conn.execute(
        """
        UPDATE notifications
        SET is_read = 1
        WHERE user_id = :user_id
          AND is_read = 0
          AND (:ids IS NULL OR notification_id IN (SELECT value FROM json_each(:ids)))
        """,
        {"user_id": request.user["user_id"], "ids": None if ids is None else to_json(ids)},
    ).rowcount
    request.conn.commit()
    return f'{{"updated":{updated}}}'
