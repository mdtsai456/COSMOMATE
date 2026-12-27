from __future__ import annotations

from contextlib import closing
from datetime import datetime, timedelta

import pytest

from app.db import get_connection
from app import taiwan
from app.notifications import forget_due_news, recall_due_news, remind_of_due_tasks
from tests.conftest import TestClient, auth_header, login, primary_case_id


def _unread(client: TestClient, token: str) -> int:
    opened = client.get("/session", headers=auth_header(token)).json()
    return sum(not told["is_read"] for told in opened["notifications"])


def test_assign_notifies_student_and_other_adult(client: TestClient) -> None:
    expert = login(client, "expert001")
    student = login(client, "student001")
    parent = login(client, "parent001")
    case_id = primary_case_id(client, expert)

    resp = client.post(
        f"/cases/{case_id}/assignments",
        headers=auth_header(expert),
        json={"tasks": [{"title": "通知測試任務"}]},
    )
    assert resp.status_code == 200, resp.text
    task_id = resp.json()["tasks"][0]["task_id"]

    student_notifs = client.get(
        "/notifications",
        params={"unread_only": True},
        headers=auth_header(student),
    )
    assert student_notifs.status_code == 200
    s_items = student_notifs.json()
    assert any(
        n["task_id"] == task_id and n["type"] == "task_assigned" for n in s_items
    )

    parent_notifs = client.get(
        "/notifications",
        params={"unread_only": True},
        headers=auth_header(parent),
    )
    assert parent_notifs.status_code == 200
    assert any(
        n["task_id"] == task_id and n["type"] == "task_assigned"
        for n in parent_notifs.json()
    )

    expert_count = _unread(client, expert)
    # Expert should not get notified for own assignment
    before_complete = expert_count

    complete = client.post(
        f"/tasks/{task_id}/complete",
        headers=auth_header(student),
    )
    assert complete.status_code == 200

    parent_after = client.get(
        "/notifications",
        params={"unread_only": True},
        headers=auth_header(parent),
    )
    assert any(
        n["task_id"] == task_id and n["type"] == "task_completed"
        for n in parent_after.json()
    )

    expert_after = _unread(client, expert)
    assert expert_after == before_complete + 1


def test_mark_notifications_read(client: TestClient) -> None:
    expert = login(client, "expert001")
    student = login(client, "student001")
    case_id = primary_case_id(client, expert)

    client.post(
        f"/cases/{case_id}/assignments",
        headers=auth_header(expert),
        json={"tasks": [{"title": "已讀測試"}]},
    )

    count_before = _unread(client, student)
    assert count_before >= 1

    mark = client.post(
        "/notifications/read",
        headers=auth_header(student),
        json={},
    )
    assert mark.status_code == 200
    assert mark.json()["updated"] >= 1

    count_after = _unread(client, student)
    assert count_after == 0


def test_reading_no_ids_marks_nothing_read(client: TestClient) -> None:
    expert = login(client, "expert001")
    student = login(client, "student001")
    assigned = client.post(
        f"/cases/{primary_case_id(client, expert)}/assignments",
        headers=auth_header(expert),
        json={"tasks": [{"title": "未讀任務"}]},
    )
    assert assigned.status_code == 200, assigned.text

    resp = client.post("/notifications/read", headers=auth_header(student), json={"ids": []})
    assert resp.json() == {"updated": 0}
    unread = _unread(client, student)
    assert unread == 1


def test_a_student_is_reminded_once_of_what_is_due_together(client: TestClient) -> None:
    expert, student = login(client, "expert001"), login(client, "student001")
    case_id = primary_case_id(client, expert)
    due = [{"title": f"任務 {n}", "deadline": "2030-01-01 18:00"} for n in range(3)]
    tasks = client.post(
        f"/cases/{case_id}/assignments", headers=auth_header(expert), json={"tasks": due}
    ).json()["tasks"]

    def remind(clock: str) -> list[tuple[int, int]]:
        with closing(get_connection()) as conn:
            remind_of_due_tasks(conn, datetime.fromisoformat(f"2030-01-01T{clock}+08:00"))
            conn.commit()
        told = client.get("/notifications", headers=auth_header(student)).json()
        return [(n["task_count"], n["is_read"]) for n in told if n["type"] == "task_due"]

    assert remind("17:29") == []
    assert remind("17:30") == [(3, 0)]
    for left, task in ((2, tasks[0]), (1, tasks[1])):
        client.post(f"/tasks/{task['task_id']}/complete", headers=auth_header(student))
        assert remind("17:40") == [(left, 0)], "still the same one"
    client.post(f"/tasks/{tasks[2]['task_id']}/complete", headers=auth_header(student))
    assert remind("17:50") == [(0, 1)], "nothing is left to be reminded of"


