"""Passwords, and the signed token (a JWT) that tells who is asking."""

from __future__ import annotations

import binascii
import hashlib
import hmac
import json
import os
import sqlite3
from base64 import urlsafe_b64decode, urlsafe_b64encode
from time import time
from typing import Any

import bcrypt

from app.web import HTTPError, Request

LOGIN_SECONDS = 30 * 24 * 3600
# Without a configured secret, logins last until the server restarts.
JWT_SECRET = os.environ.get("JWT_SECRET", "").encode() or os.urandom(32)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), password_hash.encode())
    except ValueError:
        return False


def _mark(password_hash: str) -> str:
    """Tells one password's logins from the next one's, so changing it ends those before."""
    return hashlib.sha256(password_hash.encode()).hexdigest()[:16]


def _encode(data: bytes) -> bytes:
    return urlsafe_b64encode(data).rstrip(b"=")


def _decode(text: bytes) -> bytes:
    return urlsafe_b64decode(text + b"=" * (-len(text) % 4))


def _signature(signed: bytes) -> bytes:
    return hmac.digest(JWT_SECRET, signed, "sha256")


_HEADER = _encode(b'{"alg":"HS256","typ":"JWT"}')


def create_access_token(user_id: int, password_hash: str) -> str:
    payload = {
        "sub": str(user_id),
        "password": _mark(password_hash),
        "exp": int(time()) + LOGIN_SECONDS,
    }
    signed = _HEADER + b"." + _encode(json.dumps(payload, separators=(",", ":")).encode())
    return (signed + b"." + _encode(_signature(signed))).decode()


def _read_token(token: str) -> tuple[int, str]:
    """Whose token it is, and the mark of the password it was given for. ValueError if it is not ours.

    The signature is always checked as HS256: what the token's header says it is counts for nothing.
    """
    signed, _, signature = token.encode().rpartition(b".")
    if not hmac.compare_digest(_decode(signature), _signature(signed)):
        raise ValueError("signature")
    payload = json.loads(_decode(signed.partition(b".")[2]))
    if payload["exp"] <= time():
        raise ValueError("expired")
    return int(payload["sub"]), payload["password"]


def current_user(request: Request, conn: sqlite3.Connection) -> dict[str, Any]:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPError(401, "Not authenticated", {"www-authenticate": "Bearer"})
    expired = HTTPError(401, "登入已失效，請重新登入")
    try:
        user_id, password = _read_token(token.strip())
    except (ValueError, KeyError, TypeError, binascii.Error):
        raise expired from None

    user = conn.execute(
        """
        SELECT user_id, username, display_name, role, password_hash
        FROM users
        WHERE user_id = ? AND is_active = 1
        """,
        (user_id,),
    ).fetchone()
    if user is None:
        raise HTTPError(401, "帳號不存在或已停用")
    known = dict(user)
    if password != _mark(known.pop("password_hash") or ""):
        raise expired
    return known
