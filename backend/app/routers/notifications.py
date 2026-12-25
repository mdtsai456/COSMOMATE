from __future__ import annotations

from app.db import json_columns, json_list, json_object
from app.fields import Invalid
from app.notifications import unread_count
from app.routers import routes
from app.schemas import NotificationsReadRequest
from app.web import Request, to_json

_NOTIFICATION = json_object(
    **{name: f"n.{name}" for name in (
        "notification_id", "type", "task_id", "case_id", "actor_id", "is_read", "created_at"
    )},
    actor_name="a.display_name",
    actor_role="a.role",
    task_title="t.title",
    # How many tasks the notification is about: all that are left of an assignment.
    task_count="""CASE n.type WHEN 'task_assigned'
        THEN (SELECT COUNT(*) FROM tasks s WHERE s.assignment_id = t.assignment_id)
        ELSE 1 END""",
)
_TRUTH = {"true": True, "1": True, "on": True, "yes": True, "t": True, "y": True,
          "false": False, "0": False, "off": False, "no": False, "f": False, "n": False}


@routes.add("GET", "/notifications")
def list_notifications(request: Request) -> str:
    unread_only = _TRUTH.get(request.query().get("unread_only", "false").lower())
    if unread_only is None:
        raise Invalid(["query", "unread_only"], "Input should be a valid boolean", "bool_parsing")
    return json_list(
        request.conn.execute(
            f"""
            SELECT {_NOTIFICATION}
            FROM notifications n
            JOIN users a ON a.user_id = n.actor_id
            JOIN tasks t ON t.task_id = n.task_id
            WHERE n.user_id = ? AND (n.is_read = 0 OR NOT ?)
            ORDER BY n.notification_id DESC
            LIMIT 100
            """,
            (request.user["user_id"], unread_only),
        )
    )


@routes.add("GET", "/notifications/unread-count")
def count_unread(request: Request) -> str:
    return f'{{"count":{unread_count(request.conn, request.user["user_id"])}}}'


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
