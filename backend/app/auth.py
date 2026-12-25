from __future__ import annotations

import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.db import Database

JWT_ALGORITHM = "HS256"
JWT_EXPIRE_DAYS = 30
# Without a configured secret, logins last until the server restarts.
JWT_SECRET = os.environ.get("JWT_SECRET") or secrets.token_urlsafe(32)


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


def create_access_token(user_id: int, password_hash: str) -> str:
    payload = {
        "sub": str(user_id),
        "password": _mark(password_hash),
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRE_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(HTTPBearer())],
    conn: Database,
) -> dict[str, Any]:
    expired = HTTPException(status.HTTP_401_UNAUTHORIZED, "登入已失效，請重新登入")
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id, password = int(payload["sub"]), payload["password"]
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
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
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "帳號不存在或已停用")
    known = dict(user)
    if password != _mark(known.pop("password_hash") or ""):
        raise expired
    return known


CurrentUser = Annotated[dict[str, Any], Depends(get_current_user)]
