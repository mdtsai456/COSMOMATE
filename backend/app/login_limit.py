"""Slows down guessing a password: each username gets a few tries at a time."""

from __future__ import annotations

from threading import Lock
from time import monotonic

TRIES = 10
WINDOW_SECONDS = 300

_lock = Lock()
_tries: dict[str, list[float]] = {}


def may_try(username: str) -> bool:
    """Counts a try. It counts before the password is checked, so tries at once do not slip by."""
    now = monotonic()
    with _lock:
        for name in [name for name, times in _tries.items() if times[-1] <= now - WINDOW_SECONDS]:
            del _tries[name]
        recent = [time for time in _tries.get(username, []) if time > now - WINDOW_SECONDS]
        if len(recent) >= TRIES:
            return False
        _tries[username] = [*recent, now]
        return True


def forget(username: str) -> None:
    """The password was right, so what was tried before no longer counts."""
    with _lock:
        _tries.pop(username, None)
