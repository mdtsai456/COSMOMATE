"""How a page learns of what others did, and what outlasts a deleted task."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import timedelta
from pathlib import Path

import pytest

from app import taiwan
from app.cases import cases_json
from app.db import get_connection, init_db
from app.migrations import STEPS
from app.notifications import notifications_json
from tests.conftest import TestClient, auth_header, login

PLAN = {"daily_duration": "10 分鐘", "weekdays": [1, 2, 3, 4, 5, 6, 7], "weeks": 12}


@pytest.fixture()
def people(client: TestClient) -> dict[str, dict[str, str]]:
    return {
        name: auth_header(login(client, f"{name}001")) for name in ("expert", "parent", "student")
    }


def _case(client: TestClient, headers: dict[str, str]) -> dict:
    return next(c for c in client.get("/session", headers=headers).json()["cases"] if c["case_name"] == "Case-S001")


def _assign(client: TestClient, headers: dict[str, str], count: int = 1, **more) -> list[dict]:
    path = f"/cases/{_case(client, headers)['case_id']}/assignments"
    body = {"tasks": [{"title": f"任務 {n}"} for n in range(count)], **more}
    resp = client.post(path, headers=headers, json=body)
    assert resp.status_code == 200, resp.text
    return resp.json()["tasks"]


def test_what_did_not_change_is_not_sent_again(client: TestClient, people) -> None:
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
    ]
    ask = lambda etag: client.get(  # noqa: E731
        f"/session?case={case_id}", headers={**expert, "If-None-Match": etag}
    )
    etag = ask("").headers["etag"]
    for method, path, who, body in changes:
        unchanged = ask(etag)
        assert (unchanged.status_code, unchanged.content) == (304, b"")
        assert client.request(method, path, headers=who, json=body).status_code < 300, path
        changed = ask(etag)
        assert changed.status_code == 200, path
        etag = changed.headers["etag"]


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
    assert _case(client, student)["student_done_count"] == 2
    client.delete(f"/cases/{_case(client, expert)['case_id']}/tasks", headers=expert)
    assert _case(client, student)["student_done_count"] == 2


def test_a_level_is_the_students_and_not_the_cases(client: TestClient, people) -> None:
    ids = {
        role: client.get(f"/users?role={role}", headers=people["expert"]).json()
        for role in ("Student", "Parent")
    }
    second = client.post("/cases", headers=people["expert"], json={
        "student_id": ids["Student"][0]["user_id"], "parent_id": ids["Parent"][1]["user_id"],
    }).json()
    task = _assign(client, people["expert"])[0]
    client.post(f"/tasks/{task['task_id']}/complete", headers=people["student"])
    counts = {c["case_id"]: c["student_done_count"] for c in client.get("/session", headers=people["student"]).json()["cases"]}
    assert counts == {second["case_id"]: 1, _case(client, people["student"])["case_id"]: 1}


def test_a_case_tells_how_it_is_going(client: TestClient, people) -> None:
    today = taiwan.today()
    days = {"late": today - timedelta(days=1), "now": today, "next": today + timedelta(days=1)}
    tasks = {}
    for name, day in days.items():
        [task] = _assign(client, people["expert"], tasks=[{"title": name, "deadline": f"{day} 23:59"}])
        tasks[name] = task["task_id"]
    client.post(f"/tasks/{tasks['now']}/comments", headers=people["parent"], json={"content": "加油"})

    def going(name: str) -> tuple[int, ...]:
        case = _case(client, people[name])
        return tuple(case[f"{part}_count"] for part in ("overdue", "today", "today_done", "unread_comment"))

    assert going("expert") == (1, 1, 0, 1)
    assert going("parent") == (1, 1, 0, 0), "nobody has to read their own comment"
    client.post(f"/tasks/{tasks['late']}/complete", headers=people["student"])
    assert going("expert") == (0, 2, 1, 1), "what was late counts for the day it is done"


def test_what_is_overdue_for_long_is_no_news(client: TestClient, people) -> None:
    day = lambda ago: f"{taiwan.today() - timedelta(days=ago)} 23:59"  # noqa: E731
    count = lambda: _case(client, people["expert"])["overdue_count"]  # noqa: E731
    _assign(client, people["expert"], tasks=[{"title": "舊", "deadline": day(8)}, {"title": "無"}])
    assert count() == 0
    _assign(client, people["expert"], tasks=[{"title": "新", "deadline": day(n)} for n in (1, 7)])
    assert count() == 2
    kept = client.get(f"/session?case={_case(client, people['expert'])['case_id']}", headers=people["expert"])
    assert len(kept.json()["tasks"]) == 4, "it is still in the list"


def test_a_day_begins_at_midnight_in_taiwan(client: TestClient, people) -> None:
    """The database keeps the time in UTC, where the day in Taiwan began at four in the afternoon."""
    first, last = (task["task_id"] for task in _assign(client, people["expert"], count=2))
    midnight = taiwan.midnight_in_utc(taiwan.now())
    assert midnight.endswith(" 16:00:00")
    with closing(get_connection()) as conn:
        finish = "UPDATE tasks SET completed_at = datetime(?, ?) WHERE task_id = ?"
        conn.execute(finish, (midnight, "-1 second", first))
        conn.execute(finish, (midnight, "+0 seconds", last))
        conn.commit()
    case = _case(client, people["expert"])
    assert (case["today_count"], case["today_done_count"]) == (1, 1)


def test_a_look_at_the_page_reads_no_more_than_it_shows(client: TestClient) -> None:
    """The page asks every few seconds, and what is behind it only ever grows."""
    asked: list[str] = []
    with closing(get_connection()) as conn:
        user_id = conn.execute("SELECT user_id FROM users WHERE username = 'expert001'").fetchone()[0]
        conn.set_trace_callback(asked.append)
        cases_json(conn, user_id)
        notifications_json(conn, user_id)
        conn.set_trace_callback(None)
        plans = [
            " / ".join(row["detail"] for row in conn.execute(f"EXPLAIN QUERY PLAN {query}"))
            for query in asked
        ]
    cases, news = plans
    assert "COVERING INDEX idx_tasks_assignment_times" in cases
    assert "idx_notifications_user_newest" in news
    assert "TEMP B-TREE" not in news, "sorts every notification to show the newest"


def test_a_plan_ends_without_what_was_finished(client: TestClient, people) -> None:
    expert, student = people["expert"], people["student"]
    tasks = _assign(client, expert, recurring={**PLAN, "weeks": 1})
    case = f"/cases/{_case(client, expert)['case_id']}"
    path = f"{case}/assignments/{tasks[0]['assignment_id']}"
    client.post(f"/tasks/{tasks[-1]['task_id']}/complete", headers=student)
    left = lambda: client.get("/session", headers=student).json()["tasks"]  # noqa: E731

    assert client.delete(path, headers=people["parent"]).status_code == 403
    assert client.delete(path, headers=student).status_code == 403
    assert len(left()) == 7
    assert client.delete(path, headers=expert).status_code == 204
    assert [task["task_id"] for task in left()] == [tasks[-1]["task_id"]]

    other = _assign(client, expert)[0]["assignment_id"]
    assert client.delete(f"{case}/assignments/{other}", headers=expert).status_code == 204
    assert client.delete(f"{case}/assignments/{other}", headers=expert).status_code == 404
    assert len(left()) == 1


def _shape(conn: sqlite3.Connection) -> dict[str, set[str]]:
    """The tables, views and indexes, each with its columns."""
    names = conn.execute("SELECT name FROM sqlite_master WHERE type != 'trigger'").fetchall()
    return {
        name: {row["name"] for row in conn.execute(f"PRAGMA table_xinfo('{name}')")}
        for (name,) in names
    }


def test_a_database_from_before_is_brought_up_to_date(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "new.db"))
    init_db()
    with closing(get_connection()) as conn:
        new = _shape(conn)

    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "old.db"))
    with closing(sqlite3.connect(tmp_path / "old.db")) as old:
        old.executescript(Path(__file__).with_name("schema_before_versions.sql").read_text("utf-8"))
        old.executescript(
            """
            INSERT INTO users (user_id, username, display_name, role, email, password_hash)
            VALUES (1, 's', '學生', 'Student', 's@example.com', 'x'), (2, 'p', '家長', 'Parent', NULL, NULL),
                (3, 'e', '專家', 'Expert', 'e@example.com', NULL);
            INSERT INTO cases (case_id, student_id, parent_id, expert_id) VALUES (1, 1, 2, 3);
            INSERT INTO task_assignments (assignment_id, case_id, assigned_by) VALUES (1, 1, 3), (2, 1, 3);
            INSERT INTO student_parent_links (student_id, parent_id) VALUES (1, 2);
            INSERT INTO tasks (task_id, assignment_id, title, content, deadline) VALUES
                (1, 1, 'a', NULL, '2026-08-20 18:00:00'), (2, 1, 'b', '內容', '下週三'),
                (3, 2, 'c', NULL, '2026/8/5'), (4, 2, 'd', NULL, '交作業 2026.8.5 9:30'),
                (5, 2, 'e', NULL, '2026-08-20T10:00Z'), (6, 2, 'f', NULL, '2026-02-30'),
                (7, 2, 'g', '內容', NULL), (8, 2, 'h', '內容', ' ');
            INSERT INTO notifications (user_id, type, task_id, case_id, actor_id) VALUES
                (1, 'task_assigned', 1, 1, 3), (1, 'task_assigned', 2, 1, 3),
                (2, 'task_assigned', 1, 1, 3), (2, 'task_assigned', 2, 1, 3),
                (1, 'task_assigned', 3, 1, 3),
                (3, 'task_completed', 1, 1, 1), (3, 'task_completed', 2, 1, 1);

            -- About a task, a case and people that were deleted by hand.
            PRAGMA foreign_keys = OFF;
            INSERT INTO notifications (user_id, type, task_id, case_id, actor_id) VALUES
                (3, 'task_completed', 99, 1, 1), (3, 'task_completed', 1, 99, 1),
                (99, 'task_completed', 1, 1, 1), (3, 'task_completed', 1, 1, 99);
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
            case = conn.execute("SELECT removed_done_count FROM v_case_details").fetchone()
            assert tuple(case) == (0,)
            tasks = conn.execute("SELECT deadline, content FROM tasks ORDER BY task_id")
            assert [tuple(row) for row in tasks] == [
                ("2026-08-20 18:00", None),
                (None, "內容\n截止時間：下週三"),
                ("2026-08-05 18:00", None),
                ("2026-08-05 09:30", "截止時間：交作業 2026.8.5 9:30"),
                ("2026-08-20 18:00", None),
                (None, "截止時間：2026-02-30"),
                (None, "內容"),
                (None, "內容"),
            ]
            assert _shape(conn) == new
            users = conn.execute("SELECT user_id, username, role, password_hash FROM users ORDER BY 1")
            assert [tuple(row) for row in users] == [
                (1, "s", "Student", "x"), (2, "p", "Parent", None), (3, "e", "Expert", None),
            ]
            with pytest.raises(sqlite3.IntegrityError):
                conn.execute("DELETE FROM users WHERE user_id = 3")  # Its case still refers to it.
            assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
            conn.execute(
                """
                INSERT INTO notifications (user_id, type, task_id, case_id, actor_id)
                VALUES (1, 'task_due', 1, 1, 3)
                """
            )  # Allowed now, and not kept: it is rolled back.
            assert conn.execute("PRAGMA user_version").fetchone()[0] == len(STEPS)

    with closing(sqlite3.connect(tmp_path / f"old.before-{len(STEPS)}.db")) as copy:
        assert copy.execute("SELECT deadline FROM tasks WHERE task_id = 2").fetchone() == ("下週三",)
        assert copy.execute("SELECT status FROM cases").fetchone() == ("active",)
    assert not list(tmp_path.glob("new.before-*")), "a new database has nothing to keep"
