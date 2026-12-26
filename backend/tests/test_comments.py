from __future__ import annotations


from tests.conftest import TestClient, auth_header, login, opened, primary_case_id


def _create_task(client: TestClient, token: str, case_id: int, title: str = "留言任務") -> int:
    resp = client.post(
        f"/cases/{case_id}/assignments",
        headers=auth_header(token),
        json={"tasks": [{"title": title}]},
    )
    assert resp.status_code == 200, resp.text
    return int(resp.json()["tasks"][0]["task_id"])


def _complete(client: TestClient, student_token: str, task_id: int) -> None:
    resp = client.post(
        f"/tasks/{task_id}/complete",
        headers=auth_header(student_token),
    )
    assert resp.status_code == 200, resp.text


def test_expert_parent_comment_and_reply_student_read_only(client: TestClient) -> None:
    expert = login(client, "expert001")
    parent = login(client, "parent001")
    student = login(client, "student001")
    case_id = primary_case_id(client, expert)
    task_id = _create_task(client, expert, case_id)
    _complete(client, student, task_id)

    created = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(expert),
        json={"content": "完成得很好"},
    )
    assert created.status_code == 201, created.text
    comment_id = created.json()["comment_id"]
    assert created.json()["author_role"] == "Expert"
    assert created.json()["parent_comment_id"] is None

    reply = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(parent),
        json={"content": "謝謝老師", "parent_comment_id": comment_id},
    )
    assert reply.status_code == 201, reply.text
    assert reply.json()["author_role"] == "Parent"
    assert reply.json()["parent_comment_id"] == comment_id

    nested = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(expert),
        json={"content": "不可再回覆回覆", "parent_comment_id": reply.json()["comment_id"]},
    )
    assert nested.status_code == 400

    student_post = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(student),
        json={"content": "學生想留言"},
    )
    assert student_post.status_code == 403

    thread = opened(client, student, case_id)["comments"]
    assert [(line["content"], line["parent_comment_id"]) for line in thread] == [
        ("完成得很好", None), ("謝謝老師", comment_id),
    ]


def test_can_comment_on_open_task(client: TestClient) -> None:
    expert = login(client, "expert001")
    case_id = primary_case_id(client, expert)
    task_id = _create_task(client, expert, case_id, "未完成也可留言")
    resp = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(expert),
        json={"content": "先提醒一下"},
    )
    assert resp.status_code == 201, resp.text
    listed = opened(client, expert, case_id)["tasks"]
    task = next(t for t in listed if t["task_id"] == task_id)
    assert task["comment_count"] == 1
    assert task["unread_comment_count"] == 0


def test_unread_clears_after_viewing_comments(client: TestClient) -> None:
    expert = login(client, "expert001")
    parent = login(client, "parent001")
    case_id = primary_case_id(client, expert)
    task_id = _create_task(client, expert, case_id, "未讀留言")

    created = client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(expert),
        json={"content": "請家長看一下"},
    )
    assert created.status_code == 201, created.text

    before = opened(client, parent, case_id)["tasks"]
    task = next(t for t in before if t["task_id"] == task_id)
    assert task["comment_count"] == 1
    assert task["unread_comment_count"] == 1

    viewed = client.post(f"/tasks/{task_id}/comments/read", headers=auth_header(parent))
    assert viewed.status_code == 204

    after = opened(client, parent, case_id)["tasks"]
    task = next(t for t in after if t["task_id"] == task_id)
    assert task["comment_count"] == 1
    assert task["unread_comment_count"] == 0


def test_a_page_from_before_still_marks_comments_read(client: TestClient) -> None:
    """One that was open when the server was renewed goes on until it is loaded again."""
    expert, parent = login(client, "expert001"), login(client, "parent001")
    case_id = primary_case_id(client, expert)
    path = f"/tasks/{_create_task(client, expert, case_id)}/comments"
    client.post(path, headers=auth_header(expert), json={"content": "請看"})
    assert client.get(path, headers=auth_header(login(client, "expert002"))).status_code == 404
    assert client.get(path, headers=auth_header(parent)).status_code == 204
    shown = opened(client, parent, case_id)
    assert [task["unread_comment_count"] for task in shown["tasks"]] == [0]
    assert all(n["is_read"] for n in shown["notifications"] if n["type"] == "task_commented")


def test_an_outsider_neither_reads_nor_writes_comments(client: TestClient) -> None:
    expert = login(client, "expert001")
    other = login(client, "expert002")
    student = login(client, "student001")
    case_id = primary_case_id(client, expert)
    task_id = _create_task(client, expert, case_id)
    _complete(client, student, task_id)
    client.post(
        f"/tasks/{task_id}/comments",
        headers=auth_header(expert),
        json={"content": "內部留言"},
    )
    assert opened(client, other)["comments"] == []
    for path, body in (("comments/read", None), ("comments", {"content": "路過"})):
        hidden = client.post(f"/tasks/{task_id}/{path}", headers=auth_header(other), json=body)
        assert hidden.status_code == 404


def test_comment_is_trimmed_and_a_blank_one_refused(client: TestClient) -> None:
    expert = login(client, "expert001")
    task_id = _create_task(client, expert, primary_case_id(client, expert))

    def comment(content: str):
        return client.post(
            f"/tasks/{task_id}/comments", headers=auth_header(expert), json={"content": content}
        )

    assert comment(" \n ").status_code == 422
    assert comment("  做得好  ").json()["content"] == "做得好"


def test_a_comment_is_told_once_until_it_is_read(client: TestClient) -> None:
    people = {n: auth_header(login(client, f"{n}001")) for n in ("expert", "parent", "student")}
    expert = login(client, "expert001")
    task_id = _create_task(client, expert, primary_case_id(client, expert))
    path = f"/tasks/{task_id}/comments"

    def told(name: str) -> list[tuple[str, int]]:
        listed = client.get("/notifications", headers=people[name]).json()
        return [(n["actor_role"], n["is_read"]) for n in listed if n["type"] == "task_commented"]

    for content in ("第一則", "第二則"):
        client.post(path, headers=people["parent"], json={"content": content})
    assert told("expert") == told("student") == [("Parent", 0)]
    assert told("parent") == [], "nobody is told of their own comment"

    client.post(f"{path}/read", headers=people["expert"])
    assert told("expert") == [("Parent", 1)]
    assert told("student") == [("Parent", 0)], "reading is each person's own"

    client.post(path, headers=people["parent"], json={"content": "第三則"})
    assert told("expert") == [("Parent", 0)], "a new one is news again"
    client.post(path, headers=people["expert"], json={"content": "回覆"})
    assert told("expert") == [("Parent", 1)], "answering is reading"
    assert told("parent") == told("student") == [("Expert", 0)]
