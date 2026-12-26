"""The page and its files, as `npm run build` left them in frontend/dist."""

from __future__ import annotations

import hashlib
import re
from base64 import b64encode
from pathlib import Path

from app.web import HTTPError, Request, Response

SITE = Path(__file__).parents[2] / "frontend" / "dist"

_KINDS = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".webmanifest": "application/manifest+json",
}
_PATH = re.compile(r"/[A-Za-z0-9._/-]*")
_INLINE_SCRIPT = re.compile(rb"<script>(.*?)</script>", re.DOTALL)


def _policy(page: bytes) -> str:
    """The page loads nothing from other sites, and runs no script it did not ship."""
    scripts = " ".join(
        f"'sha256-{b64encode(hashlib.sha256(script).digest()).decode()}'"
        for script in _INLINE_SCRIPT.findall(page)
    )
    return (
        f"default-src 'self'; script-src 'self' {scripts}; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; "
        "frame-ancestors 'none'"
    )


class Site:
    """Keeps each file once it was asked for, until the file changes. All of them are small."""

    def __init__(self, folder: Path = SITE) -> None:
        self._folder = folder.resolve()
        self._kept: dict[str, tuple[int, bytes, dict[str, str]]] = {}

    def _read(self, name: str) -> tuple[bytes, dict[str, str]] | None:
        file = self._folder / name
        try:
            changed = file.stat().st_mtime_ns
            kept = self._kept.get(name)
            if kept and kept[0] == changed:
                return kept[1], kept[2]
            if not file.resolve().is_relative_to(self._folder):
                return None
            data = file.read_bytes()
        except (OSError, ValueError):
            return None
        # Compressed copies lie beside the file. They are told apart by their own tags.
        plain = file.with_suffix("") if file.suffix in (".br", ".gz") else file
        # A file in a folder named after the content of its files never changes.
        lasting = re.match(r"img/[0-9a-f]{8}/", name)
        headers = {
            "etag": f'"{hashlib.sha256(data).hexdigest()[:20]}"',
            "cache-control": "public, max-age=31536000, immutable" if lasting else "no-cache",
            "x-content-type-options": "nosniff",
            "referrer-policy": "same-origin",
        }
        if plain != file:
            headers["content-encoding"] = file.suffix[1:].replace("gz", "gzip")
        if plain.suffix == ".html":
            headers["content-security-policy"] = _policy(plain.read_bytes())
        headers["content-type"] = _KINDS.get(plain.suffix, "application/octet-stream")
        self._kept[name] = (changed, data, headers)
        return data, headers

    def _current_picture(self, path: str) -> tuple[bytes, dict[str, str]] | None:
        """A picture by an earlier address, for pages that were open before the last deploy."""
        asked = re.fullmatch(r"/img/(?:[0-9a-f]{8}/)?([A-Za-z0-9._-]+)", path)
        if asked is None:
            return None
        for folder in self._folder.glob("img/" + "[0-9a-f]" * 8):
            if found := self._read(f"img/{folder.name}/{asked[1]}"):
                data, headers = found
                return data, {**headers, "cache-control": "no-cache"}
        return None

    def answer(self, request: Request) -> Response:
        if request.method not in ("GET", "HEAD"):
            raise HTTPError(405, "Method Not Allowed", {"allow": "GET, HEAD"})
        path = request.path
        if not _PATH.fullmatch(path) or ".." in path or "//" in path:
            raise HTTPError(404, "Not Found")
        name = path[1:] or "index.html"
        found = self._read(name) or self._current_picture(path)
        if found is None:
            raise HTTPError(404, "Not Found")
        if name.endswith((".html", ".js")):
            accepted = request.headers.get("accept-encoding", "")
            for coding, suffix in (("br", ".br"), ("gzip", ".gz")):
                if coding in accepted and (packed := self._read(name + suffix)):
                    found = packed
                    break
        data, headers = found
        if name.endswith((".html", ".js")):
            headers = {**headers, "vary": "accept-encoding"}
        if headers["etag"] in request.headers.get("if-none-match", ""):
            return Response(status=304, headers={k: v for k, v in headers.items() if k != "content-type"})
        return Response(data, headers=headers)
