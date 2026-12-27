"""Telling phones of news: who is told, and what the services that carry it are given."""

from __future__ import annotations

import asyncio
import json
import threading
from base64 import urlsafe_b64decode
from contextlib import closing
from datetime import timedelta
from http.client import BadStatusLine

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from app import push, taiwan
from app.db import get_connection
from tests.conftest import TestClient, auth_header, login, primary_case_id

PHONE = "https://fcm.googleapis.com/fcm/send/abc"


def _bytes(text: str) -> bytes:
    return urlsafe_b64decode(text + "=" * (-len(text) % 4))


@pytest.mark.parametrize(
    ("endpoint", "ours"),
    [
        (PHONE, True),
        ("https://web.push.apple.com/abc", True),
        ("https://updates.push.services.mozilla.com/wpush/v2/abc", True),
        ("http://fcm.googleapis.com/abc", False),
        ("https://fcm.googleapis.com:8443/abc", False),
        ("https://127.0.0.1/abc", False),
        ("https://fcm.googleapis.com@evil.example/abc", False),
        ("https://evilpush.apple.com.example/abc", False),
        ("https://xfcm.googleapis.com/abc", False),
        ("https://[broken", False),
        (f"{PHONE} def", False),
        (f"{PHONE}é", False),
        (f"{PHONE}\r\nX: y", False),
    ],
)
def test_only_those_who_make_browsers_are_called(endpoint: str, ours: bool) -> None:
    assert push.is_push_service(endpoint) is ours


def test_a_push_is_signed_with_the_key_the_browser_was_given(client: TestClient) -> None:
    headers = auth_header(login(client, "student001"))
    given = client.get("/push/key", headers=headers).json()["key"]
    assert client.get("/push/key", headers=headers).json()["key"] == given, "one key for good"
    with closing(get_connection()) as conn:
        signed = push.the_key(conn).sign(PHONE)
    token, public = signed.removeprefix("vapid t=").split(", k=")
    assert public == given

    head, claims, signature = token.split(".")
    r, s = (int.from_bytes(half) for half in (_bytes(signature)[:32], _bytes(signature)[32:]))
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _bytes(public)).verify(
        encode_dss_signature(r, s), f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256())
    )
    assert json.loads(_bytes(claims))["aud"] == "https://fcm.googleapis.com"


