"""Speaks HTTP/1.1. `httptools`, the parser of Node.js, reads it; this keeps the connections.

Everything but checking passwords and calling push services runs on one thread, with one connection
to the database. A query takes a fraction of a millisecond, less than handing it to another would.
"""

from __future__ import annotations

import asyncio
import logging
from collections import deque
from collections.abc import Callable, Coroutine
from http import HTTPStatus
from time import gmtime, monotonic, time

import httptools

from app.web import HTTPError, Request, Response

log = logging.getLogger("cosmomate")

MAX_HEAD = 64 * 1024
MAX_BODY = 4 * 1024 * 1024
IDLE_SECONDS = 75
# How long a request may take to arrive.
SLOW_SECONDS = 60
SHUTDOWN_SECONDS = 10

_STATUS_LINES = {
    status.value: f"HTTP/1.1 {status.value} {status.phrase}\r\n" for status in HTTPStatus
}

type Handler = Callable[[Request], Response | Coroutine[None, None, Response]]
type Refuse = Callable[[HTTPError], Response]


class Connection(asyncio.Protocol):
    __slots__ = (
        "body", "full", "handle", "headers", "held", "last", "most", "open", "parser", "peer", "refuse",
        "size", "task", "transport", "unsent", "url", "waiting", "too_large", "ending",
    )

    def __init__(self, handle: Handler, refuse: Refuse, open_connections: set[Connection]) -> None:
        self.handle, self.refuse, self.open = handle, refuse, open_connections
        self.waiting: deque[tuple[Request | HTTPError, bool]] = deque()
        self.task: asyncio.Task[None] | None = None
        self.last, self.size, self.unsent = monotonic(), 0, 0
        self.ending = self.full = False
        self.on_message_begin()

    # ---- What the event loop calls

    def connection_made(self, transport: asyncio.Transport) -> None:
        self.transport = transport
        peer = transport.get_extra_info("peername")
        self.peer = peer[0] if peer else "unknown"
        self.parser = httptools.HttpRequestParser(self)
        self.open.add(self)

    def connection_lost(self, _exc: Exception | None) -> None:
        self.open.discard(self)
        self.waiting.clear()

    def data_received(self, data: bytes) -> None:
        if self.ending:
            return
        if not self.size:
            self.last = monotonic()
        self.size += len(data)
        try:
            # The parser tells nothing of a header before it is whole, and holds on to it meanwhile.
            if self.size - len(data) > self.most:
                self._refuse_size(431 if self.most == MAX_HEAD else 413)
            self.parser.feed_data(data)
        except httptools.HttpParserUpgrade:
            # Nothing here speaks another protocol. The request is answered as it is.
            self.ending = True
        except (httptools.HttpParserError, HTTPError):
            refusal = self.too_large or HTTPError(400, "Invalid HTTP request received.")
            self.waiting.append((refusal, False))
            self.ending = True
        self._answer()

    def pause_writing(self) -> None:
        """The other side does not read what it is sent, so nothing more is read or answered."""
        self.full = True
        self.transport.pause_reading()

    def resume_writing(self) -> None:
        self.full = False
        self._go_on()

    # ---- What the parser calls

    def on_message_begin(self) -> None:
        self.url, self.headers, self.body = b"", {}, []
        self.held, self.most, self.too_large = 0, MAX_HEAD, None

    def on_url(self, url: bytes) -> None:
        self.url += url
        self._limit(len(url), MAX_HEAD, 431)

    def on_header(self, name: bytes, value: bytes) -> None:
        self.headers[name.decode("latin-1").lower()] = value.decode("latin-1")
        self._limit(len(name) + len(value), MAX_HEAD, 431)

    def on_headers_complete(self) -> None:
        self.held, self.most = 0, MAX_HEAD + MAX_BODY
        if self.headers.get("expect", "").lower() == "100-continue" and not self.waiting:
            self.transport.write(b"HTTP/1.1 100 Continue\r\n\r\n")

    def on_body(self, body: bytes) -> None:
        self.body.append(body)
        self._limit(len(body), MAX_BODY, 413)

    def on_message_complete(self) -> None:
        path, _, query = self.url.decode("latin-1").partition("?")
        method = self.parser.get_method().decode("ascii")
        asked = Request(method, path, query, self.headers, b"".join(self.body), self.peer)
        self.waiting.append((asked, self.parser.should_keep_alive()))
        self.size = 0

    def _limit(self, more: int, most: int, status: int) -> None:
        """Counts the head, then the body. Raising ends the parsing, which then answers with it."""
        self.held += more
        if self.held > most:
            self._refuse_size(status)

    def _refuse_size(self, status: int) -> None:
        self.too_large = HTTPError(status, HTTPStatus(status).phrase)
        raise self.too_large

    # ---- Answering, one after another

    def _answer(self) -> None:
        while self.waiting and not self.task and not self.full:
            asked, keep = self.waiting.popleft()
            if isinstance(asked, HTTPError):
                self._send(self.refuse(asked), False, True)
                return
            answer = self.handle(asked)
            if isinstance(answer, Response):
                self._send(answer, keep, asked.method != "HEAD")
            else:
                self.transport.pause_reading()
                self.task = asyncio.ensure_future(self._answer_later(answer, keep, asked))

    async def _answer_later(
        self, answer: Coroutine[None, None, Response], keep: bool, asked: Request
    ) -> None:
        response = await answer
        self.task = None
        if self.transport.is_closing():
            return
        self._send(response, keep, asked.method != "HEAD")
        self._go_on()

    def _go_on(self) -> None:
        self._answer()
        if not (self.task or self.full or self.transport.is_closing()):
            self.transport.resume_reading()

    def _send(self, response: Response, keep: bool, with_body: bool) -> None:
        self.last = monotonic()
        keep = keep and not self.ending
        head = [_STATUS_LINES[response.status], "date: ", _date(), "\r\n"]
        head += [f"{name}: {value}\r\n" for name, value in response.headers.items()]
        if response.status not in (204, 304):
            head.append(f"content-length: {len(response.body)}\r\n")
        head.append("\r\n" if keep else "connection: close\r\n\r\n")
        data = "".join(head).encode("latin-1")
        self.transport.write(data + response.body if with_body else data)
        if not keep:
            self.ending = True
            self.waiting.clear()
            self.transport.close()

    def close_if_idle(self, now: float) -> None:
        unsent = self.transport.get_write_buffer_size()
        if unsent < self.unsent:  # It is being read, however slowly.
            self.last = now
        self.unsent = unsent
        if not self.task and now - self.last > (SLOW_SECONDS if self.size else IDLE_SECONDS):
            # Closing waits until all is sent, which never happens if the other side stopped reading.
            if unsent:
                self.transport.abort()
            else:
                self.transport.close()


