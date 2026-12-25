from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import accounts
from app.main import app
from tests.conftest import auth_header, login


def _type(monkeypatch: pytest.MonkeyPatch, *passwords: str) -> None:
    typed = iter(passwords)
    monkeypatch.setattr(accounts, "getpass", lambda _prompt: next(typed))


def _status(client: TestClient, username: str, password: str) -> int:
    return client.post("/auth/login", json={"username": username, "password": password}).status_code


def test_an_account_is_added_given_a_password_and_disabled(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _type(monkeypatch, "first-secret", "first-secret")
    accounts.main(["add", "student010", "Student", "學生 J"])
    token = login(client, "student010", "first-secret")
    assert client.get("/me", headers=auth_header(token)).json()["display_name"] == "學生 J"

    _type(monkeypatch, "second-secret", "second-secret")
    accounts.main(["password", "student010"])
    assert _status(client, "student010", "first-secret") == 401
    assert client.get("/me", headers=auth_header(token)).status_code == 401, "ends earlier logins"
    login(client, "student010", "second-secret")

    accounts.main(["disable", "student010"])
    assert _status(client, "student010", "second-secret") == 401
    accounts.main(["enable", "student010"])
    login(client, "student010", "second-secret")


@pytest.mark.parametrize(
    ("command", "passwords"),
    [
        (["password", "nobody"], ("long-enough", "long-enough")),
        (["add", "expert001", "Expert", "專家"], ("long-enough", "long-enough")),
        (["password", "expert001"], ("short", "short")),
        (["password", "expert001"], ("long-enough", "different-one")),
    ],
)
def test_what_cannot_be_done_is_told_and_changes_nothing(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, command: list[str], passwords: tuple[str]
) -> None:
    _type(monkeypatch, *passwords)
    with pytest.raises(SystemExit):
        accounts.main(command)
    login(client, "expert001")


def test_demo_accounts_are_made_only_when_asked_for(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "empty.db"))
    monkeypatch.delenv("DEMO_DATA", raising=False)
    with TestClient(app) as client:
        assert _status(client, "admin001", "password123") == 401
    monkeypatch.setenv("DEMO_DATA", "1")
    with TestClient(app) as client:
        login(client, "admin001")
