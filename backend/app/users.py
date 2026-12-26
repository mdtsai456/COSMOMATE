"""Accounts, as an Admin sees and changes them."""

from __future__ import annotations

import sqlite3
from typing import Any

from app.db import json_columns, json_list

_USER = json_columns("u", "user_id", "username", "display_name", "role", "is_active", "created_at")


def users_json(conn: sqlite3.Connection, role: str | None = None) -> str:
    return json_list(
        conn.execute(
            f"SELECT {_USER} FROM users u WHERE :role IS NULL OR role = :role ORDER BY user_id",
            {"role": role},
        )
    )


def user_json(conn: sqlite3.Connection, user_id: int) -> str:
    return conn.execute(f"SELECT {_USER} FROM users u WHERE user_id = ?", (user_id,)).fetchone()[0]


def add_user(
    conn: sqlite3.Connection, username: str, display_name: str, role: str, password_hash: str
) -> int | None:
    """The id of the new account, or None when the name is taken."""
    try:
        return conn.execute(
            """
            INSERT INTO users (username, display_name, role, password_hash) VALUES (?, ?, ?, ?)
            """,
            (username, display_name, role, password_hash),
        ).lastrowid
    except sqlite3.IntegrityError:
        return None


def change_user(conn: sqlite3.Connection, user_id: int, **changes: Any) -> None:
    """A new password ends the logins made with the one before, and what they had phones told."""
    columns = ", ".join(f"{name} = :{name}" for name in changes)
    conn.execute(
        f"UPDATE users SET {columns}, updated_at = CURRENT_TIMESTAMP WHERE user_id = :user_id",
        {**changes, "user_id": user_id},
    )
    if "password_hash" in changes:
        conn.execute("DELETE FROM push_subscriptions WHERE user_id = ?", (user_id,))
