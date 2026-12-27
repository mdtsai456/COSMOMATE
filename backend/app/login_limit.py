"""Slows down guessing a password: each username gets a few tries at a time."""

from __future__ import annotations

from time import monotonic

from app.web import HTTPError

TRIES = 10
WINDOW_SECONDS = 300

_tries: dict[str, list[float]] = {}


def count_try(username: str) -> None:
    """Counts a try, or refuses it. It counts before the password is checked, so tries at once do
    not slip by."""
    now = monotonic()
    for name in [name for name, times in _tries.items() if times[-1] <= now - WINDOW_SECONDS]:
        del _tries[name]
    recent = [time for time in _tries.get(username, []) if time > now - WINDOW_SECONDS]
    if len(recent) >= TRIES:
        raise HTTPError(429, "嘗試次數太多，請幾分鐘後再試")
    _tries[username] = [*recent, now]


def forget(username: str) -> None:
    """The password was right, so what was tried before no longer counts."""
    _tries.pop(username, None)
