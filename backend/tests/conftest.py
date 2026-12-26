from __future__ import annotations

import asyncio
import threading
from collections.abc import Generator
from functools import partial
from contextlib import closing
from pathlib import Path

import bcrypt
import httpx
import pytest

from app.db import get_connection, init_db
from app import login_limit
from app.main import App, app
from app.seed import seed_accounts


class TestClient(httpx.Client):
    """A client of the server itself, which runs in a thread for as long as the client is open."""

    __test__ = False

    def __init__(self, served: App) -> None:
        super().__init__(timeout=30, follow_redirects=True)
        self._served = served

    def __enter__(self) -> TestClient:
        started = threading.Event()
        failed: list[BaseException] = []

        async def serve() -> None:
            self._loop, self._leaving = asyncio.get_running_loop(), asyncio.Event()
            self.base_url = f"http://127.0.0.1:{await self._served.start('127.0.0.1', 0)}"
            started.set()
            await self._leaving.wait()
            await self._served.stop()

        def run() -> None:
            try:
                asyncio.run(serve())
            except BaseException as error:
                failed.append(error)
                started.set()

        self._thread = threading.Thread(target=run)
        self._thread.start()
        started.wait()
        if failed:
            raise failed[0]
        return super().__enter__()

    def __exit__(self, *raised: object) -> None:
        super().__exit__(*raised)
        self._loop.call_soon_threadsafe(self._leaving.set)
        self._thread.join()


@pytest.fixture(autouse=True)
def quick_passwords(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hashing as slowly as the real server does would add a second to every test."""
    monkeypatch.setattr(bcrypt, "gensalt", partial(bcrypt.gensalt, rounds=4))


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[TestClient, None, None]:
    """A server whose demo cases exist but are still empty."""
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "test.db"))
    login_limit._tries.clear()
    init_db()
    with closing(get_connection()) as conn:
        seed_accounts(conn)
        conn.commit()
    with TestClient(app) as test_client:
        yield test_client


def login(client: TestClient, username: str, password: str = "password123") -> str:
    resp = client.post("/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 204, resp.text
    token = resp.cookies["session"]
    # Each request says whose it is. What is kept would be sent with those of others, too.
    client.cookies.clear()
    return token


def auth_header(token: str) -> dict[str, str]:
    return {"Cookie": f"session={token}"}


def opened(client: TestClient, token: str, case_id: int | None = None) -> dict:
    """What the page shows someone, of that case or else of their newest."""
    resp = client.get("/session", params={"case": case_id or ""}, headers=auth_header(token))
    assert resp.status_code == 200, resp.text
    shown = resp.json()
    assert case_id in (None, shown.get("case_id")), "not a case of theirs"
    return shown


def primary_case_id(client: TestClient, token: str) -> int:
    """Return Case-S001 when visible, otherwise the first listed case."""
    cases = opened(client, token)["cases"]
    named = [case for case in cases if case["case_name"] == "Case-S001"]
    return (named or cases)[0]["case_id"]
