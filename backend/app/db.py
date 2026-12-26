from __future__ import annotations

import os
import sqlite3
from contextlib import closing
from pathlib import Path

from app.migrations import migrate

SCHEMA_PATH = Path(__file__).with_name("schema.sql")
DEFAULT_DB_PATH = Path(__file__).parents[1] / "data" / "app.db"
# How long a change waits for one that another process is making. Everyone waits with it, so not long.
LOCKED_SECONDS = 1


def get_db_path() -> str:
    return os.environ.get("DATABASE_PATH", str(DEFAULT_DB_PATH))


def get_connection() -> sqlite3.Connection:
    path = get_db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=LOCKED_SECONDS)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def json_object(**columns: str) -> str:
    """SQL that writes a row as JSON: each name with the expression its value comes from.

    SQLite writes a list several times faster than Python can build and then encode it.
    """
    return f"json_object({', '.join(f"'{name}', {value}" for name, value in columns.items())})"


def json_columns(table: str, *names: str) -> str:
    return json_object(**{name: f"{table}.{name}" for name in names})


def json_list(rows: sqlite3.Cursor) -> str:
    return f"[{','.join([row[0] for row in rows])}]"


def init_db() -> None:
    with closing(get_connection()) as conn:
        # Changes go to a file of their own first, so nobody who reads waits for one who writes.
        # The database remembers this, for every later connection.
        conn.execute("PRAGMA journal_mode = WAL")
        migrate(conn, SCHEMA_PATH.read_text(encoding="utf-8"))
