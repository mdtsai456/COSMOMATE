from __future__ import annotations

import re
import socket
from base64 import b64encode
from datetime import date
from hashlib import sha256

import pytest

from tests.conftest import TestClient, auth_header, login, primary_case_id

def test_health(client: TestClient) -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_every_file_the_page_uses_is_served(client: TestClient) -> None:
    page = client.get("/")
    assert page.headers["content-type"] == "text/html; charset=utf-8"
    # The page names its version of everything else, so it alone must always be asked for.
    assert page.headers["cache-control"] == "no-cache"

    folder = re.search(r"/img/[0-9a-f]{8}/", page.text)[0]
    pictures = {
        *re.findall(r"/img/[\w/-]+\.(?:webp|png)", page.text),
        *(f"{folder}mood-{mood}.webp" for mood in ("happy", "calm", "okay", "sad", "angry")),
        *(f"{folder}task{number}.webp" for number in range(1, 10)),
        *(f"{folder}level{level}.webp" for level in range(1, 31)),
    }
    for path in pictures:
        resp = client.get(path)
        assert resp.status_code == 200, path
        assert resp.headers["content-type"] == f"image/{path.rsplit('.')[-1]}"
        assert "immutable" in resp.headers["cache-control"], path


def test_the_page_loads_nothing_from_other_sites(client: TestClient) -> None:
    resp = client.get("/")
    policy = resp.headers["content-security-policy"]
    assert "default-src 'self'" in policy
    # Only the scripts the page was built with may run.
    scripts = re.findall(r"<script>(.*?)</script>", resp.text, re.DOTALL)
    assert len(scripts) == 2
    for script in scripts:
        assert b64encode(sha256(script.encode()).digest()).decode() in policy
    script_rule = policy.split("script-src")[1].split(";")[0]
    assert "unsafe" not in script_rule
    others = set(re.findall(r"(?:https?:)?//[\w.-]+\.\w+", resp.text))
    assert others <= {"http://www.w3.org"}


@pytest.mark.parametrize(
    ("accepted", "coding"), [("gzip, deflate, br", "br"), ("gzip", "gzip"), ("identity", None)]
)
def test_the_page_is_sent_compressed(
    client: TestClient, accepted: str, coding: str | None
) -> None:
    resp = client.get("/", headers={"Accept-Encoding": accepted})
    assert resp.headers.get("content-encoding") == coding
    assert resp.headers["vary"] == "accept-encoding"


def test_unchanged_files_are_not_sent_again(client: TestClient) -> None:
    etag = client.get("/").headers["etag"]
    again = client.get("/", headers={"If-None-Match": etag})
    assert again.status_code == 304
    assert again.content == b""


@pytest.mark.parametrize("path", ["/../backend/app/main.py", "/%2e%2e/index.html", "/img/", "/nope", "//etc/hosts", "/img//etc/hosts"])
def test_nothing_outside_the_site_is_served(client: TestClient, path: str) -> None:
    # Sent as it is written: httpx would tidy the path before sending it.
    host, port = client.base_url.host, client.base_url.port
    with socket.create_connection((host, port), timeout=5) as raw:
        raw.sendall(f"GET {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".encode())
        assert raw.recv(64).startswith(b"HTTP/1.1 404")


def test_pictures_are_still_served_by_their_earlier_addresses(client: TestClient) -> None:
    now = re.search(r"/img/[0-9a-f]{8}/", client.get("/").text)[0]
    picture = client.get(f"{now}level1.webp").content
    for path in ("/img/00000000/level1.webp", "/img/level1.webp"):
        resp = client.get(path)
        assert resp.content == picture
        assert resp.headers["cache-control"] == "no-cache"
    assert client.get("/img/00000000/nope.webp").status_code == 404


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
