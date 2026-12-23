from __future__ import annotations

import asyncio
import mimetypes
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, closing, suppress
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from app.db import get_connection, init_db
from app.routers import admin, assignments, auth, cases, moods, notifications, tasks, watch
from app.seed import seed_demo_data
from app.sqlite_backup import daily_backups

FRONTEND_DIR = Path(__file__).parents[2] / "frontend"

# Python 3.12 does not know these two.
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")


class RevalidatedFiles(StaticFiles):
    """Browsers keep each file but ask whether it changed, so a deploy never mixes versions."""

    def file_response(self, *args, **kwargs) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    with closing(get_connection()) as conn:
        seed_demo_data(conn)

    if not os.environ.get("SQLITE_BACKUP_BUCKET"):
        yield
        return
    backups = asyncio.create_task(daily_backups())
    yield
    backups.cancel()
    with suppress(asyncio.CancelledError):
        await backups


app = FastAPI(title="Perfect Co-parenting API", lifespan=lifespan)
for module in (auth, admin, cases, moods, assignments, tasks, notifications, watch):
    app.include_router(module.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/app")
def redirect_old_address() -> RedirectResponse:
    return RedirectResponse("/")


app.mount("/", RevalidatedFiles(directory=FRONTEND_DIR, html=True))
