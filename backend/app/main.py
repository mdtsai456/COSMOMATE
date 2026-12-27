"""Puts the endpoints and the page behind one address."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import sqlite3
import zlib
from collections.abc import Callable, Coroutine
from contextlib import closing
from time import time
from typing import Any

from app.auth import current_user
from app.backup_schedule import daily_backups
from app.db import get_connection, init_db
from app.fields import Invalid
from app.push import News
from app.routers import routes
from app.seed import seed_demo_data
from app.server import Server
from app.site import Site
from app.web import HTTPError, Request, Response, path_values, to_json

log = logging.getLogger("cosmomate")
COMPRESS_FROM = 1024
# What the endpoints answer is about people, so no browser or proxy keeps a copy.
PRIVATE = {"cache-control": "no-store", "x-content-type-options": "nosniff"}


@routes.add("GET", "/health", public=True)
def health(_request: Request) -> str:
    return '{"status":"ok"}'


@routes.add("GET", "/app", public=True)
def redirect_old_address(_request: Request) -> Response:
    return Response(status=307, headers={"location": "/"})


def refuse(error: HTTPError) -> Response:
    headers = {**PRIVATE, **error.headers}
    return Response(to_json({"detail": error.detail}).encode(), error.status, headers)


class App:
    """Answers requests from `start` to `stop`. The database is the one named when it starts."""

    def __init__(self) -> None:
        self._site = Site()
        self._conn: sqlite3.Connection | None = None
        self._running: list[asyncio.Task[None]] = []
        self._told: dict[int, tuple[Any, ...]] = {}

    async def start(self, host: str, port: int) -> int:
        init_db()
        # The demo accounts share a published password, so they are only made where asked for.
        if os.environ.get("DEMO_DATA") == "1":
            with closing(get_connection()) as conn:
                seed_demo_data(conn)
        self._conn = get_connection()
        self._told.clear()
        self._server = Server(self.handle, refuse)
        port = await self._server.start(host, port)
        self._news = News(self._conn)
        self._running = [asyncio.create_task(self._news.tell_phones())]
        if os.environ.get("SQLITE_BACKUP_BUCKET"):
            self._running.append(asyncio.create_task(daily_backups()))
        return port

    async def stop(self) -> None:
        for task in self._running:
            task.cancel()
        await asyncio.gather(*self._running, return_exceptions=True)
        await self._server.close()
        self._conn.close()

    def handle(self, request: Request) -> Response | Coroutine[None, None, Response]:
        try:
            answer = self._ask(request)
        except Exception as error:
            return self._fail(request, error)
        return answer if isinstance(answer, Response) else self._answer_later(request, answer)

    async def _answer_later(
        self, request: Request, answer: Coroutine[None, None, Response]
    ) -> Response:
        try:
            return await answer
        except Exception as error:
            return self._fail(request, error)

    def _ask(self, request: Request) -> Response | Coroutine[None, None, Response]:
        found = routes.find(request.method, request.path)
        if found is None:
            return self._site.answer(request)
        endpoint, named, public, status = found
        # A browser says where a request comes from. Nothing is changed on behalf of another site.
        if request.method not in ("GET", "HEAD") and (
            request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none")
        ):
            raise HTTPError(403, "這個請求來自其他網站")
        request.conn = self._conn
        if not public:
            request.user = current_user(request, self._conn)
            if request.method == "GET":
                return self._tell_news_only(request, lambda: endpoint(request, *path_values(named)))
        answer = endpoint(request, *path_values(named))
        if asyncio.iscoroutine(answer):
            return self._finish_later(request, answer, status)
        return self._finish(request, answer, status)

    def _tell_news_only(self, request: Request, ask: Callable[[], str]) -> Response:
        """Every open page asks the same again every few seconds. The answer comes from the database
        and the time of day alone, so while neither moved on it need not be worked out again."""
        version = self._conn.execute("PRAGMA data_version").fetchone()[0]  # Of other processes.
        moment = (self._conn.total_changes, version, int(time()) // 60)
        question = (request.path, request.query_text, moment)
        user_id, known = request.user["user_id"], request.headers.get("if-none-match")
        if known and self._told.get(user_id) == (*question, known):
            return Response(status=304, headers={**PRIVATE, "etag": known})
        response = self._finish(request, ask(), 200)
        self._told[user_id] = (*question, response.headers["etag"])
        return response

    async def _finish_later(
        self, request: Request, answer: Coroutine[None, None, Any], status: int
    ) -> Response:
        return self._finish(request, await answer, status)

    def _finish(self, request: Request, answer: Any, status: int) -> Response:
        if request.method not in ("GET", "HEAD"):
            self._news.look()
        if answer is None:
            return Response(status=204, headers=PRIVATE)
        if isinstance(answer, str):
            answer = Response(answer.encode(), status)
        answer.headers = {**PRIVATE, **answer.headers}
        if request.method == "GET" and answer.status == 200:
            # Whoever asks again and again is told when nothing changed.
            etag = f'W/"{hashlib.sha256(answer.body).hexdigest()[:20]}"'
            answer.headers["etag"] = etag
            if request.headers.get("if-none-match") == etag:
                return Response(status=304, headers={**PRIVATE, "etag": etag})
        if len(answer.body) >= COMPRESS_FROM and "gzip" in request.headers.get("accept-encoding", ""):
            answer.body = zlib.compress(answer.body, 1, 31)
            answer.headers |= {"content-encoding": "gzip", "vary": "accept-encoding"}
        return answer

    def _fail(self, request: Request, error: Exception) -> Response:
        # Whatever the endpoint did not commit is taken back.
        if self._conn.in_transaction:
            self._conn.rollback()
        if isinstance(error, HTTPError):
            return refuse(error)
        if isinstance(error, Invalid):
            return refuse(HTTPError(422, error.problems))
        if getattr(error, "sqlite_errorcode", 0) & 0xFF == sqlite3.SQLITE_BUSY:
            return refuse(HTTPError(503, "資料庫忙碌中，請稍後再試"))
        log.error("%s %s failed", request.method, request.path, exc_info=error)
        return Response(b"Internal Server Error", 500, content_type="text/plain; charset=utf-8")


app = App()
