from contextlib import closing
from datetime import datetime, timedelta, timezone

from app.db import get_connection


def test_watch_student_reminders(client, monkeypatch):
    with closing(get_connection()) as db:
        def user(name, role):
            return db.execute(
                "INSERT INTO users(username, display_name, role) VALUES (?, ?, ?)",
                (name, name, role),
            ).lastrowid

        expert = user("watch-expert", "Expert")
        other_expert = user("other-watch-expert", "Expert")
        student3 = db.execute("SELECT user_id FROM users WHERE username='student003'").fetchone()[0]
        student8 = user("student008", "Student")

        def assign(student, owner, title, deadline, parent):
            case = db.execute(
                "INSERT INTO cases(student_id, parent_id, expert_id) VALUES (?, ?, ?)",
                (student, parent, owner),
            ).lastrowid
            assignment = db.execute(
                "INSERT INTO task_assignments(case_id, assigned_by) VALUES (?, ?)", (case, owner)
            ).lastrowid
            return db.execute(
                "INSERT INTO tasks(assignment_id, title, deadline) VALUES (?, ?, ?)",
                (assignment, title, deadline),
            ).lastrowid

        parent = user("watch-parent", "Parent")
        future = (datetime.now(timezone.utc) + timedelta(days=3)).replace(microsecond=0)
        local_due = future.astimezone(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M:%S")
        expected = (future - timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
        task3 = assign(student3, expert, "專注力訓練", local_due, parent)
        task8 = assign(student8, expert, "寫數學", future.isoformat(), parent)
        second_task3 = assign(student3, other_expert, "其他專家的任務", local_due, user("other-parent", "Parent"))
        db.commit()

    url = "/watch/students/{}/reminders"
    key = "fixture-watch-key"
    headers = {"X-Watch-Key": key}
    monkeypatch.delenv("WATCH_DEVICE_KEY", raising=False)
    assert client.get(url.format("003"), headers=headers).status_code == 503
    monkeypatch.setenv("WATCH_DEVICE_KEY", key)
    assert client.get(url.format("003")).status_code == 401
    assert client.get(url.format("008"), headers={"X-Watch-Key": "wrong"}).status_code == 401
    expected_tasks = {
        "003": [(task3, "專注力訓練"), (second_task3, "其他專家的任務")],
        "008": [(task8, "寫數學")],
    }
    for code, tasks in expected_tasks.items():
        response = client.get(url.format(code), headers=headers)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == [
            {"student_id": code, "task_id": task_id, "task_name": title, "notify_at": expected}
            for task_id, title in tasks
        ]

    assert client.get(url.format("099"), headers=headers).status_code == 404
    with closing(get_connection()) as db:
        db.execute("UPDATE tasks SET completed_at=CURRENT_TIMESTAMP WHERE task_id IN (?, ?)", (task3, second_task3))
        db.execute("UPDATE tasks SET deadline='2000-01-01 12:00:00' WHERE task_id=?", (task8,))
        db.commit()
    for code in ["003", "008"]:
        response = client.get(url.format(code), headers=headers)
        assert response.status_code == 200
        assert response.json() == []
