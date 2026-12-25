from __future__ import annotations

import asyncio
import mimetypes
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, closing, suppress
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware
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


# The page loads nothing from other sites, and runs no script it did not ship.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
)


class SiteFiles(StaticFiles):
    """Browsers keep each file but ask whether it changed, so a deploy never mixes versions.

    Font slices are named after their content, so those are kept without asking.
    """

    def file_response(self, full_path, *args, **kwargs) -> Response:
        response = super().file_response(full_path, *args, **kwargs)
        named_by_content = Path(full_path).suffix == ".woff2"
        response.headers["Cache-Control"] = (
            "public, max-age=31536000, immutable" if named_by_content else "no-cache"
        )
        response.headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    # The demo accounts share a published password, so they are only made where asked for.
    if os.environ.get("DEMO_DATA") == "1":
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
# Scripts, styles and task lists shrink to a fraction; images and fonts are left as they are.
app.add_middleware(GZipMiddleware, minimum_size=1024)
for module in (auth, admin, cases, moods, assignments, tasks, notifications, watch):
    app.include_router(module.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/app")
def redirect_old_address() -> RedirectResponse:
    return RedirectResponse("/")


app.mount("/", SiteFiles(directory=FRONTEND_DIR, html=True))
