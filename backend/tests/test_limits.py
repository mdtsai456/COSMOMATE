"""What the server refuses, and how it says so."""

from __future__ import annotations

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app import login_limit, taiwan
from tests.conftest import auth_header, login, primary_case_id

TOO_LARGE = 2**63


def test_ids_too_large_for_the_database_are_refused(client: TestClient) -> None:
    expert = auth_header(login(client, "expert001"))
    assert client.get(f"/tasks/{TOO_LARGE}/comments", headers=expert).status_code == 422
    assert client.get(f"/cases/{TOO_LARGE}/tasks", headers=expert).status_code == 422
    new_case = {"student_id": TOO_LARGE, "parent_id": 1}
    assert client.post("/cases", headers=expert, json=new_case).status_code == 422


@pytest.mark.parametrize(
    "task", [{"title": "長" * 201}, {"title": "任務", "content": "長" * 2001}]
)
def test_overlong_task_text_is_refused(client: TestClient, task: dict[str, str]) -> None:
    expert = login(client, "expert001")
    path = f"/cases/{primary_case_id(client, expert)}/assignments"
    resp = client.post(path, headers=auth_header(expert), json={"tasks": [task]})
    assert resp.status_code == 422


@pytest.mark.parametrize(
    ("given", "kept"),
    [
        ("2026-08-20", "2026-08-20 18:00"),
        ("2026-08-20T09:30", "2026-08-20 09:30"),
        ("2026-08-20 09:30:59", "2026-08-20 09:30"),
        ("2026-08-20T20:00Z", "2026-08-21 04:00"),
        (" ", None),
        ("下週三", 422),
        ("2026-02-30", 422),
        ("9999-12-31T23:00Z", 422),
    ],
)
def test_a_deadline_is_kept_in_one_format(
    client: TestClient, given: str, kept: str | int | None
) -> None:
    expert = login(client, "expert001")
    path = f"/cases/{primary_case_id(client, expert)}/assignments"
    task = {"title": "任務", "deadline": given}
    resp = client.post(path, headers=auth_header(expert), json={"tasks": [task]})
    answer = resp.json()["tasks"][0]["deadline"] if resp.status_code == 200 else resp.status_code
    assert answer == kept


def test_a_plan_takes_the_longest_content_and_only_one_task(client: TestClient) -> None:
    expert = login(client, "expert001")
    path = f"/cases/{primary_case_id(client, expert)}/assignments"
    plan = {"daily_duration": "10 分鐘", "times_per_week": 1, "weeks": 1}
    task = {"title": "任務", "content": "長" * 2000}

    one = client.post(path, headers=auth_header(expert), json={"tasks": [task], "recurring": plan})
    assert one.status_code == 200, one.text
    two = {"tasks": [task, task], "recurring": plan}
    assert client.post(path, headers=auth_header(expert), json=two).status_code == 422


def test_tomorrow_has_no_mood_yet(client: TestClient) -> None:
    student = login(client, "student001")
    path = f"/cases/{primary_case_id(client, student)}/moods"
    for days, status in ((0, 200), (1, 400)):
        day = (taiwan.today() + timedelta(days=days)).isoformat()
        mood = {"mood": "calm", "note": None, "entry_date": day}
        resp = client.put(path, headers=auth_header(student), json=mood)
        assert resp.status_code == status


def _try(client: TestClient, username: str, password: str) -> int:
    return client.post("/auth/login", json={"username": username, "password": password}).status_code


def test_passwords_can_only_be_guessed_a_few_times(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock = [1000.0]
    monkeypatch.setattr(login_limit, "monotonic", lambda: clock[0])
    for name in ("expert001", "nobody"):
        assert {_try(client, name, "wrong") for _ in range(login_limit.TRIES)} == {401}
        assert _try(client, name, "password123") == 429
    assert _try(client, "parent001", "password123") == 200, "others are not held up"

    clock[0] += login_limit.WINDOW_SECONDS
    assert _try(client, "expert001", "password123") == 200


def test_signing_in_forgets_the_tries_before(client: TestClient) -> None:
    for _ in range(3):
        for _ in range(login_limit.TRIES - 1):
            assert _try(client, "expert001", "wrong") == 401
        assert _try(client, "expert001", "password123") == 200
