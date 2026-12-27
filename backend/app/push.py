"""Tells phones that there is news, by Web Push (RFC 8030), signed as ours (VAPID, RFC 8292).

A push carries no text: it passes through the browser maker's servers, and what it is about is
nobody's business there. It only wakes the page's service worker, which asks us what to show.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import sqlite3
from base64 import urlsafe_b64decode, urlsafe_b64encode
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException, HTTPSConnection
from time import time
from urllib.parse import urlsplit

from app import taiwan
from app.notifications import remind_of_due_tasks

log = logging.getLogger("cosmomate")
# A browser names the address to push to. We only ever call those who make browsers.
PUSH_SERVICES = (
    "fcm.googleapis.com", ".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com",
)
# A task finished by mistake is taken back within a few seconds, and nobody needs to hear of it.
SETTLE_SECONDS = 8
LOOK_EVERY_SECONDS = 60
GONE = (404, 410)
# How often a push that did not get through is sent before it is given up.
TRIES = 5
SENDERS = 8


def is_push_service(endpoint: str) -> bool:
    # What cannot be written into a request is no address.
    if not re.fullmatch(r"[!-~]+", endpoint):
        return False
    try:
        url = urlsplit(endpoint)
        host = url.hostname or ""
        return url.scheme == "https" and url.port in (None, 443) and any(
            host == name or (name[0] == "." and host.endswith(name)) for name in PUSH_SERVICES
        )
    except ValueError:
        return False


def _text(data: bytes) -> str:
    return urlsafe_b64encode(data).rstrip(b"=").decode()


class Key:
    """Signs what we send. What it takes is only loaded once somebody wants to be told."""

    def __init__(self, secret: str | None = None) -> None:
        from cryptography.hazmat.primitives.asymmetric import ec

        curve = ec.SECP256R1()
        number = secret and int.from_bytes(urlsafe_b64decode(secret + "="))
        self._key = ec.derive_private_key(number, curve) if number else ec.generate_private_key(curve)

    @property
    def secret(self) -> str:
        return _text(self._key.private_numbers().private_value.to_bytes(32))

    @property
    def public(self) -> str:
        """As the browser wants it: the point of the curve, uncompressed."""
        point = self._key.public_key().public_numbers()
        return _text(b"\x04" + point.x.to_bytes(32) + point.y.to_bytes(32))

    def sign(self, endpoint: str) -> str:
        """The Authorization header for that address."""
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

        site = os.environ.get("RAILWAY_PUBLIC_DOMAIN", "localhost")
        claims = {
            "aud": f"https://{urlsplit(endpoint).hostname}",
            "exp": int(time()) + 12 * 3600,
            "sub": f"https://{site}",
        }
        signed = f"{_text(b'{"typ":"JWT","alg":"ES256"}')}.{_text(json.dumps(claims).encode())}"
        r, s = decode_dss_signature(self._key.sign(signed.encode(), ec.ECDSA(hashes.SHA256())))
        return f"vapid t={signed}.{_text(r.to_bytes(32) + s.to_bytes(32))}, k={self.public}"


def the_key(conn: sqlite3.Connection) -> Key:
    """The one key of this database, made when it is first asked for."""
    found = conn.execute("SELECT private_key FROM push_key").fetchone()
    if found:
        return Key(found["private_key"])
    key = Key()
    conn.execute("INSERT INTO push_key (only_one, private_key) VALUES (1, ?)", (key.secret,))
    conn.commit()
    return key


def send(endpoint: str, key: Key) -> int:
    """The status of the answer, or 0 if there was none."""
    url = urlsplit(endpoint)
    connection = HTTPSConnection(url.hostname, timeout=10)
    try:
        path = f"{url.path}?{url.query}" if url.query else url.path
        connection.request(
            "POST", path, headers={"TTL": "86400", "Content-Length": "0", "Authorization": key.sign(endpoint)}
        )
        return connection.getresponse().status
    except (OSError, HTTPException, ValueError):
        # One that fails must not keep the others from being told.
        return 0
    finally:
        connection.close()


class News:
    """Watches for notifications that settle from now on, whoever made them, and tells phones of them."""

    def __init__(self, conn: sqlite3.Connection, settle: int = SETTLE_SECONDS) -> None:
        self._conn, self._settle = conn, settle
        self._told = self._newest()
        # Where a push did not get through: what was told there before, and how often it was tried.
        self._missed: dict[str, tuple[int, int]] = {}
        self._changed = asyncio.Event()
        # Threads of their own: a push service that does not answer must not keep logins waiting.
        self._senders = ThreadPoolExecutor(SENDERS, "push")

    def _newest(self) -> int:
        """The latest notification that has settled."""
        return self._conn.execute(
            """
            SELECT COALESCE(MAX(notification_id), 0) FROM notifications
            WHERE created_at <= datetime('now', ?)
            """,
            (f"-{self._settle} seconds",),
        ).fetchone()[0]

    def look(self) -> None:
        """Something changed, so there may be news."""
        self._changed.set()

    async def tell_phones(self) -> None:
        while True:
            try:
                await asyncio.wait_for(self._changed.wait(), LOOK_EVERY_SECONDS)
                # Cleared first: what changes while this one settles has yet to settle itself.
                self._changed.clear()
                await asyncio.sleep(self._settle)
            except TimeoutError:
                pass
            try:
                await self.tell()
            except Exception:
                self._conn.rollback()
                log.exception("Phones could not be told of news")

    async def tell(self) -> None:
        conn = self._conn
        if remind_of_due_tasks(conn, taiwan.now()):
            self.look()
        conn.commit()
        told, self._told = self._told, self._newest()
        since = {endpoint: before for endpoint, (before, _) in self._missed.items()}
        waiting = [
            row["endpoint"]
            for row in conn.execute(
                """
                SELECT s.endpoint, MAX(n.notification_id) AS newest
                FROM notifications n
                JOIN push_subscriptions s ON s.user_id = n.user_id
                JOIN users u ON u.user_id = n.user_id AND u.is_active = 1
                WHERE n.notification_id > ? AND n.notification_id <= ? AND n.is_read = 0
                GROUP BY s.endpoint
                """,
                (min([told, *since.values()]), self._told),
            )
            if row["newest"] > since.get(row["endpoint"], told)
        ]
        missed, self._missed = self._missed, {}
        if not waiting:
            return
        key = the_key(conn)
        loop = asyncio.get_running_loop()
        answers = await asyncio.gather(
            *(loop.run_in_executor(self._senders, send, to, key) for to in waiting)
        )
        for endpoint, status in zip(waiting, answers):
            if status in GONE:
                conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (endpoint,))
            elif not 200 <= status < 300:
                log.warning("%s answered a push with %s", urlsplit(endpoint).hostname, status)
                before, tries = missed.get(endpoint, (told, 0))
                if tries + 1 < TRIES:
                    self._missed[endpoint] = (before, tries + 1)
        conn.commit()
