"""Manages accounts from the server's command line. An Admin's can be managed nowhere else.

    python -m app.accounts add admin002 Admin "管理者 B"
    python -m app.accounts password student010
    python -m app.accounts disable student010
    python -m app.accounts enable student010
"""

from __future__ import annotations

import argparse
from contextlib import closing
from getpass import getpass

from app.auth import hash_new_password
from app.db import get_connection, init_db
from app.schemas import ROLES
from app.users import add_user, change_user
from app.web import HTTPError


def ask_password() -> str:
    """The new password's hash. It is typed, not an argument, so it stays out of the shell's history."""
    password = getpass("新密碼：")
    try:
        hashed = hash_new_password(password)
    except HTTPError as refused:
        raise SystemExit(refused.detail) from None
    if getpass("再輸入一次：") != password:
        raise SystemExit("兩次輸入的密碼不同")
    return hashed


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.accounts")
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("add", "password", "disable", "enable"):
        commands.add_parser(command).add_argument("username")
    commands.choices["add"].add_argument("role", choices=ROLES)
    commands.choices["add"].add_argument("display_name")
    asked = parser.parse_args(arguments)

    init_db()
    with closing(get_connection()) as conn:
        if asked.command == "add":
            if not add_user(conn, asked.username, asked.display_name, asked.role, ask_password()):
                raise SystemExit(f"帳號 {asked.username} 已經存在")
        else:
            found = conn.execute(
                "SELECT user_id FROM users WHERE username = ?", (asked.username,)
            ).fetchone()
            if found is None:
                raise SystemExit(f"找不到帳號 {asked.username}")
            if asked.command == "password":
                change_user(conn, found["user_id"], password_hash=ask_password())
            else:
                change_user(conn, found["user_id"], is_active=asked.command == "enable")
        conn.commit()
    print("完成")


if __name__ == "__main__":
    main()
