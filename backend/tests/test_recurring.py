from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from app.routers.assignments import expand_recurring_task
from app.schemas import RecurringPlanIn, TaskItemIn
from app.tasks import expand_recurring_dates
from tests.conftest import auth_header, login, primary_case_id


def test_expand_recurring_dates_spacing() -> None:
    start = date(2026, 8, 18)
    dates = expand_recurring_dates(start, times_per_week=3, weeks=2)
    assert dates == [
        start,
        start + timedelta(days=2),
        start + timedelta(days=4),
        start + timedelta(days=7),
        start + timedelta(days=9),
        start + timedelta(days=11),
    ]


def test_recurring_plan_creates_periodic_tasks(client: TestClient) -> None:
    expert = login(client, "expert001")
    case_id = primary_case_id(client, expert)
    resp = client.post(
        f"/cases/{case_id}/assignments",
        headers=auth_header(expert),
        json={
            "tasks": [{"title": "專注訓練", "content": "練習", "deadline": "2026-08-18"}],
            "recurring": {
                "daily_duration": "30分鐘",
                "times_per_week": 3,
                "weeks": 2,
            },
        },
    )
    assert resp.status_code == 200, resp.text
    tasks = resp.json()["tasks"]
    assert len(tasks) == 6
    assert all(t["is_periodic"] == 1 for t in tasks)
    assert all(t["title"] == "專注訓練" for t in tasks)
    deadlines = sorted(t["deadline"] for t in tasks)
    assert deadlines[0].startswith("2026-08-18")
    assert len(set(deadlines)) == 6
    assert any("每次 30分鐘" in (t["content"] or "") for t in tasks)
    assert any("第 1/6 次" in (t["content"] or "") for t in tasks)
    assert all("一週" not in (t["content"] or "") for t in tasks)


def test_recurring_tasks_keep_their_content(client: TestClient) -> None:
    resp = _assign_recurring(client, {"title": "專注訓練", "content": "先關掉手機"})
    assert resp.status_code == 200, resp.text
    assert [t["content"] for t in resp.json()["tasks"]] == [
        "先關掉手機\n每次 30分鐘（第 2/2 次）",
        "先關掉手機\n每次 30分鐘（第 1/2 次）",
    ]


@pytest.mark.parametrize("start", ["2026-13-45", "9999-12-31"])
def test_recurring_rejects_impossible_dates(client: TestClient, start: str) -> None:
    assert _assign_recurring(client, {"title": "專注訓練", "deadline": start}).status_code == 422


def _assign_recurring(client: TestClient, task: dict[str, str]) -> Response:
    expert = login(client, "expert001")
    return client.post(
        f"/cases/{primary_case_id(client, expert)}/assignments",
        headers=auth_header(expert),
        json={
            "tasks": [task],
            "recurring": {"daily_duration": "30分鐘", "times_per_week": 1, "weeks": 2},
        },
    )


def test_a_plan_without_a_start_date_starts_on_the_day_it_is_in_taiwan(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """At 23:30 UTC it is already the next morning in Taiwan."""

    class LateEvening(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 8, 18, 23, 30, tzinfo=timezone.utc).astimezone(tz)

    monkeypatch.setattr("app.taiwan.datetime", LateEvening)
    plan = RecurringPlanIn(daily_duration="30分鐘", times_per_week=1, weeks=2)

    def due(**task: str) -> list[str | None]:
        return [item.deadline for item in expand_recurring_task(TaskItemIn(title="a", **task), plan)]

    assert due() == ["2026-08-19 18:00", "2026-08-26 18:00"]
    assert due(deadline="2026-08-05T20:30") == ["2026-08-05 20:30", "2026-08-12 20:30"]
