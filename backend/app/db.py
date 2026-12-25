from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
from typing import Annotated

from fastapi import Depends

from app.migrations import migrate

SCHEMA_PATH = Path(__file__).with_name("schema.sql")
DEFAULT_DB_PATH = Path(__file__).parents[1] / "data" / "app.db"


def get_db_path() -> str:
    return os.environ.get("DATABASE_PATH", str(DEFAULT_DB_PATH))


def get_connection() -> sqlite3.Connection:
    path = get_db_path()
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    # FastAPI may run a request's dependency and its endpoint in different threads.
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def request_connection() -> Iterator[sqlite3.Connection]:
    """One connection per request. Whatever the endpoint did not commit is rolled back."""
    with closing(get_connection()) as conn:
        yield conn


Database = Annotated[sqlite3.Connection, Depends(request_connection)]


def init_db() -> None:
    with closing(get_connection()) as conn:
        migrate(conn, SCHEMA_PATH.read_text(encoding="utf-8"))
