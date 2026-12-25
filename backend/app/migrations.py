"""Changes to databases made before schema.sql said what it says now.

`PRAGMA user_version` counts the steps a database has taken. A step takes away what schema.sql
could not change by itself; schema.sql runs after the steps and creates whatever is missing.
"""

from __future__ import annotations

import sqlite3


def _count_changes_and_finished_tasks(conn: sqlite3.Connection) -> None:
    conn.execute("ALTER TABLE cases ADD COLUMN revision INTEGER NOT NULL DEFAULT 0")
    conn.execute("ALTER TABLE cases ADD COLUMN removed_done_count INTEGER NOT NULL DEFAULT 0")
    conn.execute("DROP VIEW IF EXISTS v_case_details")
    # An assignment used to be told once for each of its tasks.
    conn.execute(
        """
        DELETE FROM notifications
        WHERE type = 'task_assigned' AND notification_id NOT IN (
            SELECT MIN(n.notification_id)
            FROM notifications n
            JOIN tasks t ON t.task_id = n.task_id
            WHERE n.type = 'task_assigned'
            GROUP BY n.user_id, t.assignment_id
        )
        """
    )


STEPS = [_count_changes_and_finished_tasks]


def migrate(conn: sqlite3.Connection, schema: str) -> None:
    """Brings the database, new or old, to what `schema` says."""
    is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'users'").fetchone() is None
    (taken,) = conn.execute("PRAGMA user_version").fetchone()
    for number, step in enumerate([] if is_new else STEPS[taken:], start=taken + 1):
        conn.execute("BEGIN IMMEDIATE")
        step(conn)
        conn.execute(f"PRAGMA user_version = {number}")
        conn.commit()
    conn.executescript(f"BEGIN; {schema}\nPRAGMA user_version = {len(STEPS)}; COMMIT;")
