"""What a case remembers about its tasks, comments and moods."""

from __future__ import annotations

import sqlite3
from typing import Literal


def record_change(conn: sqlite3.Connection, case_id: int) -> None:
    """Called with every change others in the case should see: their pages watch this number."""
    conn.execute("UPDATE cases SET revision = revision + 1 WHERE case_id = ?", (case_id,))


def keep_done_count(
    conn: sqlite3.Connection, column: Literal["ta.case_id", "t.task_id"], value: int
) -> None:
    """Before tasks are deleted: the finished ones still count towards the student's level."""
    conn.execute(
        f"""
        UPDATE cases SET removed_done_count = removed_done_count + going.done
        FROM (
            SELECT ta.case_id, COUNT(*) AS done
            FROM tasks t
            JOIN task_assignments ta ON ta.assignment_id = t.assignment_id
            WHERE {column} = ? AND t.completed_at IS NOT NULL
            GROUP BY ta.case_id
        ) AS going
        WHERE cases.case_id = going.case_id
        """,
        (value,),
    )
