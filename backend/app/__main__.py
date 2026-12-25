"""python -m app: serves the site on $PORT until it is told to stop."""

from __future__ import annotations

import sys

# Railway's proxy speaks TLS, and the backup is another process. Left out, asyncio does without it,
# and OpenSSL's part of it is never loaded.
sys.modules["ssl"] = None  # type: ignore[assignment]

import asyncio  # noqa: E402
import gc
import logging
import os
import signal

from app.main import app

log = logging.getLogger("cosmomate")


async def serve() -> None:
    port = await app.start(os.environ.get("HOST", "127.0.0.1"), int(os.environ.get("PORT", "8000")))
    # What was loaded to start stays for good, so the collector need not look at it again.
    gc.collect()
    gc.freeze()
    log.info("Listening on http://127.0.0.1:%s", port)

    told_to_stop = asyncio.Event()
    for number in (signal.SIGINT, signal.SIGTERM):
        try:
            asyncio.get_running_loop().add_signal_handler(number, told_to_stop.set)
        except NotImplementedError:  # Windows, where Ctrl+C ends the program by itself.
            pass
    await told_to_stop.wait()
    log.info("Stopping")
    await app.stop()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    try:
        import uvloop
    except ImportError:  # Windows has none.
        asyncio.run(serve())
    else:
        uvloop.run(serve())


main()
