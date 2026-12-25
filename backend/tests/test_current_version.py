from __future__ import annotations

import re
from datetime import date
from urllib.parse import urljoin

from fastapi.testclient import TestClient

from tests.conftest import auth_header, login, primary_case_id

def test_health(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_every_file_the_page_uses_is_served(client: TestClient) -> None:
    """Follow the references from the page through its scripts and styles."""
    reference = re.compile(
        r"""(?:src|href)(?:=|: )"(/[^"$]*)"|from "(\./[^"]+)"|url\("?([^")]+)"?\)"""
    )
    images = [
        *(f"/img/mood-{mood}.webp" for mood in ("happy", "calm", "okay", "sad", "angry")),
        *(f"/img/task{number}.webp" for number in range(1, 10)),
        *(f"/img/level{level}.webp" for level in range(1, 31)),
    ]
    seen: dict[str, str] = {}
    waiting = ["/", *images]
    while waiting:
        path = waiting.pop()
        # /docs is a link to another page, not a file this one is made of.
        if path in seen or path.startswith("data:") or path == "/docs":
            continue
        resp = client.get(path)
        assert resp.status_code == 200, path
        if path.endswith(".woff2"):
            # A font slice is named after its content, so it never changes.
            assert "immutable" in resp.headers["cache-control"], path
        else:
            # Without this a browser could pair a new page with an old script.
            assert resp.headers["cache-control"] == "no-cache", path
        seen[path] = resp.headers["content-type"]
        if seen[path].startswith("text/"):
            waiting += [
                urljoin(path, next(filter(None, found))) for found in reference.findall(resp.text)
            ]

    assert seen["/app.js"].startswith("text/javascript")
    assert seen["/js/report.js"].startswith("text/javascript")
    assert seen["/img/level1.webp"] == "image/webp"
    fonts = [kind for path, kind in seen.items() if path.startswith("/fonts/swei-gothic-")]
    assert len(fonts) > 100 and set(fonts) == {"font/woff2"}


def test_the_page_loads_nothing_from_other_sites(client: TestClient) -> None:
    resp = client.get("/")
    assert "default-src 'self'" in resp.headers["content-security-policy"]
    assert "//" not in re.sub(r"<!DOCTYPE[^>]*>", "", resp.text)


def test_scripts_are_sent_compressed(client: TestClient) -> None:
    resp = client.get("/styles.css", headers={"Accept-Encoding": "gzip"})
    assert resp.headers["content-encoding"] == "gzip"


def test_unchanged_files_are_not_sent_again(client: TestClient) -> None:
    etag = client.get("/app.js").headers["etag"]
    assert client.get("/app.js", headers={"If-None-Match": etag}).status_code == 304


def test_old_address_redirects_to_the_page(client: TestClient) -> None:
    resp = client.get("/app", follow_redirects=False)
    assert resp.status_code == 307
    assert resp.headers["location"] == "/"


def test_student_current_dashboard_flow(client: TestClient) -> None:
    student = login(client, "student001")
    me = client.get("/me", headers=auth_header(student))
    assert me.status_code == 200
    assert me.json()["role"] == "Student"
    assert me.json()["display_name"] == "學生 A"

    case_id = primary_case_id(client, student)
    empty = client.get(f"/cases/{case_id}/moods", headers=auth_header(student))
    assert empty.status_code == 200
    assert empty.json() == []

    tasks = client.get(f"/cases/{case_id}/tasks", headers=auth_header(student))
    assert tasks.status_code == 200

    today = date.today().isoformat()
    saved = client.put(
        f"/cases/{case_id}/moods",
        headers=auth_header(student),
        json={"mood": "happy", "note": "今天還不錯", "entry_date": today},
    )
    assert saved.status_code == 200, saved.text
    listed = client.get(f"/cases/{case_id}/moods", headers=auth_header(student))
    assert listed.json()[0]["mood"] == "happy"
    assert listed.json()[0]["note"] == "今天還不錯"
