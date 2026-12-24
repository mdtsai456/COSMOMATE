import logging
from contextlib import closing
from datetime import datetime, timedelta, timezone

import pytest

from app.db import get_connection

URL = "/watch/students/{}/reminders"
KEY = "fixture-watch-key"
HEADERS = {"X-Watch-Key": KEY}
TAIWAN = timezone(timedelta(hours=8))
STAMP = "%Y-%m-%dT%H:%M:%SZ"


@pytest.fixture()
def watch(client, monkeypatch):
    monkeypatch.setenv("WATCH_DEVICE_KEY", KEY)
    return client


def add_user(db, name, role, is_active=1):
    return db.execute(
        "INSERT INTO users(username, display_name, role, is_active) VALUES (?, ?, ?, ?)",
        (name, name, role, is_active),
    ).lastrowid


def add_case(db, student, status="active"):
    """Each case gets its own parent and expert, so it never collides with seed data."""
    suffix = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    parent = add_user(db, f"watch-parent-{suffix}", "Parent")
    expert = add_user(db, f"watch-expert-{suffix}", "Expert")
    case = db.execute(
        "INSERT INTO cases(student_id, parent_id, expert_id, status) VALUES (?, ?, ?, ?)",
        (student, parent, expert, status),
    ).lastrowid
    return db.execute(
        "INSERT INTO task_assignments(case_id, assigned_by) VALUES (?, ?)", (case, expert)
    ).lastrowid


def add_task(db, assignment, title, deadline):
    return db.execute(
        "INSERT INTO tasks(assignment_id, title, deadline) VALUES (?, ?, ?)",
        (assignment, title, deadline),
    ).lastrowid


def test_watch_student_reminders(client, monkeypatch):
    future = (datetime.now(timezone.utc) + timedelta(days=3)).replace(microsecond=0)
    local_due = future.astimezone(TAIWAN).strftime("%Y-%m-%d %H:%M:%S")
    expected = (future - timedelta(minutes=5)).strftime(STAMP)
    with closing(get_connection()) as db:
        student_a = add_user(db, "student901", "Student")
        student_b = add_user(db, "student902", "Student")
        task_a = add_task(db, add_case(db, student_a), "專注力訓練", local_due)
        task_b = add_task(db, add_case(db, student_b), "寫數學", future.isoformat())
        second_task_a = add_task(db, add_case(db, student_a), "其他專家的任務", local_due)
        db.commit()

    monkeypatch.delenv("WATCH_DEVICE_KEY", raising=False)
    assert client.get(URL.format("901"), headers=HEADERS).status_code == 503
    monkeypatch.setenv("WATCH_DEVICE_KEY", KEY)
    assert client.get(URL.format("901")).status_code == 401
    assert client.get(URL.format("902"), headers={"X-Watch-Key": "wrong"}).status_code == 401
    expected_tasks = {
        "901": [(task_a, "專注力訓練"), (second_task_a, "其他專家的任務")],
        "902": [(task_b, "寫數學")],
    }
    for code, tasks in expected_tasks.items():
        response = client.get(URL.format(code), headers=HEADERS)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == [
            {"student_id": code, "task_id": task_id, "task_name": title, "notify_at": expected}
            for task_id, title in tasks
        ]

    with closing(get_connection()) as db:
        db.execute(
            "UPDATE tasks SET completed_at=CURRENT_TIMESTAMP WHERE task_id IN (?, ?)",
            (task_a, second_task_a),
        )
        db.execute("UPDATE tasks SET deadline='2000-01-01 12:00:00' WHERE task_id=?", (task_b,))
        db.commit()
    for code in ["901", "902"]:
        response = client.get(URL.format(code), headers=HEADERS)
        assert response.status_code == 200
        assert response.json() == []


def test_watch_accepts_the_deadline_formats_the_app_accepts(watch):
    day = (datetime.now(TAIWAN) + timedelta(days=10)).date()

    def utc(hour, minute, zone=TAIWAN):
        due = datetime(day.year, day.month, day.day, hour, minute, tzinfo=zone)
        return (due.astimezone(timezone.utc) - timedelta(minutes=5)).strftime(STAMP)

    deadlines = {
        f"{day.year}/{day.month}/{day.day} 9:30": utc(9, 30),
        f"{day.year}.{day.month}.{day.day} 14:00:00": utc(14, 0),
        day.isoformat(): utc(18, 0),
        f"{day.isoformat()}T07:15Z": utc(7, 15, timezone.utc),
        f"交作業 {day.isoformat()} 08:00": utc(8, 0),
        "下週五": None,
        f"{day.isoformat()} 25:00": None,
    }
    with closing(get_connection()) as db:
        assignment = add_case(db, add_user(db, "student903", "Student"))
        ids = {add_task(db, assignment, text, text): when for text, when in deadlines.items()}
        db.commit()

    response = watch.get(URL.format("903"), headers=HEADERS)
    assert response.status_code == 200
    assert {item["task_id"]: item["notify_at"] for item in response.json()} == {
        task_id: when for task_id, when in ids.items() if when is not None
    }


def test_watch_still_reminds_inside_the_last_five_minutes(watch):
    due = (datetime.now(timezone.utc) + timedelta(minutes=3)).replace(microsecond=0)
    with closing(get_connection()) as db:
        assignment = add_case(db, add_user(db, "student904", "Student"))
        task = add_task(db, assignment, "馬上要交", due.isoformat())
        db.commit()

    before = datetime.now(timezone.utc).replace(microsecond=0)
    response = watch.get(URL.format("904"), headers=HEADERS)
    assert response.status_code == 200
    [reminder] = response.json()
    assert reminder["task_id"] == task
    notify_at = datetime.strptime(reminder["notify_at"], STAMP).replace(tzinfo=timezone.utc)
    assert before <= notify_at <= due


def test_watch_tells_a_student_without_reminders_from_an_unknown_student(watch):
    future = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    with closing(get_connection()) as db:
        add_user(db, "student905", "Student")
        closed = add_case(db, add_user(db, "student906", "Student"), status="closed")
        add_task(db, closed, "已結案的任務", future)
        inactive = add_case(db, add_user(db, "student907", "Student", is_active=0))
        add_task(db, inactive, "停用學生的任務", future)
        add_user(db, "student908", "Parent")
        db.commit()

    for code in ["905", "906"]:
        response = watch.get(URL.format(code), headers=HEADERS)
        assert response.status_code == 200
        assert response.json() == []
        assert response.headers["cache-control"] == "no-store"
    for code in ["907", "908", "999", "12", "0001", "abc"]:
        response = watch.get(URL.format(code), headers=HEADERS)
        assert response.status_code == 404
        assert response.headers["cache-control"] == "no-store"


def test_watch_logs_rejected_credentials(watch, caplog):
    with caplog.at_level(logging.WARNING, logger="uvicorn.error"):
        response = watch.get(URL.format("001"), headers={"X-Watch-Key": "wrong"})
    assert response.status_code == 401
    assert response.headers["cache-control"] == "no-store"
    assert "Watch credential rejected" in caplog.text
    assert "wrong" not in caplog.text
