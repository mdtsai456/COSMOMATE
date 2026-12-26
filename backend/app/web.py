"""Requests, answers and routes: what the endpoints and the server have in common."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable
from typing import Any

from app.fields import Invalid, Model, parse_id


class HTTPError(Exception):
    """Ends a request with a refusal, told as {"detail": ...}."""

    def __init__(self, status: int, detail: Any, headers: dict[str, str] | None = None) -> None:
        super().__init__(status, detail)
        self.status, self.detail, self.headers = status, detail, headers or {}


class Response:
    __slots__ = ("status", "body", "headers")

    def __init__(
        self,
        body: bytes = b"",
        status: int = 200,
        headers: dict[str, str] | None = None,
        content_type: str = "application/json",
    ) -> None:
        self.status, self.body = status, body
        self.headers = {"content-type": content_type, **(headers or {})} if body else headers or {}


class Request:
    __slots__ = ("method", "path", "query_text", "headers", "body", "client", "conn", "user")

    def __init__(
        self, method: str, path: str, query: str, headers: dict[str, str], body: bytes, client: str
    ) -> None:
        self.method, self.path, self.query_text = method, path, query
        self.headers, self.body, self.client = headers, body, client
        self.conn: sqlite3.Connection
        # Set by the route before its endpoint runs, unless the endpoint is open to anyone.
        self.user: dict[str, Any]

    def query(self) -> dict[str, str]:
        from urllib.parse import parse_qsl

        return dict(parse_qsl(self.query_text, keep_blank_values=True))

    def cookie(self, wanted: str) -> str:
        for part in self.headers.get("cookie", "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == wanted:
                return value
        return ""

    def read[M: Model](self, model: type[M]) -> M:
        """The body, checked."""
        if not self.body:
            raise Invalid(["body"], "Field required", "missing")
        try:
            given = json.loads(self.body)
        except (ValueError, RecursionError) as error:
            at = [error.pos] if isinstance(error, json.JSONDecodeError) else []
            raise Invalid(["body", *at], "JSON decode error", "json_invalid") from None
        return model.parse(given, ["body"])


type Answer = str | Response | None
type Endpoint = Callable[..., Any]


def to_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class Routes:
    """Endpoints by method and path. A part of a path in braces is an id, or text if it says so.

    An endpoint answers with JSON text, a Response, or None for 204. An `async` one may wait.
    """

    def __init__(self) -> None:
        self._by_shape: dict[int, list[tuple[str, list[str], Endpoint, bool, int]]] = {}
        self.listed: list[tuple[str, str]] = []

    def add(self, method: str, path: str, *, public: bool = False, status: int = 200):
        def register(endpoint: Endpoint) -> Endpoint:
            parts = path.split("/")
            row = (method, parts, endpoint, public, status)
            self._by_shape.setdefault(len(parts), []).append(row)
            self.listed.append((method, path))
            return endpoint

        return register

    def find(self, method: str, path: str) -> tuple[Endpoint, list[Any], bool, int] | None:
        """What answers this request. None when it is for the page."""
        given = path.split("/")
        allowed = []
        method = "GET" if method == "HEAD" else method
        for wanted, parts, endpoint, public, status in self._by_shape.get(len(given), ()):
            if not all(p == g or (p[:1] == "{" and g) for p, g in zip(parts, given)):
                continue
            if wanted != method:
                allowed.append(wanted)
                continue
            named = [(p, g) for p, g in zip(parts, given) if p[:1] == "{"]
            return endpoint, named, public, status
        # What cannot be read here may still be a file of the page, which says itself when it is not.
        if allowed and method != "GET":
            raise HTTPError(405, "Method Not Allowed", {"allow": ", ".join(allowed)})
        return None


def path_values(named: list[tuple[str, str]]) -> list[Any]:
    return [g if p.endswith(":text}") else parse_id(g, ["path", p[1:-1]]) for p, g in named]
