"""Puts the endpoints, the page and the documentation behind one address."""

from __future__ import annotations

import asyncio
import logging
import os
import sqlite3
import zlib
from collections.abc import Coroutine
from contextlib import closing
from pathlib import Path
from time import monotonic
from typing import Any

from app.auth import current_user
from app.backup_schedule import daily_backups
from app.db import get_connection, init_db
from app.fields import Invalid
from app.routers import routes
from app.seed import seed_demo_data
from app.server import Server
from app.site import Site
from app.web import HTTPError, Request, Response, path_values, to_json

log = logging.getLogger("cosmomate")
OPENAPI = Path(__file__).with_name("openapi.json")
COMPRESS_FROM = 1024
# How long a request waits for a database that another process has locked.
LOCKED_SECONDS = 5

# The documentation's own page comes from another site, as it always did. It holds nothing of ours.
SWAGGER = """<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>Perfect Co-parenting API</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url: "/openapi.json", dom_id: "#swagger-ui", deepLinking: true})</script>
</body></html>"""
REDOC = """<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>Perfect Co-parenting API</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0"><redoc spec-url="/openapi.json"></redoc>
<script src="https://cdn.jsdelivr.net/npm/redoc@2/bundles/redoc.standalone.js"></script>
</body></html>"""


def html(text: str) -> Response:
    return Response(text.encode(), content_type="text/html; charset=utf-8")


@routes.add("GET", "/health", public=True)
def health(_request: Request) -> str:
    return '{"status":"ok"}'


@routes.add("GET", "/app", public=True)
def redirect_old_address(_request: Request) -> Response:
    return Response(status=307, headers={"location": "/"})


@routes.add("GET", "/docs", public=True)
def docs(_request: Request) -> Response:
    return html(SWAGGER)


@routes.add("GET", "/redoc", public=True)
def redoc(_request: Request) -> Response:
    return html(REDOC)


@routes.add("GET", "/openapi.json", public=True)
def openapi(_request: Request) -> Response:
    return Response(OPENAPI.read_bytes())


def is_locked(error: Exception) -> bool:
    code = getattr(error, "sqlite_errorcode", None)
    return code is not None and code & 0xFF == sqlite3.SQLITE_BUSY


def refuse(error: HTTPError) -> Response:
    return Response(to_json({"detail": error.detail}).encode(), error.status, error.headers)


class App:
    """Answers requests from `start` to `stop`. The database is the one named when it starts."""

    def __init__(self) -> None:
        self._site = Site()
        self._conn: sqlite3.Connection | None = None
        self._backups: asyncio.Task[None] | None = None

    async def start(self, host: str, port: int) -> int:
        init_db()
        # The demo accounts share a published password, so they are only made where asked for.
        if os.environ.get("DEMO_DATA") == "1":
            with closing(get_connection()) as conn:
                seed_demo_data(conn)
        self._conn = get_connection()
        # Waiting inside SQLite would keep everyone waiting. `_answer_later` waits instead.
        self._conn.execute("PRAGMA busy_timeout = 0")
        self._server = Server(self.handle, refuse)
        port = await self._server.start(host, port)
        if os.environ.get("SQLITE_BACKUP_BUCKET"):
            self._backups = asyncio.create_task(daily_backups())
        return port

    async def stop(self) -> None:
        if self._backups:
            self._backups.cancel()
            await asyncio.gather(self._backups, return_exceptions=True)
        await self._server.close()
        self._conn.close()

    def handle(self, request: Request) -> Response | Coroutine[None, None, Response]:
        try:
            answer = self._ask(request)
        except Exception as error:
            if not is_locked(error):
                return self._fail(request, error)
            self._roll_back()
            answer = None
        return answer if isinstance(answer, Response) else self._answer_later(request, answer)

    def _ask(self, request: Request) -> Response | Coroutine[None, None, Response]:
        found = routes.find(request.method, request.path)
        if found is None:
            return self._site.answer(request)
        endpoint, named, public, status = found
        request.conn = self._conn
        if not public:
            request.user = current_user(request, self._conn)
        answer = endpoint(request, *path_values(named))
        if asyncio.iscoroutine(answer):
            return self._finish_later(request, answer, status)
        return self._finish(request, answer, status)

    async def _finish_later(
        self, request: Request, answer: Coroutine[None, None, Any], status: int
    ) -> Response:
        return self._finish(request, await answer, status)

    async def _answer_later(
        self, request: Request, answer: Coroutine[None, None, Response] | None
    ) -> Response:
        """Waits for the answer. While another process has the database locked, it asks again."""
        give_up = monotonic() + LOCKED_SECONDS
        while True:
            try:
                if answer is None:
                    asked = self._ask(request)
                    if isinstance(asked, Response):
                        return asked
                    answer = asked
                return await answer
            except Exception as error:
                if not is_locked(error) or monotonic() > give_up:
                    return self._fail(request, error)
                self._roll_back()
            answer = None
            await asyncio.sleep(0.05)

    def _finish(self, request: Request, answer: Any, status: int) -> Response:
        if answer is None:
            return Response(status=204)
        if isinstance(answer, str):
            answer = Response(answer.encode(), status)
        if len(answer.body) >= COMPRESS_FROM and "gzip" in request.headers.get("accept-encoding", ""):
            answer.body = zlib.compress(answer.body, 1, 31)
            answer.headers |= {"content-encoding": "gzip", "vary": "accept-encoding"}
        return answer

    def _roll_back(self) -> None:
        """Whatever the endpoint did not commit is taken back."""
        if self._conn.in_transaction:
            self._conn.rollback()

    def _fail(self, request: Request, error: Exception) -> Response:
        self._roll_back()
        if isinstance(error, HTTPError):
            return refuse(error)
        if isinstance(error, Invalid):
            return refuse(HTTPError(422, error.problems))
        log.error("%s %s failed", request.method, request.path, exc_info=error)
        return Response(b"Internal Server Error", 500, content_type="text/plain; charset=utf-8")


app = App()
