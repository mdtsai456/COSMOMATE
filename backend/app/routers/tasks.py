from __future__ import annotations

import sqlite3
from typing import Any


from app.access import require_assigned_task, require_role, require_task
from app.cases import keep_done_count
from app.notifications import (
    forget_due_news, hand_on_assignment_news, hand_on_due_news, notify_case, notify_comment,
    remind_again,
)
from app.schemas import CommentCreateRequest, TaskUpdateRequest
from app.tasks import task_json
from app.web import HTTPError, Request, to_json
from app.routers import routes


@routes.add("PATCH", "/tasks/{task_id}")
def update_task(request: Request, task_id: int) -> str:
    user, conn = request.user, request.conn
    body = request.read(TaskUpdateRequest)
    updates = {name: getattr(body, name) for name in body.given}
    if not updates:
        raise HTTPError(422, "沒有要更新的內容")

    task = require_assigned_task(conn, task_id, user)
    if task["completed_at"] is not None:
        raise HTTPError(409, "已完成的任務無法再修改")

    if "deadline" in updates and updates["deadline"] != task["deadline"]:
        hand_on_due_news(conn, [task_id])
        remind_again(conn, task["case_id"], updates["deadline"])
    # The column names are the fields of TaskUpdateRequest.
    columns = ", ".join(f"{name} = :{name}" for name in updates)
    conn.execute(
        f"UPDATE tasks SET {columns}, updated_at = CURRENT_TIMESTAMP WHERE task_id = :task_id",
        {**updates, "task_id": task_id},
    )
    conn.commit()
    return task_json(conn, user["user_id"], task_id)


@routes.add("DELETE", "/tasks/{task_id}", status=204)
def delete_task(request: Request, task_id: int) -> None:
    user, conn = request.user, request.conn
    task = require_assigned_task(conn, task_id, user)
    keep_done_count(conn, "t.task_id", task_id)
    hand_on_assignment_news(conn, task)
    hand_on_due_news(conn, [task_id])
    conn.execute("DELETE FROM tasks WHERE task_id = ?", (task_id,))
    conn.commit()


@routes.add("POST", "/tasks/{task_id}/complete")
def complete_task(request: Request, task_id: int) -> str:
    user, conn = request.user, request.conn
    task = require_task(conn, task_id, user)
    require_role(user, "Student", detail="只有本案學生可以完成任務")

    # The UPDATE itself decides who completed the task, so simultaneous requests notify once.
    completed = conn.execute(
        """
        UPDATE tasks
        SET completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ? AND completed_at IS NULL
        """,
        (task_id,),
    )
    if completed.rowcount == 0:
        raise HTTPError(409, "這個任務已經完成了")
    notify_case(conn, "task_completed", task, task_id, user["user_id"])
    forget_due_news(conn, task_id)
    conn.commit()
    return task_json(conn, user["user_id"], task_id)


@routes.add("DELETE", "/tasks/{task_id}/complete")
def undo_complete_task(request: Request, task_id: int) -> str:
    """Takes a completion back as if it had not happened, so what it told the others goes too."""
    user, conn = request.user, request.conn
    task = require_task(conn, task_id, user)
    require_role(user, "Student", detail="只有本案學生可以復原任務")

    reopened = conn.execute(
        """
        UPDATE tasks
        SET completed_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE task_id = ? AND completed_at IS NOT NULL
        """,
        (task_id,),
    )
    if reopened.rowcount == 0:
        raise HTTPError(409, "這個任務還沒有完成")
    conn.execute(
        "DELETE FROM notifications WHERE task_id = ? AND type = 'task_completed'", (task_id,)
    )
    conn.commit()
    return task_json(conn, user["user_id"], task_id)


def _fetch_comments(conn: sqlite3.Connection, task_id: int) -> dict[int, dict[str, Any]]:
    """The task's comments by id, oldest first, each reply also listed under its parent."""
    rows = conn.execute(
        """
        SELECT tc.comment_id, tc.task_id, tc.parent_comment_id, tc.author_id, tc.content,
               tc.created_at, u.display_name AS author_name, u.role AS author_role
        FROM task_comments tc
        JOIN users u ON u.user_id = tc.author_id
        WHERE tc.task_id = ?
        ORDER BY tc.comment_id
        """,
        (task_id,),
    )
    comments = {row["comment_id"]: {**dict(row), "replies": []} for row in rows}
    for comment in comments.values():
        if comment["parent_comment_id"] is not None:
            comments[comment["parent_comment_id"]]["replies"].append(comment)
    return comments


def _mark_comments_read(conn: sqlite3.Connection, task_id: int, user_id: int) -> None:
    """Also marks what told the user of them, so the bell does not ask for them again."""
    conn.execute(
        """
        INSERT INTO task_comment_reads (user_id, task_id, last_read_comment_id)
        SELECT ?, ?, COALESCE(MAX(comment_id), 0)
        FROM task_comments
        WHERE task_id = ?
        ON CONFLICT (user_id, task_id) DO UPDATE SET
            last_read_comment_id = excluded.last_read_comment_id
        """,
        (user_id, task_id, task_id),
    )
    conn.execute(
        """
        UPDATE notifications SET is_read = 1
        WHERE user_id = ? AND task_id = ? AND type = 'task_commented' AND is_read = 0
        """,
        (user_id, task_id),
    )


@routes.add("GET", "/tasks/{task_id}/comments")
def list_comments(request: Request, task_id: int) -> str:
    user, conn = request.user, request.conn
    require_task(conn, task_id, user)
    _mark_comments_read(conn, task_id, user["user_id"])
    conn.commit()
    comments = _fetch_comments(conn, task_id).values()
    return to_json([comment for comment in comments if comment["parent_comment_id"] is None])


@routes.add("POST", "/tasks/{task_id}/comments", status=201)
def create_comment(request: Request, task_id: int) -> str:
    user, conn = request.user, request.conn
    body = request.read(CommentCreateRequest)
    task = require_task(conn, task_id, user)
    require_role(user, "Expert", "Parent", detail="只有專家與家長可以留言")
    if body.parent_comment_id is not None:
        parent = _fetch_comments(conn, task_id).get(body.parent_comment_id)
        if parent is None:
            raise HTTPError(400, "找不到要回覆的留言")
        if parent["parent_comment_id"] is not None:
            raise HTTPError(400, "只能回覆主留言")

    created = conn.execute(
        """
        INSERT INTO task_comments (task_id, parent_comment_id, author_id, content)
        VALUES (?, ?, ?, ?)
        """,
        (task_id, body.parent_comment_id, user["user_id"], body.content),
    )
    _mark_comments_read(conn, task_id, user["user_id"])
    notify_comment(conn, task, task_id, user["user_id"])
    conn.commit()
    return to_json(_fetch_comments(conn, task_id)[created.lastrowid])