def test_a_task_that_is_moved_is_reminded_of_again(client: TestClient) -> None:
    expert, student = login(client, "expert001"), login(client, "student001")
    case_id = primary_case_id(client, expert)
    due = [{"title": f"任務 {n}", "deadline": "2030-01-01 18:00"} for n in range(2)]
    first, second = client.post(
        f"/cases/{case_id}/assignments", headers=auth_header(expert), json={"tasks": due}
    ).json()["tasks"]

    def remind(clock: str) -> list[str]:
        with closing(get_connection()) as conn:
            remind_of_due_tasks(conn, datetime.fromisoformat(f"2030-01-01T{clock}+08:00"))
            conn.commit()
        told = client.get("/notifications", headers=auth_header(student)).json()
        return sorted(n["deadline"][11:] for n in told if n["type"] == "task_due")

    def move(task: dict, clock: str) -> None:
        body = {"deadline": f"2030-01-01 {clock}"}
        client.patch(f"/tasks/{task['task_id']}", headers=auth_header(expert), json=body)

    assert remind("17:40") == ["18:00"]
    for task in (first, second):
        move(task, "18:00")
    assert remind("17:41") == ["18:00"], "nothing was moved"
    for task in sorted((first, second), key=lambda task: task["task_id"])[:1]:
        move(task, "20:00")
    assert remind("17:42") == ["18:00"], "the other one is not told again"
    assert remind("19:40") == ["18:00", "20:00"]


@pytest.mark.parametrize("whole", [False, True])
def test_deleting_a_task_does_not_remind_of_the_others_again(client: TestClient, whole: bool) -> None:
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    case_id = primary_case_id(client, login(client, "expert001"))
    due = {"tasks": [{"title": "任務", "deadline": "2030-01-01 18:00"}]}
    first, _ = (
        client.post(f"/cases/{case_id}/assignments", headers=expert, json=due).json() for _ in range(2)
    )

    def reminders() -> list[int]:
        with closing(get_connection()) as conn:
            remind_of_due_tasks(conn, datetime.fromisoformat("2030-01-01T17:40+08:00"))
            conn.commit()
        told = client.get("/notifications", headers=student).json()
        return [n["notification_id"] for n in told if n["type"] == "task_due"]

    before = reminders()
    assert len(before) == 1
    path = (
        f"/cases/{case_id}/assignments/{first['assignment_id']}"
        if whole else f"/tasks/{first['tasks'][0]['task_id']}"
    )
    assert client.delete(path, headers=expert).status_code == 204
    assert reminders() == before


def test_a_task_moved_to_a_time_that_was_told_is_told_too(client: TestClient) -> None:
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    case_id = primary_case_id(client, login(client, "expert001"))
    due = [{"title": "任務", "deadline": f"2030-01-01 {hour}:00"} for hour in (18, 20)]
    made = client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": due}).json()
    early, late = sorted(made["tasks"], key=lambda task: task["deadline"])

    def reminders() -> list[tuple[int, int]]:
        with closing(get_connection()) as conn:
            remind_of_due_tasks(conn, datetime.fromisoformat("2030-01-01T17:45+08:00"))
            conn.commit()
        told = client.get("/notifications", headers=student).json()
        return [(n["task_id"], n["is_read"]) for n in told if n["type"] == "task_due"]

    assert reminders() == [(early["task_id"], 0)]
    client.post(f"/tasks/{early['task_id']}/complete", headers=student)
    client.patch(f"/tasks/{late['task_id']}", headers=expert, json={"deadline": "2030-01-01 18:00"})
    assert reminders() == [(late["task_id"], 0)]


