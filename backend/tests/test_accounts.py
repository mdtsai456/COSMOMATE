from __future__ import annotations

from contextlib import closing
from pathlib import Path

import pytest

from app import accounts, migrations
from app.db import get_connection, init_db
from app.main import app
from app.routers import auth
from app.users import change_user
from tests.conftest import TestClient, auth_header, login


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
    assert client.get("/session", headers=auth_header(token)).json()["user"]["display_name"] == "學生 J"

    _type(monkeypatch, "second-secret", "second-secret")
    accounts.main(["password", "student010"])
    assert _status(client, "student010", "first-secret") == 401
    assert client.get("/session", headers=auth_header(token)).status_code == 401, "ends earlier logins"
    login(client, "student010", "second-secret")

    accounts.main(["disable", "student010"])
    assert _status(client, "student010", "second-secret") == 401
    accounts.main(["enable", "student010"])
    login(client, "student010", "second-secret")


def test_a_password_given_while_another_is_changed_stays(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Else someone who stole a login could keep it from the Admin who ends it."""
    stolen = auth_header(login(client, "student001"))
    hash_password = auth.hash_new_password

    def hash_slowly(password: str) -> str:
        with closing(get_connection()) as conn:
            student = conn.execute("SELECT user_id FROM users WHERE username = 'student001'").fetchone()
            change_user(conn, student["user_id"], password_hash=hash_password("from-the-admin"))
            conn.commit()
        return hash_password(password)

    monkeypatch.setattr(auth, "hash_new_password", hash_slowly)
    change = {"current": "password123", "new": "from-the-thief"}
    assert client.post("/me/password", headers=stolen, json=change).status_code == 401
    login(client, "student001", "from-the-admin")


def test_code_that_is_older_than_the_database_leaves_it_alone(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(migrations, "STEPS", migrations.STEPS[:-1])
    with pytest.raises(RuntimeError, match="newer"):
        init_db()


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
