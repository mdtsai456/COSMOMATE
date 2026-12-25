from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.access import require_assigned_task, require_role, require_task
from app.auth import CurrentUser
from app.cases import keep_done_count, record_change
from app.db import Database
from app.notifications import hand_on_assignment_news, notify_case, notify_comment
from app.schemas import CommentCreateRequest, CommentOut, Id, TaskOut, TaskUpdateRequest
from app.tasks import fetch_task

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: Id, body: TaskUpdateRequest, user: CurrentUser, conn: Database
) -> dict[str, Any]:
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "沒有要更新的內容")

    task = require_assigned_task(conn, task_id, user)
    if task["completed_at"] is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "已完成的任務無法再修改")

    # The column names are the fields of TaskUpdateRequest.
    columns = ", ".join(f"{name} = :{name}" for name in updates)
    conn.execute(
        f"UPDATE tasks SET {columns}, updated_at = CURRENT_TIMESTAMP WHERE task_id = :task_id",
        {**updates, "task_id": task_id},
    )
    record_change(conn, task["case_id"])
    conn.commit()
    return fetch_task(conn, user["user_id"], task_id)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: Id, user: CurrentUser, conn: Database) -> None:
    task = require_assigned_task(conn, task_id, user)
    keep_done_count(conn, "t.task_id", task_id)
    hand_on_assignment_news(conn, task)
    conn.execute("DELETE FROM tasks WHERE task_id = ?", (task_id,))
    record_change(conn, task["case_id"])
    conn.commit()


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(task_id: Id, user: CurrentUser, conn: Database) -> dict[str, Any]:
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
        raise HTTPException(status.HTTP_409_CONFLICT, "這個任務已經完成了")
    notify_case(conn, "task_completed", task, task_id, user["user_id"])
    record_change(conn, task["case_id"])
    conn.commit()
    return fetch_task(conn, user["user_id"], task_id)


@router.delete("/{task_id}/complete", response_model=TaskOut)
def undo_complete_task(task_id: Id, user: CurrentUser, conn: Database) -> dict[str, Any]:
    """Takes a completion back as if it had not happened, so what it told the others goes too."""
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
        raise HTTPException(status.HTTP_409_CONFLICT, "這個任務還沒有完成")
    conn.execute(
        "DELETE FROM notifications WHERE task_id = ? AND type = 'task_completed'", (task_id,)
    )
    record_change(conn, task["case_id"])
    conn.commit()
    return fetch_task(conn, user["user_id"], task_id)


def _fetch_comments(conn: sqlite3.Connection, task_id: int) -> dict[int, dict[str, Any]]:
    """The task's comments by id, oldest first, each reply also listed under its parent."""
    rows = conn.execute(
        """
        SELECT tc.*, u.display_name AS author_name, u.role AS author_role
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


@router.get("/{task_id}/comments", response_model=list[CommentOut])
def list_comments(task_id: Id, user: CurrentUser, conn: Database) -> list[dict[str, Any]]:
    require_task(conn, task_id, user)
    _mark_comments_read(conn, task_id, user["user_id"])
    conn.commit()
    comments = _fetch_comments(conn, task_id).values()
    return [comment for comment in comments if comment["parent_comment_id"] is None]


@router.post(
    "/{task_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED
)
def create_comment(
    task_id: Id, body: CommentCreateRequest, user: CurrentUser, conn: Database
) -> dict[str, Any]:
    task = require_task(conn, task_id, user)
    require_role(user, "Expert", "Parent", detail="只有專家與家長可以留言")
    if body.parent_comment_id is not None:
        parent = _fetch_comments(conn, task_id).get(body.parent_comment_id)
        if parent is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "找不到要回覆的留言")
        if parent["parent_comment_id"] is not None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "只能回覆主留言"
            )

    created = conn.execute(
        """
        INSERT INTO task_comments (task_id, parent_comment_id, author_id, content)
        VALUES (?, ?, ?, ?)
        """,
        (task_id, body.parent_comment_id, user["user_id"], body.content),
    )
    _mark_comments_read(conn, task_id, user["user_id"])
    notify_comment(conn, task, task_id, user["user_id"])
    record_change(conn, task["case_id"])
    conn.commit()
    return _fetch_comments(conn, task_id)[created.lastrowid]