def test_phones_are_told_of_what_is_new_and_unread(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    pushed: list[str] = []
    answer = [201]
    monkeypatch.setattr(push, "send", lambda endpoint, _key: pushed.append(endpoint) or answer[0])
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    for who, phone in ((student, PHONE), (expert, f"{PHONE}-expert")):
        assert client.put("/push/subscription", headers=who, json={"endpoint": phone}).status_code == 204
    elsewhere = {"endpoint": "https://example.com/"}
    assert client.put("/push/subscription", headers=student, json=elsewhere).status_code == 422
    case_id = primary_case_id(client, login(client, "expert001"))

    def assign() -> int:
        tasks = {"tasks": [{"title": "任務"}, {"title": "任務"}]}
        made = client.post(f"/cases/{case_id}/assignments", headers=expert, json=tasks)
        return made.json()["tasks"][0]["task_id"]

    with closing(get_connection()) as conn:
        news = push.News(conn, settle=0)

        def tell() -> list[str]:
            pushed.clear()
            asyncio.run(news.tell())
            return list(pushed)

        assert tell() == []
        task_id = assign()
        assert tell() == [PHONE], "once, and not who did it"
        assert tell() == []
        client.post(f"/tasks/{task_id}/complete", headers=student)
        client.delete(f"/tasks/{task_id}/complete", headers=student)
        assert tell() == [], "what was taken back is no news"

        for status in (0, 503):
            answer[0] = status
            assign()
            assert [tell() for _ in range(push.TRIES + 1)] == [[PHONE]] * push.TRIES + [[]]
        assign()
        assert tell() == [PHONE]
        answer[0] = 201
        assert (tell(), tell()) == ([PHONE], []), "it got through the second time"

        answer[0] = 410
        assign()
        assert tell() == [PHONE]
        assign()
        assert tell() == [], "a browser that is gone is forgotten"


def test_what_is_only_just_made_waits_until_it_has_settled(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Another change may have begun the wait long before."""
    pushed: list[str] = []
    monkeypatch.setattr(push, "send", lambda endpoint, _key: pushed.append(endpoint) or 201)
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    client.put("/push/subscription", headers=student, json={"endpoint": PHONE})
    case_id = primary_case_id(client, login(client, "expert001"))
    with closing(get_connection()) as conn:
        news = push.News(conn, settle=8)
        client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": [{"title": "任務"}]})
        asyncio.run(news.tell())
        assert pushed == []
        conn.execute("UPDATE notifications SET created_at = datetime('now', '-8 seconds')")
        conn.commit()
        asyncio.run(news.tell())
        assert pushed == [PHONE]


def test_a_reminder_is_told_as_soon_as_it_has_settled(client: TestClient) -> None:
    """And not at the next look, which a restart could come before."""
    expert = auth_header(login(client, "expert001"))
    case_id = primary_case_id(client, login(client, "expert001"))
    soon = (taiwan.now() + timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M")
    client.post(
        f"/cases/{case_id}/assignments", headers=expert, json={"tasks": [{"title": "任務", "deadline": soon}]}
    )
    with closing(get_connection()) as conn:
        # What the server's own watcher may have reminded of already.
        conn.execute("DELETE FROM notifications WHERE type = 'task_due'")
        conn.commit()
        news = push.News(conn)
        asyncio.run(news.tell())
        assert news._changed.is_set()
        news._changed.clear()
        asyncio.run(news.tell())
        assert not news._changed.is_set()


@pytest.mark.parametrize("broken", [f"{PHONE} def", f"{PHONE}é"])
def test_an_address_that_cannot_be_called_keeps_no_other_waiting(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, broken: str
) -> None:
    """One from before such addresses were refused."""
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    client.put("/push/subscription", headers=student, json={"endpoint": PHONE})
    case_id = primary_case_id(client, login(client, "expert001"))
    pushed: list[str] = []
    really_send = push.send

    def send(endpoint: str, key: push.Key) -> int:
        if endpoint == broken:
            return really_send(endpoint, key)
        pushed.append(endpoint)
        return 503

    monkeypatch.setattr(push, "send", send)
    with closing(get_connection()) as conn:
        conn.execute(
            "INSERT INTO push_subscriptions (endpoint, user_id) SELECT ?, user_id FROM push_subscriptions",
            (broken,),
        )
        conn.commit()
        news = push.News(conn, settle=0)
        client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": [{"title": "任務"}]})
        for _ in range(push.TRIES + 1):
            asyncio.run(news.tell())
    assert pushed == [PHONE] * push.TRIES


@pytest.mark.parametrize("failure", [BadStatusLine("nonsense"), TimeoutError()])
def test_an_answer_that_makes_no_sense_is_none(
    monkeypatch: pytest.MonkeyPatch, failure: Exception
) -> None:
    def fail(*_args: object, **_more: object) -> None:
        raise failure

    monkeypatch.setattr(push.HTTPSConnection, "request", fail)
    assert push.send(PHONE, push.Key()) == 0


def test_a_push_service_that_does_not_answer_keeps_no_login_waiting(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    answered = threading.Event()
    monkeypatch.setattr(push, "send", lambda _endpoint, _key: 201 if answered.wait(10) else 0)
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    for number in range(40):
        client.put("/push/subscription", headers=student, json={"endpoint": f"{PHONE}-{number}"})
    case_id = primary_case_id(client, login(client, "expert001"))

    async def tell() -> None:
        news = push.News(conn, settle=0)
        client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": [{"title": "任務"}]})
        telling = asyncio.create_task(news.tell())
        await asyncio.sleep(0.1)
        try:
            # As a password is checked.
            await asyncio.wait_for(asyncio.to_thread(lambda: None), 2)
        finally:
            answered.set()
            await telling

    with closing(get_connection()) as conn:
        asyncio.run(tell())
