from __future__ import annotations

from datetime import datetime

from app import taiwan
from app.access import require_assigner, require_case, require_role
from app.fields import copy_with
from app.notifications import hand_on_due_news, notify_case
from app.routers import routes
from app.schemas import AssignmentCreateRequest, RecurringPlanIn, TaskItemIn
from app.tasks import expand_recurring_dates, tasks_json
from app.web import HTTPError, Request


def expand_recurring_task(template: TaskItemIn, plan: RecurringPlanIn) -> list[TaskItemIn]:
    """The plan begins on the day of the template's deadline, or else today, and keeps its time."""
    if template.deadline:
        start = datetime.fromisoformat(template.deadline)
    else:
        start = datetime.combine(taiwan.today(), taiwan.DUE_TIME)
    try:
        sessions = expand_recurring_dates(start, plan.weekdays, plan.weeks)
    except OverflowError as exc:
        raise HTTPError(422, "開始日期不是有效的日期") from exc

    tasks = []
    for number, due in enumerate(sessions, start=1):
        session = f"每次 {plan.daily_duration}（第 {number}/{len(sessions)} 次）"
        tasks.append(
            copy_with(
                template,
                content=f"{template.content}\n{session}" if template.content else session,
                deadline=taiwan.as_deadline(due),
            )
        )
    return tasks


@routes.add("POST", "/cases/{case_id}/assignments")
def create_assignment(request: Request, case_id: int) -> str:
    user, conn = request.user, request.conn
    body = request.read(AssignmentCreateRequest)
    case = require_case(conn, case_id, user)
    require_role(user, "Parent", "Expert", detail="只有家長與專家可以指派任務")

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
    conn.commit()
    created = tasks_json(conn, user["user_id"], "ta.assignment_id", assignment_id)
    return f'{{"assignment_id":{assignment_id},"case_id":{case_id},"tasks":{created}}}'


@routes.add("DELETE", "/cases/{case_id}/assignments/{assignment_id}", status=204)
def delete_open_tasks(request: Request, case_id: int, assignment_id: int) -> None:
    """Ends an assignment: what is not finished goes, and what is finished stays."""
    user, conn = request.user, request.conn
    case = require_case(conn, case_id, user)
    assignment = conn.execute(
        "SELECT assigned_by FROM task_assignments WHERE assignment_id = ? AND case_id = ?",
        (assignment_id, case_id),
    ).fetchone()
    if assignment is None:
        raise HTTPError(404, "找不到這次指派")
    require_assigner(case, assignment["assigned_by"], user, detail="只有指派這些任務的人可以刪除")
    going = conn.execute(
        "SELECT task_id FROM tasks WHERE assignment_id = ? AND completed_at IS NULL", (assignment_id,)
    )
    hand_on_due_news(conn, [row["task_id"] for row in going])
    conn.execute(
        "DELETE FROM tasks WHERE assignment_id = ? AND completed_at IS NULL", (assignment_id,)
    )
    conn.execute(
        """
        DELETE FROM task_assignments
        WHERE assignment_id = :id AND NOT EXISTS (SELECT 1 FROM tasks WHERE assignment_id = :id)
        """,
        {"id": assignment_id},
    )
    conn.commit()
