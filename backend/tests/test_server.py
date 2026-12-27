"""The server itself: how it reads requests that arrive in pieces, in a row, or broken."""

from __future__ import annotations

import json
import socket
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import pytest

from app import server, taiwan
from app.db import get_db_path
from app.routers import routes
from tests.conftest import TestClient, auth_header, login, opened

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


def test_a_header_that_never_ends_is_refused(client: TestClient) -> None:
    """The parser keeps what is not whole to itself, and would do so without end."""
    with connect(client) as raw:
        raw.sendall(b"GET / HTTP/1.1\r\nHost: x\r\nX: ")
        try:
            for _ in range(64):
                raw.sendall(b"a" * 0x40000)
            status = raw.recv(65536)[9:12]
        except ConnectionError:
            # Closed before all of it was sent, which is a refusal as well.
            status = b"431"
    assert status == b"431"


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
    path = f"/cases/{client.get('/session', headers=headers).json()['case_id']}/moods"
    mood = {"mood": "happy", "entry_date": taiwan.today().isoformat()}
    with closing(sqlite3.connect(get_db_path(), isolation_level=None)) as other:
        other.execute("BEGIN IMMEDIATE")
        other.execute("UPDATE users SET display_name = 'x'")
        assert client.get("/session", headers=headers).json()["user"]["display_name"] == "學生 A"
        assert client.put(path, headers=headers, json=mood).status_code == 503
        other.execute("ROLLBACK")
    assert client.put(path, headers=headers, json=mood).status_code == 200


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_how_it_is_made_is_told_to_nobody_here(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 404


def test_what_is_about_people_is_kept_by_no_cache(client: TestClient) -> None:
    headers = auth_header(login(client, "student001"))
    for resp in (client.get("/session", headers=headers), client.get("/session")):
        assert resp.headers["cache-control"] == "no-store"


def test_a_monitor_may_ask_for_the_head_alone(client: TestClient) -> None:
    resp = client.head("/health")
    assert (resp.status_code, resp.content) == (200, b"")


def test_the_login_is_kept_where_no_script_reads_it(client: TestClient) -> None:
    who = {"username": "student001", "password": "password123"}
    plain = client.post("/auth/login", json=who)
    assert plain.content == b""
    assert "HttpOnly; SameSite=Strict" in plain.headers["set-cookie"]
    assert "Secure" not in plain.headers["set-cookie"]
    secure = client.post("/auth/login", json=who, headers={"X-Forwarded-Proto": "https"})
    assert "; Secure" in secure.headers["set-cookie"]
    client.cookies.clear()

    assert client.post("/auth/login", json=who).status_code == 204
    assert client.get("/session").status_code == 200, "the cookie alone is enough"
    client.post("/auth/logout")
    assert client.get("/session").status_code == 401


@pytest.mark.parametrize(("site", "status"), [
    ("cross-site", 403), ("same-site", 403), ("same-origin", 204), ("none", 204), (None, 204),
])
def test_no_other_site_acts_for_the_user(client: TestClient, site: str | None, status: int) -> None:
    from_there = {"Sec-Fetch-Site": site} if site else {}
    who = {"username": "student001", "password": "password123"}
    assert client.post("/auth/login", json=who, headers=from_there).status_code == status


def test_people_change_their_own_password(client: TestClient) -> None:
    before = auth_header(login(client, "student001"))
    change = lambda **body: client.post("/me/password", headers=before, json=body)  # noqa: E731
    assert change(current="wrong", new="a-new-secret").status_code == 403
    assert change(current="password123", new="short").status_code == 422
    changed = change(current="password123", new="a-new-secret")
    assert changed.status_code == 204
    client.cookies.clear()
    assert client.get("/session", headers=before).status_code == 401, "other logins end"
    assert client.get("/session", headers=auth_header(changed.cookies["session"])).status_code == 200
    login(client, "student001", "a-new-secret")


def test_head_tells_the_length_without_the_body(client: TestClient) -> None:
    resp = client.head("/")
    assert resp.status_code == 200
    assert int(resp.headers["content-length"]) > 0
    assert resp.content == b""


def test_a_wrong_method_is_told_which_ones_there_are(client: TestClient) -> None:
    resp = client.request("PUT", "/tasks/1")
    assert resp.status_code == 405
    assert set(resp.headers["allow"].split(", ")) == {"PATCH", "DELETE"}


def test_the_documentation_lists_every_endpoint() -> None:
    text = Path(server.__file__).with_name("openapi.json").read_text("utf-8")
    documented = json.loads(text)["paths"]
    listed = {(m.upper(), path) for path, methods in documented.items() for m in methods}
    ours = {(m, path.replace(":text}", "}")) for m, path in routes.listed}
    assert listed == ours


def test_one_answer_opens_the_page(client: TestClient) -> None:
    token = login(client, "expert001")
    cases = opened(client, token)["cases"]
    assert len(cases) > 1
    for case in cases:
        shown = opened(client, token, case["case_id"])
        assert shown["user"]["username"] == "expert001"
        assert shown["cases"] == cases
        assert (shown["tasks"], shown["comments"], shown["moods"]) == ([], [], [])
        assert shown["notifications"] == client.get("/notifications", headers=auth_header(token)).json()


@pytest.mark.parametrize("asked", ["", "?case=", "?case=999999", "?case=abc", "?case=1%20OR%201"])
def test_a_case_the_user_lacks_opens_the_newest_of_theirs(client: TestClient, asked: str) -> None:
    headers = auth_header(login(client, "student001"))
    mine = [case["case_id"] for case in client.get("/session", headers=headers).json()["cases"]]
    opened = client.get(f"/session{asked}", headers=headers).json()
    assert opened["case_id"] == max(mine)
    assert json.dumps(opened["tasks"]) == "[]"
    assert client.get("/session").status_code == 401
