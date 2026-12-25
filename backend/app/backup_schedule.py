"""When the daily backup runs. The backup itself is a process of its own: what it needs to reach the
bucket takes more memory than all of the server, and is given back as soon as it is done."""

from __future__ import annotations

import asyncio
import logging
import sys
from contextlib import suppress
from datetime import datetime, timedelta

from app.taiwan import TAIWAN_TIME

log = logging.getLogger("cosmomate")


def latest_run(now: datetime) -> datetime:
    now = now.astimezone(TAIWAN_TIME)
    scheduled = now.replace(hour=3, minute=0, second=0, microsecond=0)
    return scheduled if now >= scheduled else scheduled - timedelta(days=1)


async def run_backup(scheduled: datetime) -> bool:
    """Whether the backup of that day was made and could be restored. It logs why not."""
    # Started like this process, so it finds its modules compiled.
    flags = ["-" + "O" * sys.flags.optimize] if sys.flags.optimize else []
    command = (sys.executable, *flags, "-m", "app.sqlite_backup", scheduled.date().isoformat())
    process = await asyncio.create_subprocess_exec(*command)
    try:
        return await process.wait() == 0
    except asyncio.CancelledError:
        with suppress(ProcessLookupError):
            process.terminate()
        await process.wait()
        raise


async def daily_backups() -> None:
    while True:
        scheduled = latest_run(datetime.now(TAIWAN_TIME))
        try:
            done = await run_backup(scheduled)
        except OSError:
            log.exception("SQLite backup could not be started")
            done = False
        if not done:
            log.error("SQLite backup failed; retrying in five minutes")
            await asyncio.sleep(300)
            continue
        next_run = scheduled + timedelta(days=1)
        log.info("Next SQLite backup: %s", next_run.isoformat())
        await asyncio.sleep(max(0, (next_run - datetime.now(TAIWAN_TIME)).total_seconds()))
