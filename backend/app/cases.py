"""What a case remembers about its tasks, comments and moods."""

from __future__ import annotations

import sqlite3
from typing import Literal

from app.db import json_columns, json_list

_CASE = json_columns(
    "v", "case_id", "case_name", "student_id", "student_name", "parent_id", "parent_name",
    "expert_id", "expert_name", "revision", "removed_done_count", "created_at",
)
_MOOD = json_columns(
    "m", "journal_id", "case_id", "student_id", "entry_date", "mood", "note", "created_at",
    "updated_at",
)


def cases_json(conn: sqlite3.Connection, member_id: int | None = None) -> str:
    """The cases someone belongs to, or every case, newest first."""
    theirs = "student_id = :id OR parent_id = :id OR expert_id = :id"
    listed = "TRUE" if member_id is None else theirs
    return json_list(
        conn.execute(
            f"SELECT {_CASE} FROM v_case_details v WHERE {listed} ORDER BY case_id DESC",
            {"id": member_id},
        )
    )


def case_json(conn: sqlite3.Connection, case_id: int) -> str:
    found = conn.execute(f"SELECT {_CASE} FROM v_case_details v WHERE case_id = ?", (case_id,))
    return found.fetchone()[0]


def moods_json(conn: sqlite3.Connection, case_id: int) -> str:
    return json_list(
        conn.execute(
            f"""
            SELECT {_MOOD} FROM mood_journals m
            WHERE case_id = ? ORDER BY entry_date DESC LIMIT 60
            """,
            (case_id,),
        )
    )


def mood_json(conn: sqlite3.Connection, case_id: int, day: str) -> str:
    found = conn.execute(
        f"SELECT {_MOOD} FROM mood_journals m WHERE case_id = ? AND entry_date = ?", (case_id, day)
    )
    return found.fetchone()[0]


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
