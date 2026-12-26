from __future__ import annotations

from datetime import date, timedelta


from tests.conftest import TestClient, auth_header, login, opened, primary_case_id

MOODS = ("happy", "calm", "okay", "sad", "angry")


def test_student_can_upsert_mood_and_others_can_read(client: TestClient) -> None:
    student = login(client, "student001")
    parent = login(client, "parent001")
    expert = login(client, "expert001")
    case_id = primary_case_id(client, student)
    today = date.today().isoformat()

    created = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "happy", "note": "今天練習很順利", "entry_date": today},
    )
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["mood"] == "happy"
    assert body["note"] == "今天練習很順利"
    assert body["entry_date"] == today

    updated = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "calm", "note": "晚上比較平靜", "entry_date": today},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["mood"] == "calm"
    assert updated.json()["journal_id"] == body["journal_id"]

    listed = opened(client, parent, case_id)["moods"]
    assert len(listed) == 1
    assert listed[0]["mood"] == "calm"

    expert_list = opened(client, expert, case_id)["moods"]
    assert expert_list[0]["note"] == "晚上比較平靜"


def test_parent_cannot_write_mood(client: TestClient) -> None:
    parent = login(client, "parent001")
    case_id = primary_case_id(client, parent)
    today = date.today().isoformat()
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(parent),
        json={"mood": "sad", "note": "nope", "entry_date": today},
    )
    assert resp.status_code == 403


def test_expert_cannot_write_mood(client: TestClient) -> None:
    expert = login(client, "expert001")
    case_id = primary_case_id(client, expert)
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(expert),
        json={"mood": "okay", "note": "nope", "entry_date": date.today().isoformat()},
    )
    assert resp.status_code == 403


def test_all_five_moods_accepted(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    start = date.today() - timedelta(days=4)
    for offset, mood in enumerate(MOODS):
        day = (start + timedelta(days=offset)).isoformat()
        resp = client.put(
            f"/cases/{case_id}/moods",
            headers=auth_header(student),
            json={"mood": mood, "note": f"mood-{mood}", "entry_date": day},
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["mood"] == mood

    rows = opened(client, student, case_id)["moods"]
    assert len(rows) == 5
    assert [r["mood"] for r in rows] == list(reversed(MOODS))


def test_mood_note_optional_and_stripped(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    today = date.today().isoformat()
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "okay", "note": "   ", "entry_date": today},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["note"] is None


def test_mood_note_too_long_rejected(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={
            "mood": "happy",
            "note": "x" * 81,
            "entry_date": date.today().isoformat(),
        },
    )
    assert resp.status_code == 422


def test_invalid_mood_rejected(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "excited", "note": "no", "entry_date": date.today().isoformat()},
    )
    assert resp.status_code == 422


def test_future_mood_date_rejected(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    future = (date.today() + timedelta(days=2)).isoformat()
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "happy", "note": "future", "entry_date": future},
    )
    assert resp.status_code == 400


def test_too_old_mood_date_rejected(client: TestClient) -> None:
    student = login(client, "student001")
    case_id = primary_case_id(client, student)
    old = (date.today() - timedelta(days=367)).isoformat()
    resp = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "sad", "note": "old", "entry_date": old},
    )
    assert resp.status_code == 400


def test_an_outsider_is_shown_their_own_case_instead(client: TestClient) -> None:
    student, other = login(client, "student001"), login(client, "student002")
    path = f"/cases/{primary_case_id(client, student)}/moods"
    mood = {"mood": "sad", "note": "只給自己人", "entry_date": date.today().isoformat()}
    assert client.put(path, headers=auth_header(student), json=mood).status_code == 200
    asked = f"/session?case={primary_case_id(client, student)}"
    assert "只給自己人" in client.get(asked, headers=auth_header(student)).text
    assert "只給自己人" not in client.get(asked, headers=auth_header(other)).text
    assert client.put(path, headers=auth_header(other), json=mood).status_code == 404
    assert client.put(path, json=mood).status_code == 401
