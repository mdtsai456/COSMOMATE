"""How a page learns of what others did, and what outlasts a deleted task."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import taiwan
from app.db import get_connection, init_db
from app.migrations import STEPS
from tests.conftest import auth_header, login

PLAN = {"daily_duration": "10 分鐘", "times_per_week": 7, "weeks": 12}


@pytest.fixture()
def people(client: TestClient) -> dict[str, dict[str, str]]:
    return {
        name: auth_header(login(client, f"{name}001")) for name in ("expert", "parent", "student")
    }


def _case(client: TestClient, headers: dict[str, str]) -> dict:
    return next(c for c in client.get("/cases", headers=headers).json() if c["case_name"] == "Case-S001")


def _assign(client: TestClient, headers: dict[str, str], count: int = 1, **more) -> list[dict]:
    path = f"/cases/{_case(client, headers)['case_id']}/assignments"
    body = {"tasks": [{"title": f"任務 {n}"} for n in range(count)], **more}
    resp = client.post(path, headers=headers, json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()["tasks"]


def test_every_change_to_a_case_shows_in_its_revision(client: TestClient, people) -> None:
    expert, student = people["expert"], people["student"]
    case_id = _case(client, expert)["case_id"]
    task = f"/tasks/{_assign(client, expert)[0]['task_id']}"
    mood = {"mood": "calm", "entry_date": taiwan.today().isoformat()}
    changes = [
        ("PATCH", task, expert, {"title": "新標題"}),
        ("POST", f"{task}/comments", people["parent"], {"content": "留言"}),
        ("PUT", f"/cases/{case_id}/moods", student, mood),
        ("POST", f"{task}/complete", student, None),
        ("DELETE", f"{task}/complete", student, None),
        ("DELETE", task, expert, None),
        ("DELETE", f"/cases/{case_id}/tasks", expert, None),
    ]
    seen = [_case(client, expert)["revision"]]
    for method, path, who, body in changes:
        assert client.request(method, path, headers=who, json=body).status_code < 300, path
        seen.append(_case(client, expert)["revision"])
    assert seen == list(range(seen[0], seen[0] + len(changes) + 1))

    client.get(f"/cases/{case_id}/tasks", headers=expert)
    assert _case(client, expert)["revision"] == seen[-1], "reading changes nothing"


def test_a_plan_is_told_once_with_how_many_tasks_it_has(client: TestClient, people) -> None:
    tasks = _assign(client, people["expert"], recurring=PLAN)
    for name in ("student", "parent"):
        (told,) = client.get("/notifications", headers=people[name]).json()
        assert told["task_count"] == len(tasks) == 84
        assert told["task_id"] == tasks[-1]["task_id"], "the one to do first"


def test_the_news_of_an_assignment_outlasts_its_first_task(client: TestClient, people) -> None:
    second, first = _assign(client, people["expert"], count=2)
    client.delete(f"/tasks/{first['task_id']}", headers=people["expert"])
    (told,) = client.get("/notifications", headers=people["student"]).json()
    assert (told["task_id"], told["task_count"]) == (second["task_id"], 1)

    client.delete(f"/tasks/{second['task_id']}", headers=people["expert"])
    assert client.get("/notifications", headers=people["student"]).json() == []


def test_finished_tasks_still_count_after_they_are_deleted(client: TestClient, people) -> None:
    expert, student = people["expert"], people["student"]
    tasks = _assign(client, expert, count=3)
    for task in tasks[:2]:
        client.post(f"/tasks/{task['task_id']}/complete", headers=student)
    client.delete(f"/tasks/{tasks[0]['task_id']}", headers=expert)
    assert _case(client, student)["removed_done_count"] == 1
    client.delete(f"/cases/{_case(client, expert)['case_id']}/tasks", headers=expert)
    assert _case(client, student)["removed_done_count"] == 2


def test_a_plan_ends_without_what_was_finished(client: TestClient, people) -> None:
    expert, student = people["expert"], people["student"]
    tasks = _assign(client, expert, recurring={**PLAN, "weeks": 1})
    case = f"/cases/{_case(client, expert)['case_id']}"
    path = f"{case}/assignments/{tasks[0]['assignment_id']}"
    client.post(f"/tasks/{tasks[-1]['task_id']}/complete", headers=student)
    left = lambda: client.get(f"{case}/tasks", headers=student).json()  # noqa: E731

    assert client.delete(path, headers=people["parent"]).status_code == 403
    assert client.delete(path, headers=student).status_code == 403
    assert len(left()) == 7
    assert client.delete(path, headers=expert).status_code == 204
    assert [task["task_id"] for task in left()] == [tasks[-1]["task_id"]]

    other = _assign(client, expert)[0]["assignment_id"]
    assert client.delete(f"{case}/assignments/{other}", headers=expert).status_code == 204
    assert client.delete(f"{case}/assignments/{other}", headers=expert).status_code == 404
    assert len(left()) == 1


def test_a_database_from_before_is_brought_up_to_date(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "old.db"))
    with closing(sqlite3.connect(tmp_path / "old.db")) as old:
        old.executescript(Path(__file__).with_name("schema_before_versions.sql").read_text("utf-8"))
        old.executescript(
            """
            INSERT INTO users (user_id, username, display_name, role)
            VALUES (1, 's', '學生', 'Student'), (2, 'p', '家長', 'Parent'), (3, 'e', '專家', 'Expert');
            INSERT INTO cases (case_id, student_id, parent_id, expert_id) VALUES (1, 1, 2, 3);
            INSERT INTO task_assignments (assignment_id, case_id, assigned_by) VALUES (1, 1, 3), (2, 1, 3);
            INSERT INTO tasks (task_id, assignment_id, title) VALUES (1, 1, 'a'), (2, 1, 'b'), (3, 2, 'c');
            INSERT INTO notifications (user_id, type, task_id, case_id, actor_id) VALUES
                (1, 'task_assigned', 1, 1, 3), (1, 'task_assigned', 2, 1, 3),
                (2, 'task_assigned', 1, 1, 3), (2, 'task_assigned', 2, 1, 3),
                (1, 'task_assigned', 3, 1, 3),
                (3, 'task_completed', 1, 1, 1), (3, 'task_completed', 2, 1, 1);
            """
        )
    for _start in range(2):
        init_db()
        with closing(get_connection()) as conn:
            told = conn.execute("SELECT user_id, type, task_id FROM notifications ORDER BY 1, 3")
            assert [tuple(row) for row in told] == [
                (1, "task_assigned", 1),
                (1, "task_assigned", 3),
                (2, "task_assigned", 1),
                (3, "task_completed", 1),
                (3, "task_completed", 2),
            ]
            case = conn.execute("SELECT revision, removed_done_count FROM v_case_details").fetchone()
            assert tuple(case) == (0, 0)
            assert conn.execute("PRAGMA user_version").fetchone()[0] == len(STEPS)
