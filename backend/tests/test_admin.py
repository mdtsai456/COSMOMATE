from __future__ import annotations


from tests.conftest import TestClient, auth_header, login, opened, primary_case_id


def test_an_admin_sees_every_account_and_who_is_in_each_case(client: TestClient) -> None:
    shown = opened(client, login(client, "admin001"))
    users = {user["username"]: user for user in shown["users"]}
    assert {"admin001", "expert001", "expert002", "parent001", "student001"} <= set(users)
    assert set(users["admin001"]) == {
        "user_id", "username", "display_name", "role", "is_active", "created_at"
    }
    cases = {case["case_name"]: case for case in shown["cases"]}
    assert {"Case-S001", "Case-S002", "Case-S003"} <= set(cases)
    case = cases["Case-S001"]
    for role in ("expert", "parent", "student"):
        assert case[f"{role}_id"] == users[f"{role}001"]["user_id"]
        assert case[f"{role}_name"] == users[f"{role}001"]["display_name"]


def test_an_admin_manages_the_accounts_of_others(client: TestClient) -> None:
    admin = auth_header(login(client, "admin001"))
    new = {"username": "student010", "display_name": "學生 J", "role": "Student", "password": "first-secret"}
    made = client.post("/admin/users", headers=admin, json=new)
    assert made.status_code == 201, made.text
    assert "password" not in made.text
    path = f"/admin/users/{made.json()['user_id']}"
    student = auth_header(login(client, "student010", "first-secret"))

    assert client.post("/admin/users", headers=admin, json=new).status_code == 409
    for wrong in ({"role": "Admin"}, {"username": "有 空格"}, {"password": "short"}):
        assert client.post("/admin/users", headers=admin, json={**new, **wrong}).status_code == 422

    renamed = client.patch(path, headers=admin, json={"display_name": "小傑"})
    assert renamed.json()["display_name"] == "小傑"
    assert client.get("/session", headers=student).status_code == 200, "a new name ends no login"
    client.patch(path, headers=admin, json={"password": "second-secret"})
    assert client.get("/session", headers=student).status_code == 401
    student = auth_header(login(client, "student010", "second-secret"))
    client.patch(path, headers=admin, json={"is_active": False})
    assert client.get("/session", headers=student).status_code == 401

    assert client.patch(path, headers=admin, json={}).status_code == 422
    assert client.patch("/admin/users/99999", headers=admin, json={"is_active": True}).status_code == 404


def test_an_admins_account_is_changed_by_nobody_here(client: TestClient) -> None:
    admin, expert = (auth_header(login(client, name)) for name in ("admin001", "expert001"))
    me = client.get("/session", headers=admin).json()["user"]["user_id"]
    assert client.patch(f"/admin/users/{me}", headers=admin, json={"is_active": False}).status_code == 403
    assert client.patch(f"/admin/users/{me}", headers=expert, json={"is_active": False}).status_code == 403
    assert client.post("/admin/users", headers=expert, json={}).status_code == 403


def test_an_admin_sees_who_is_in_a_case_and_not_how_they_are(client: TestClient) -> None:
    opened = client.get("/session", headers=auth_header(login(client, "admin001"))).json()
    assert set(opened) == {"user", "cases", "users"}
    assert len(opened["cases"]) >= 3
    assert "recent_moods" not in opened["cases"][0]


def test_a_case_is_handed_to_another_expert(client: TestClient) -> None:
    """With all that is in it: the expert who takes over goes on where the one before left."""
    admin = auth_header(login(client, "admin001"))
    before, after, parent = (login(client, name) for name in ("expert001", "expert002", "parent001"))
    case_id = primary_case_id(client, before)
    ids = {u["username"]: u["user_id"] for u in opened(client, login(client, "admin001"))["users"]}

    def assign(token: str, title: str) -> str:
        path = f"/cases/{case_id}/assignments"
        made = client.post(path, headers=auth_header(token), json={"tasks": [{"title": title}]})
        assert made.status_code == 200, made.text
        return f"/tasks/{made.json()['tasks'][0]['task_id']}"

    experts, parents = assign(before, "專家的"), assign(parent, "家長的")
    client.post(f"{experts}/comments", headers=auth_header(parent), json={"content": "之前說的"})
    hand = lambda who, to, headers=admin: client.patch(  # noqa: E731
        f"/admin/cases/{who}", headers=headers, json={"expert_id": to}
    ).status_code

    assert hand(case_id, ids["expert002"], auth_header(before)) == 403
    assert hand(case_id, ids["parent001"]) == 400
    assert hand(99999, ids["expert002"]) == 404
    assert client.get("/notifications", headers=auth_header(before)).json()
    assert hand(case_id, ids["expert001"]) == 204, "who has it keeps it, and what they were told"
    assert client.get("/notifications", headers=auth_header(before)).json()

    client.patch(f"/admin/users/{ids['expert002']}", headers=admin, json={"is_active": False})
    assert hand(case_id, ids["expert002"]) == 400, "nobody who cannot sign in"
    client.patch(f"/admin/users/{ids['expert002']}", headers=admin, json={"is_active": True})
    assert hand(case_id, ids["expert002"]) == 204

    shown = opened(client, after, case_id)
    assert {task["title"] for task in shown["tasks"]} == {"專家的", "家長的"}
    assert [comment["content"] for comment in shown["comments"]] == ["之前說的"]
    [case] = [case for case in shown["cases"] if case["case_id"] == case_id]
    assert case["unread_comment_count"] == 0, "what was said before is no news"
    assert case_id not in [case["case_id"] for case in opened(client, before)["cases"]]
    assert client.get("/notifications", headers=auth_header(before)).json() == []

    edit = lambda path, token: client.patch(  # noqa: E731
        path, headers=auth_header(token), json={"title": "改過"}
    ).status_code
    assert (edit(experts, after), edit(experts, parent), edit(experts, before)) == (200, 403, 404)
    assert (edit(parents, after), edit(parents, parent)) == (403, 200)
    [left] = [task for task in shown["tasks"] if task["title"] == "專家的"]
    rest = f"/cases/{case_id}/assignments/{left['assignment_id']}"
    assert client.delete(rest, headers=auth_header(parent)).status_code == 403
    assert client.delete(rest, headers=auth_header(after)).status_code == 204
