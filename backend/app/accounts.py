"""Manages accounts from the server's command line. There is no page for it.

    python -m app.accounts add student010 Student "學生 J"
    python -m app.accounts password student010
    python -m app.accounts disable student010
    python -m app.accounts enable student010
"""

from __future__ import annotations

import argparse
import sqlite3
from contextlib import closing
from getpass import getpass
from typing import get_args

from app.auth import hash_password
from app.db import get_connection, init_db
from app.schemas import Role

SHORTEST_PASSWORD = 8


def ask_password() -> str:
    """Typed rather than given as an argument, so it stays out of the shell's history."""
    password = getpass("新密碼：")
    if len(password) < SHORTEST_PASSWORD or len(password.encode()) > 72:
        raise SystemExit(f"密碼至少 {SHORTEST_PASSWORD} 個字元，最多 72 個位元組")
    if getpass("再輸入一次：") != password:
        raise SystemExit("兩次輸入的密碼不同")
    return password


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.accounts")
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("add", "password", "disable", "enable"):
        commands.add_parser(command).add_argument("username")
    commands.choices["add"].add_argument("role", choices=get_args(Role))
    commands.choices["add"].add_argument("display_name")
    asked = parser.parse_args(arguments)

    init_db()
    with closing(get_connection()) as conn:
        if asked.command == "add":
            try:
                conn.execute(
                    """
                    INSERT INTO users (username, role, display_name, password_hash)
                    VALUES (?, ?, ?, ?)
                    """,
                    (asked.username, asked.role, asked.display_name, hash_password(ask_password())),
                )
            except sqlite3.IntegrityError:
                raise SystemExit(f"帳號 {asked.username} 已經存在") from None
        else:
            change, value = (
                ("password_hash", hash_password(ask_password()))
                if asked.command == "password"
                else ("is_active", asked.command == "enable")
            )
            changed = conn.execute(
                f"UPDATE users SET {change} = ?, updated_at = CURRENT_TIMESTAMP WHERE username = ?",
                (value, asked.username),
            )
            if changed.rowcount == 0:
                raise SystemExit(f"找不到帳號 {asked.username}")
        conn.commit()
    print("完成")


if __name__ == "__main__":
    main()
