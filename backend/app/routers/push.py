from __future__ import annotations

from app.push import is_push_service, the_key
from app.routers import routes
from app.schemas import PushRequest
from app.web import HTTPError, Request, to_json


@routes.add("GET", "/push/key")
def push_key(request: Request) -> str:
    """What a browser needs to know to be told of news by this server and by no other."""
    return to_json({"key": the_key(request.conn).public})


@routes.add("PUT", "/push/subscription", status=204)
def subscribe(request: Request) -> None:
    """This browser wants to be told what the user is told. It belongs to who asked last."""
    endpoint, conn = request.read(PushRequest).endpoint, request.conn
    if not is_push_service(endpoint):
        raise HTTPError(422, "這個瀏覽器的提醒服務不受支援")
    conn.execute(
        """
        INSERT INTO push_subscriptions (endpoint, user_id) VALUES (?, ?)
        ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id
        """,
        (endpoint, request.user["user_id"]),
    )
    conn.commit()


@routes.add("DELETE", "/push/subscription", status=204)
def unsubscribe(request: Request) -> None:
    request.conn.execute(
        "DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?",
        (request.read(PushRequest).endpoint, request.user["user_id"]),
    )
    request.conn.commit()
