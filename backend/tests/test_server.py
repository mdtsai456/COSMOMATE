"""The server itself: how it reads requests that arrive in pieces, in a row, or broken."""

from __future__ import annotations

import json
import socket
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest

from app import server, taiwan
from app.db import get_db_path
from app.routers import routes
from tests.conftest import TestClient, auth_header, login

HELLO = b"GET /health HTTP/1.1\r\nHost: x\r\n\r\n"
BYE = b"GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"


def connect(client: TestClient) -> socket.socket:
    return socket.create_connection((client.base_url.host, client.base_url.port), timeout=5)


def read_all(raw: socket.socket) -> bytes:
    got = b""
    while piece := raw.recv(65536):
        got += piece
    return got


def test_requests_sent_in_a_row_are_answered_in_order(client: TestClient) -> None:
    body = b'{"username":"nobody","password":"x"}'
    sign_in = b"POST /auth/login HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n%s" % (len(body), body)
    with connect(client) as raw:
        # Checking a password takes a while, and what was asked after it still waits its turn.
        raw.sendall(HELLO + sign_in + BYE)
        answers = read_all(raw).split(b"HTTP/1.1 ")[1:]
    assert [answer[:3] for answer in answers] == [b"200", b"401", b"200"]


def test_a_request_may_arrive_byte_by_byte(client: TestClient) -> None:
    with connect(client) as raw:
        for byte in BYE:
            raw.sendall(bytes([byte]))
        assert read_all(raw).endswith(b'{"status":"ok"}')


@pytest.mark.parametrize(
    ("sent", "status"),
    [
        (b"nonsense\r\n\r\n", b"400"),
        (b"GET / HTTP/1.1\r\nHost: x\r\nX: " + b"a" * server.MAX_HEAD + b"\r\n\r\n", b"431"),
        (b"GET /" + b"a" * server.MAX_HEAD + b" HTTP/1.1\r\nHost: x\r\n\r\n", b"431"),
        (
            b"POST /auth/login HTTP/1.1\r\nHost: x\r\nContent-Length: 5\r\n"
            b"Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
            b"400",
        ),
    ],
)
def test_what_cannot_be_read_is_refused(client: TestClient, sent: bytes, status: bytes) -> None:
    with connect(client) as raw:
        raw.sendall(sent)
        assert raw.recv(65536)[9:12] == status
    assert client.get("/health").status_code == 200


def test_a_body_that_is_too_large_is_refused(client: TestClient) -> None:
    with connect(client) as raw:
        raw.sendall(b"POST /auth/login HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n")
        piece = b"100000\r\n" + b"a" * 0x100000 + b"\r\n"
        try:
            for _ in range(5):
                raw.sendall(piece)
            status = raw.recv(65536)[9:12]
        except ConnectionError:
            # Closed before all of it was sent, which is a refusal as well.
            status = b"413"
    assert status == b"413"
    assert client.get("/health").status_code == 200


def test_answers_nobody_reads_do_not_pile_up(client: TestClient) -> None:
    ask = b"GET / HTTP/1.1\r\nHost: x\r\nAccept-Encoding: identity\r\n\r\n"
    page = len(client.get("/", headers={"Accept-Encoding": "identity"}).content)
    with connect(client) as raw:
        raw.sendall(ask * 400)
        time.sleep(0.3)
        [connection] = [c for c in client._served._server._open if c.full]
        assert connection.transport.get_write_buffer_size() < 5 * page
        # Once they are read, the rest is answered too.
        got = 0
        while got < 400 * page:
            got += len(raw.recv(1 << 20))


def test_who_stops_reading_is_let_go(client: TestClient) -> None:
    with connect(client) as raw:
        raw.sendall(b"GET / HTTP/1.1\r\nHost: x\r\n\r\n" * 400)
        time.sleep(0.3)
        [connection] = [c for c in client._served._server._open if c.full]
        for _ in range(2):
            late = connection.last + server.IDLE_SECONDS + 1
            client._loop.call_soon_threadsafe(connection.close_if_idle, late)
        time.sleep(0.3)
        assert connection not in client._served._server._open


def test_a_locked_database_keeps_only_those_who_write_waiting(client: TestClient) -> None:
    headers = auth_header(login(client, "student001"))
    case_id = client.get("/cases", headers=headers).json()[0]["case_id"]
    mood = {"mood": "happy", "entry_date": taiwan.today().isoformat()}
    with closing(sqlite3.connect(get_db_path(), isolation_level=None)) as other:
        other.execute("BEGIN IMMEDIATE")
        with ThreadPoolExecutor() as aside:
            saving = aside.submit(client.put, f"/cases/{case_id}/moods", headers=headers, json=mood)
            time.sleep(0.2)
            began = time.monotonic()
            assert client.get("/health").status_code == 200
            assert time.monotonic() - began < 1
            assert not saving.done()
            other.execute("ROLLBACK")
            assert saving.result().status_code == 200


def test_head_tells_the_length_without_the_body(client: TestClient) -> None:
    resp = client.head("/")
    assert resp.status_code == 200
    assert int(resp.headers["content-length"]) > 0
    assert resp.content == b""


def test_a_wrong_method_is_told_which_ones_there_are(client: TestClient) -> None:
    resp = client.request("PATCH", "/cases")
    assert resp.status_code == 405
    assert set(resp.headers["allow"].split(", ")) == {"GET", "POST"}


def test_the_documentation_lists_every_endpoint(client: TestClient) -> None:
    documented = client.get("/openapi.json").json()["paths"]
    listed = {(m.upper(), path) for path, methods in documented.items() for m in methods}
    pages = {"/docs", "/redoc", "/openapi.json"}
    ours = {(m, path.replace(":text}", "}")) for m, path in routes.listed if path not in pages}
    assert listed == ours


def test_one_answer_opens_the_page(client: TestClient) -> None:
    headers = auth_header(login(client, "expert001"))
    ask = lambda path: client.get(path, headers=headers).json()  # noqa: E731
    cases = ask("/cases")
    assert len(cases) > 1
    for case in cases:
        case_id = case["case_id"]
        assert ask(f"/session?case={case_id}") == {
            "user": ask("/me"),
            "cases": cases,
            "unread_count": ask("/notifications/unread-count")["count"],
            "case_id": case_id,
            "tasks": ask(f"/cases/{case_id}/tasks"),
            "moods": ask(f"/cases/{case_id}/moods"),
        }


@pytest.mark.parametrize("asked", ["", "?case=", "?case=999999", "?case=abc", "?case=1%20OR%201"])
def test_a_case_the_user_lacks_opens_the_newest_of_theirs(client: TestClient, asked: str) -> None:
    headers = auth_header(login(client, "student001"))
    mine = [case["case_id"] for case in client.get("/cases", headers=headers).json()]
    opened = client.get(f"/session{asked}", headers=headers).json()
    assert opened["case_id"] == max(mine)
    assert json.dumps(opened["tasks"]) == "[]"
    assert client.get("/session").status_code == 401
