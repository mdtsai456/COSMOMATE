"""Changes to databases made before schema.sql said what it says now.

`PRAGMA user_version` counts the steps a database has taken. A step takes away what schema.sql
could not change by itself; schema.sql runs after the steps and creates whatever is missing.

Older code cannot use a database that took the steps, so a copy of it as it was is kept beside it.
"""

from __future__ import annotations

import re
import sqlite3
from datetime import datetime
from pathlib import Path

from app.taiwan import DUE_TIME, as_deadline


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


# Deadlines used to be any text. This is how a day, a time and a zone were found in it.
_WRITTEN_DEADLINE = re.compile(
    r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})"
    r"(?:[ T]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?"
)


def _read_written_deadline(text: str) -> tuple[str | None, bool]:
    """The deadline in the text, and whether the text says more than that."""
    found = _WRITTEN_DEADLINE.search(text)
    if found is None:
        return None, True
    year, month, day, hour, minute, zone = found.groups()
    clock = f"{int(hour):02}:{minute}{zone or ''}" if hour else f"{DUE_TIME:%H:%M}"
    try:
        when = datetime.fromisoformat(f"{year}-{int(month):02}-{int(day):02}T{clock}")
        return as_deadline(when), found.group() != text.strip()
    except (ValueError, OverflowError):
        return None, True


def _keep_deadlines_in_one_format(conn: sqlite3.Connection) -> None:
    """What a deadline said beyond a day and a time moves into the task's content."""
    written = conn.execute("SELECT task_id, deadline FROM tasks WHERE deadline IS NOT NULL")
    for task_id, text in written.fetchall():
        deadline, says_more = _read_written_deadline(text)
        note = f"截止時間：{text.strip()}" if says_more and text.strip() else None
        conn.execute(
            """
            UPDATE tasks
            SET deadline = :deadline,
                content = CASE
                    WHEN :note IS NULL THEN content
                    ELSE COALESCE(content || char(10), '') || :note
                END
            WHERE task_id = :task_id
            """,
            {"deadline": deadline, "note": note, "task_id": task_id},
        )


def _drop_what_nothing_reads(conn: sqlite3.Connection) -> None:
    # A view that names a dropped column would stop the change.
    for view in ("v_case_details", "v_task_details"):
        conn.execute(f"DROP VIEW IF EXISTS {view}")
    conn.execute("ALTER TABLE cases DROP COLUMN status")
    conn.execute("DROP TABLE student_parent_links")
    # The first three repeat the start of another index; nothing looks tasks up by the others.
    for index in ("notifications_user", "mood_journals_case_date", "cases_student",
                  "tasks_deadline", "tasks_completed_at"):
        conn.execute(f"DROP INDEX IF EXISTS idx_{index}")


def _allow_notifications(conn: sqlite3.Connection, *kinds: str) -> None:
    """Which kinds of notification there are is a CHECK, which only a new table can change."""
    conn.execute(
        f"""
        CREATE TABLE notifications_next (
            notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id         INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            type            TEXT NOT NULL CHECK (type IN ({", ".join(f"'{kind}'" for kind in kinds)})),
            task_id         INTEGER NOT NULL REFERENCES tasks(task_id) ON DELETE CASCADE,
            case_id         INTEGER NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
            actor_id        INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            is_read         INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
            created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    columns = "notification_id, user_id, type, task_id, case_id, actor_id, is_read, created_at"
    # A row about something deleted by hand, without the foreign keys on, would stop the change.
    conn.execute(
        f"""
        INSERT INTO notifications_next ({columns})
        SELECT {columns} FROM notifications
        WHERE user_id IN (SELECT user_id FROM users)
          AND actor_id IN (SELECT user_id FROM users)
          AND task_id IN (SELECT task_id FROM tasks)
          AND case_id IN (SELECT case_id FROM cases)
        """
    )
    conn.execute("DROP TABLE notifications")
    conn.execute("ALTER TABLE notifications_next RENAME TO notifications")


def _tell_of_comments(conn: sqlite3.Connection) -> None:
    for view in ("v_case_details", "v_task_details"):
        conn.execute(f"DROP VIEW IF EXISTS {view}")
    conn.execute("ALTER TABLE cases DROP COLUMN updated_at")
    _allow_notifications(conn, "task_assigned", "task_completed", "task_commented")


def _remind_of_due_tasks(conn: sqlite3.Connection) -> None:
    """The page compares what it is told with what it has, so nothing counts changes any more."""
    conn.execute("DROP VIEW IF EXISTS v_case_details")
    conn.execute("ALTER TABLE cases DROP COLUMN revision")
    _allow_notifications(conn, "task_assigned", "task_completed", "task_commented", "task_due")


def _forget_emails(conn: sqlite3.Connection) -> None:
    """Nothing ever used them. A UNIQUE column only goes with its table. The ids stay as they are, so
    what refers to a user still does; `migrate` keeps foreign keys off meanwhile."""
    conn.execute("DROP VIEW IF EXISTS v_case_details")
    conn.execute(
        """
        CREATE TABLE users_next (
            user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
            username       TEXT NOT NULL UNIQUE,
            display_name   TEXT NOT NULL,
            role           TEXT NOT NULL CHECK (role IN ('Student', 'Parent', 'Expert', 'Admin')),
            password_hash  TEXT,
            is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
            created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    columns = "user_id, username, display_name, role, password_hash, is_active, created_at, updated_at"
    conn.execute(f"INSERT INTO users_next ({columns}) SELECT {columns} FROM users")
    conn.execute("DROP TABLE users")
    conn.execute("ALTER TABLE users_next RENAME TO users")
    # It repeats the start of the index that took its place.
    conn.execute("DROP INDEX IF EXISTS idx_tasks_assignment")


STEPS = [
    _count_changes_and_finished_tasks,
    _keep_deadlines_in_one_format,
    _drop_what_nothing_reads,
    _tell_of_comments,
    _remind_of_due_tasks,
    _forget_emails,
]


def _steps_taken(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def _keep_copy(conn: sqlite3.Connection) -> None:
    """Copies "app.db" to "app.before-6.db", after the number of steps it is about to have."""
    path = Path(conn.execute("PRAGMA database_list").fetchone()["file"])
    copy = path.with_suffix(f".before-{len(STEPS)}{path.suffix}")
    if copy.exists():
        return
    # Named only once it is whole, so one that was interrupted is made again.
    unfinished = copy.with_suffix(".part")
    unfinished.unlink(missing_ok=True)
    conn.execute("VACUUM INTO ?", (str(unfinished),))
    unfinished.rename(copy)


def migrate(conn: sqlite3.Connection, schema: str) -> None:
    """Brings the database, new or old, to what `schema` says."""
    if _steps_taken(conn) > len(STEPS):
        raise RuntimeError("The database is newer than this code. Put back the copy made before it was changed.")
    is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'users'").fetchone() is None
    if not is_new and _steps_taken(conn) < len(STEPS):
        _keep_copy(conn)
        # Replacing a table would otherwise delete whatever refers to its rows.
        conn.execute("PRAGMA foreign_keys = OFF")
        for number, step in enumerate(STEPS, start=1):
            conn.execute("BEGIN IMMEDIATE")
            # Asked again for each step: another process may be taking them too.
            if _steps_taken(conn) < number:
                step(conn)
                conn.execute(f"PRAGMA user_version = {number}")
            conn.commit()
        conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(f"BEGIN; {schema}\nPRAGMA user_version = {len(STEPS)}; COMMIT;")
