from __future__ import annotations

import sqlite3
from collections.abc import Iterable
from typing import Literal


def notify_case(
    conn: sqlite3.Connection,
    kind: Literal["task_assigned", "task_completed"],
    case: sqlite3.Row,
    task_ids: Iterable[int],
    actor_id: int,
) -> None:
    """Tell everyone in the case except the person who acted."""
    members = (case["student_id"], case["parent_id"], case["expert_id"])
    conn.executemany(
        """
        INSERT INTO notifications (user_id, type, task_id, case_id, actor_id)
        VALUES (?, ?, ?, ?, ?)
        """,
        [
            (member, kind, task_id, case["case_id"], actor_id)
            for task_id in task_ids
            for member in members
            if member != actor_id
        ],
    )