def test_a_reminder_names_what_is_still_to_do(client: TestClient) -> None:
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    case_id = primary_case_id(client, login(client, "expert001"))
    due = [{"title": "任務", "deadline": "2030-01-01 18:00"} for _ in range(3)]
    made = client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": due}).json()
    first, second, third = sorted(task["task_id"] for task in made["tasks"])
    with closing(get_connection()) as conn:
        remind_of_due_tasks(conn, datetime.fromisoformat("2030-01-01T17:45+08:00"))
        conn.commit()

    def reminders() -> list[tuple[int, int, int]]:
        told = client.get("/notifications", headers=student).json()
        return [(n["task_id"], n["task_count"], n["is_read"]) for n in told if n["type"] == "task_due"]

    assert reminders() == [(first, 3, 0)]
    client.post(f"/tasks/{first}/complete", headers=student)
    assert reminders() == [(second, 2, 0)]
    client.post(f"/tasks/{second}/complete", headers=student)
    assert reminders() == [(third, 1, 0)]
    client.delete(f"/tasks/{third}", headers=expert)
    assert reminders() == [], "nothing is left to be reminded of"


def test_a_task_taken_back_is_reminded_of_until_it_is_due(client: TestClient) -> None:
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    case_id = primary_case_id(client, login(client, "expert001"))

    def reminder_after_undo(deadline: datetime) -> int:
        task = {"title": "任務", "deadline": deadline.isoformat()}
        made = client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": [task]}).json()
        path = f"/tasks/{made['tasks'][0]['task_id']}/complete"
        with closing(get_connection()) as conn:
            remind_of_due_tasks(conn, deadline - timedelta(minutes=20))
            conn.commit()
        client.post(path, headers=student)
        client.delete(path, headers=student)
        [told] = [
            n for n in client.get("/notifications", headers=student).json()
            if n["type"] == "task_due" and n["task_id"] == made["tasks"][0]["task_id"]
        ]
        return told["is_read"]

    assert reminder_after_undo(taiwan.now() + timedelta(minutes=20)) == 0
    assert reminder_after_undo(taiwan.now() - timedelta(minutes=20)) == 1


def test_a_reminder_names_the_task_that_was_taken_back(client: TestClient) -> None:
    expert, student = (auth_header(login(client, f"{name}001")) for name in ("expert", "student"))
    case_id = primary_case_id(client, login(client, "expert001"))
    deadline = taiwan.now() + timedelta(minutes=20)
    tasks = [{"title": title, "deadline": deadline.isoformat()} for title in ("一", "二")]
    made = client.post(f"/cases/{case_id}/assignments", headers=expert, json={"tasks": tasks}).json()
    ids = [task["task_id"] for task in made["tasks"]]
    with closing(get_connection()) as conn:
        remind_of_due_tasks(conn, taiwan.now())
        conn.commit()

    def told() -> list[tuple[int, int]]:
        news = client.get("/notifications", headers=student).json()
        return [(n["task_id"], n["is_read"]) for n in news if n["type"] == "task_due" and n["task_id"] in ids]

    for first, last in (ids, ids[::-1]):
        client.post(f"/tasks/{first}/complete", headers=student)
        client.post(f"/tasks/{last}/complete", headers=student)
        assert told() == [(last, 1)]
        client.delete(f"/tasks/{first}/complete", headers=student)
        assert told() == [(first, 0)]
        client.delete(f"/tasks/{last}/complete", headers=student)
        assert told() == [(first, 0)], "it names one that is still to do"


def test_looking_for_due_tasks_reads_no_whole_table(client: TestClient) -> None:
    """It is done every minute and after every change, while everybody waits."""
    with closing(get_connection()) as conn:
        asked: list[str] = []
        conn.set_trace_callback(asked.append)
        remind_of_due_tasks(conn, taiwan.now())
        forget_due_news(conn, 1)
        recall_due_news(conn, {"task_id": 1, "case_id": 1, "deadline": "2026-12-26 18:00"}, taiwan.now())
        conn.set_trace_callback(None)
        for query in asked:
            if query.lstrip()[:6] in ("INSERT", "UPDATE"):
                steps = [row["detail"] for row in conn.execute(f"EXPLAIN QUERY PLAN {query}")]
                assert not [step for step in steps if step.startswith("SCAN")], steps