_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_dated = (0, "")


def _date() -> str:
    global _dated
    now = int(time())
    if _dated[0] != now:
        year, month, day, hour, minute, second, weekday, *_ = gmtime(now)
        named = f"{_DAYS[weekday]}, {day:02} {_MONTHS[month - 1]} {year}"
        _dated = (now, f"{named} {hour:02}:{minute:02}:{second:02} GMT")
    return _dated[1]


class Server:
    """Listens until it is closed. What is being answered then still gets its answer."""

    def __init__(self, handle: Handler, refuse: Refuse) -> None:
        self._handle, self._refuse = handle, refuse
        self._open: set[Connection] = set()

    async def start(self, host: str, port: int) -> int:
        loop = asyncio.get_running_loop()
        made = lambda: Connection(self._handle, self._refuse, self._open)  # noqa: E731
        self._server = await loop.create_server(made, host, port, backlog=1024)
        self._sweep()
        return self._server.sockets[0].getsockname()[1]

    def _sweep(self) -> None:
        now = monotonic()
        for connection in list(self._open):
            connection.close_if_idle(now)
        self._timer = asyncio.get_running_loop().call_later(5, self._sweep)

    async def close(self) -> None:
        self._timer.cancel()
        self._server.close()
        busy = [connection.task for connection in self._open if connection.task]
        if busy:
            await asyncio.wait(busy, timeout=SHUTDOWN_SECONDS)
        for connection in list(self._open):
            connection.transport.close()
