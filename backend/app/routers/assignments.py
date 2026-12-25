from __future__ import annotations

import re
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, status

from app import taiwan
from app.access import require_case, require_role
from app.cases import record_change
from app.auth import CurrentUser
from app.db import Database
from app.notifications import notify_case
from app.schemas import (
    AssignmentCreateRequest,
    AssignmentCreateResponse,
    Id,
    RecurringPlanIn,
    TaskItemIn,
)
from app.tasks import fetch_tasks

router = APIRouter(prefix="/cases", tags=["assignments"])


def parse_start_date(deadline: str | None) -> date:
    found = re.search(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", deadline or "")
    return date(*map(int, found.groups())) if found else taiwan.today()


def expand_recurring_dates(start: date, times_per_week: int, weeks: int) -> list[date]:
    """Sessions spread evenly over each week."""
    return [
        start + timedelta(days=week * 7 + session * 7 // times_per_week)
        for week in range(weeks)
        for session in range(times_per_week)
    ]


def expand_recurring_task(template: TaskItemIn, plan: RecurringPlanIn) -> list[TaskItemIn]:
    try:
        start = parse_start_date(template.deadline)
        dates = expand_recurring_dates(start, plan.times_per_week, plan.weeks)
    except (ValueError, OverflowError) as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "開始日期不是有效的日期"
        ) from exc

    tasks = []
    for number, day in enumerate(dates, start=1):
        session = f"每次 {plan.daily_duration}（第 {number}/{len(dates)} 次）"
        tasks.append(
            template.model_copy(
                update={
                    "content": f"{template.content}\n{session}" if template.content else session,
                    "deadline": f"{day} 18:00:00",
                }
            )
        )
    return tasks


@router.post("/{case_id}/assignments", response_model=AssignmentCreateResponse)
def create_assignment(
    case_id: Id, body: AssignmentCreateRequest, user: CurrentUser, conn: Database
) -> dict[str, object]:
    case = require_case(conn, case_id, user)
    require_role(user, "Parent", "Expert", detail="只有家長與專家可以指派任務")
    if case["status"] == "closed":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "這個 Case 已結案，無法再指派任務"
        )

    is_periodic = body.recurring is not None
    tasks = expand_recurring_task(body.tasks[0], body.recurring) if is_periodic else body.tasks

    assignment_id = conn.execute(
        "INSERT INTO task_assignments (case_id, assigned_by) VALUES (?, ?)",
        (case_id, user["user_id"]),
    ).lastrowid
    task_ids = [
        conn.execute(
            """
            INSERT INTO tasks (assignment_id, title, content, deadline, is_periodic)
            VALUES (?, ?, ?, ?, ?)
            """,
            (assignment_id, task.title, task.content, task.deadline, is_periodic),
        ).lastrowid
        for task in tasks
    ]
    # Told once, however many tasks there are. The first is the one to do first.
    notify_case(conn, "task_assigned", case, task_ids[0], user["user_id"])
    record_change(conn, case_id)
    conn.commit()
    return {
        "assignment_id": assignment_id,
        "case_id": case_id,
        "tasks": fetch_tasks(conn, user["user_id"], "ta.assignment_id", assignment_id),
    }
