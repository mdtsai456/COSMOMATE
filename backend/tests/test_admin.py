from __future__ import annotations


from tests.conftest import TestClient, auth_header, login


def test_admin_lists_all_users(client: TestClient) -> None:
    token = login(client, "admin001")
    resp = client.get("/admin/users", headers=auth_header(token))
    assert resp.status_code == 200, resp.text
    users = resp.json()
    usernames = {u["username"] for u in users}
    assert {
        "admin001",
        "expert001",
        "expert002",
        "parent001",
        "student001",
    } <= usernames
    admin = next(u for u in users if u["username"] == "admin001")
    assert admin["role"] == "Admin"
    assert "is_active" in admin
    assert "created_at" in admin
    assert "password_hash" not in admin


def test_admin_filter_users_by_role(client: TestClient) -> None:
    token = login(client, "admin001")
    resp = client.get(
        "/admin/users",
        params={"role": "Expert"},
        headers=auth_header(token),
    )
    assert resp.status_code == 200, resp.text
    users = resp.json()
    assert users
    assert all(u["role"] == "Expert" for u in users)


def test_admin_lists_all_cases_with_relationships(client: TestClient) -> None:
    token = login(client, "admin001")
    resp = client.get("/admin/cases", headers=auth_header(token))
    assert resp.status_code == 200, resp.text
    cases = resp.json()
    assert len(cases) >= 3
    by_name = {c["case_name"]: c for c in cases}
    assert {"Case-S001", "Case-S002", "Case-S003"} <= set(by_name)

    expert_cases = [c for c in cases if c["case_name"] in ("Case-S001", "Case-S002")]
    assert len(expert_cases) == 2
    assert expert_cases[0]["expert_id"] == expert_cases[1]["expert_id"]

    case = by_name["Case-S001"]
    assert case["expert_id"]
    assert case["expert_name"]
    assert case["student_id"]
    assert case["student_name"]
    assert case["parent_id"]
    assert case["parent_name"]


def test_non_admin_forbidden_on_admin_endpoints(client: TestClient) -> None:
    token = login(client, "expert001")
    for path in ("/admin/users", "/admin/cases"):
        resp = client.get(path, headers=auth_header(token))
        assert resp.status_code == 403, (path, resp.text)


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
    assert client.get("/me", headers=student).status_code == 200, "a new name ends no login"
    client.patch(path, headers=admin, json={"password": "second-secret"})
    assert client.get("/me", headers=student).status_code == 401
    student = auth_header(login(client, "student010", "second-secret"))
    client.patch(path, headers=admin, json={"is_active": False})
    assert client.get("/me", headers=student).status_code == 401

    assert client.patch(path, headers=admin, json={}).status_code == 422
    assert client.patch("/admin/users/99999", headers=admin, json={"is_active": True}).status_code == 404


def test_an_admins_account_is_changed_by_nobody_here(client: TestClient) -> None:
    admin, expert = (auth_header(login(client, name)) for name in ("admin001", "expert001"))
    me = client.get("/me", headers=admin).json()["user_id"]
    assert client.patch(f"/admin/users/{me}", headers=admin, json={"is_active": False}).status_code == 403
    assert client.patch(f"/admin/users/{me}", headers=expert, json={"is_active": False}).status_code == 403
    assert client.post("/admin/users", headers=expert, json={}).status_code == 403


def test_an_admin_sees_who_is_in_a_case_and_not_how_they_are(client: TestClient) -> None:
    opened = client.get("/session", headers=auth_header(login(client, "admin001"))).json()
    assert set(opened) == {"user", "cases", "users"}
    assert len(opened["cases"]) >= 3
    assert "recent_moods" not in opened["cases"][0]


def test_admin_belongs_to_no_case(client: TestClient) -> None:
    token = login(client, "admin001")
    resp = client.get("/cases", headers=auth_header(token))
    assert resp.status_code == 200
    assert resp.json() == []
