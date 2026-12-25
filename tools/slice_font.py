# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1"]
# ///
"""Cut the 6 MB Swei Gothic font into the slices the site serves.

A browser downloads only the slices holding characters a page shows. The characters the
app itself puts on screen are in one slice, which the page asks for before anything else.
What people type comes from the rest, grouped the way Google Fonts groups Noto Sans TC:
by how often characters appear together on the web.

    uv run tools/slice_font.py          after changing the app's wording: its own slice
    uv run tools/slice_font.py --all    after changing the font: every slice

Each slice is named after its content, so the server lets browsers keep it for good.
The same wording gives the same file wherever this runs: the two libraries that write it
are held at one version above. A newer version may name every slice anew.
"""

import hashlib
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).parent
SOURCE = ROOT / "SweiGothicCJKtc-Regular.woff2"
FRONTEND = ROOT.parent / "frontend"
BACKEND = ROOT.parent / "backend" / "app"
OUTPUT = FRONTEND / "fonts"
STYLES = OUTPUT / "swei-gothic.css"
PAGE = FRONTEND / "index.html"
GROUPS_URL = "https://fonts.googleapis.com/css2?family=Noto+Sans+TC"
# Google only lists the groups for browsers that understand woff2.
BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"

HEADER = "/* Written by tools/slice_font.py. One regular weight serves every weight. */\n\n"
# Where two slices hold a character, a browser takes the one listed last.
INTERFACE = "\n/* The app's own wording. Listed last, so it is used before the slices above. */\n\n"
SLICE = re.compile(r"swei-gothic-\w+\.woff2")
# A line that is all comment, by the kind of file. A comment after code on its line, and a
# docstring, still count as wording. frontend-tests/loading.test.mjs reads the same way.
COMMENT = {
    ".py": re.compile(r"^[ \t]*#.*$", re.MULTILINE),
    ".js": re.compile(r"^[ \t]*(//|/\*|\*([ */]|$)).*$", re.MULTILINE),
    ".html": re.compile(r"^[ \t]*<!--.*$", re.MULTILINE),
}


def unicode_ranges() -> list[str]:
    request = urllib.request.Request(GROUPS_URL, headers={"User-Agent": BROWSER})
    with urllib.request.urlopen(request) as response:
        groups = re.findall(r"unicode-range: ([^;}]+)", response.read().decode())
    if not groups:
        # Going on would leave the interface's slice as the only one.
        raise SystemExit(f"{GROUPS_URL} names no groups. Nothing was changed.")
    return groups


def codepoints(unicode_range: str) -> set[int]:
    found = set()
    for part in unicode_range.replace("U+", "").split(","):
        first, _, last = part.strip().partition("-")
        found.update(range(int(first, 16), int(last or first, 16) + 1))
    return found


def interface_range() -> str:
    """Whatever the app's own files can show: its wording, the server's messages, the demo data."""
    files = [PAGE, FRONTEND / "app.js", *FRONTEND.glob("js/*.js"), *BACKEND.rglob("*.py")]
    sources = (COMMENT[file.suffix].sub("", file.read_text(encoding="utf-8")) for file in files)
    written = {ord(char) for source in sources for char in source}
    shown = {code for code in written if code > 0x7E} | set(range(0x20, 0x7F))
    return ", ".join(f"U+{code:x}" for code in sorted(shown))


def cut(font: Path, unicode_range: str) -> str:
    """Writes the slice of the font for these characters, and returns the rule that loads it."""
    piece = TTFont(font, lazy=True, recalcTimestamp=False)
    wanted = codepoints(unicode_range) & set(piece.getBestCmap())
    if not wanted:
        return ""
    options = Options(flavor="woff2", hinting=False, name_IDs=[0, 1, 2, 3, 4, 6, 13, 14])
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=wanted)
    subsetter.subset(piece)
    # The options name the format for fontTools' own command, which is not what runs here.
    # The font is told itself, or it is written as it was read: not compressed.
    piece.flavor = "woff2"
    target = font.with_name("slice.woff2")
    piece.save(target)

    data = target.read_bytes()
    name = f"swei-gothic-{hashlib.sha256(data).hexdigest()[:12]}.woff2"
    (OUTPUT / name).write_bytes(data)
    print(f"{name}  {len(wanted):>5} characters  {len(data) / 1024:>6.0f} KB")
    return (
        "@font-face {\n"
        '  font-family: "Swei Gothic CJK TC";\n'
        f'  src: url("/fonts/{name}") format("woff2");\n'
        "  font-weight: 100 900;\n"
        "  font-display: swap;\n"
        f"  unicode-range: {unicode_range.strip()};\n"
        "}\n"
    )


def main() -> None:
    with tempfile.TemporaryDirectory() as directory:
        # Uncompressed, the font opens fast enough to be read again for every slice.
        font = Path(directory) / "source.ttf"
        # Saving keeps the font's own date, so the same characters always give the same file.
        source = TTFont(SOURCE, recalcTimestamp=False)
        source.flavor = None
        source.save(font)

        if "--all" in sys.argv:
            rules = [cut(font, unicode_range) for unicode_range in unicode_ranges()]
            others = HEADER + "\n".join(filter(None, rules))
        else:
            others = STYLES.read_text(encoding="utf-8").partition(INTERFACE)[0]
        interface = cut(font, interface_range())

    # Written with the same line ends on every system, so only what changed shows as changed.
    styles = others + INTERFACE + interface
    STYLES.write_text(styles, encoding="utf-8", newline="\n")
    # The page asks for the interface's slice at once, without waiting to find out it needs it.
    page = PAGE.read_text(encoding="utf-8")
    page = SLICE.sub(SLICE.search(interface).group(), page)
    PAGE.write_text(page, encoding="utf-8", newline="\n")
    # The slices the stylesheet no longer names go last, so a run that fails leaves the site
    # as it was.
    for old in OUTPUT.glob("swei-gothic-*.woff2"):
        if old.name not in styles:
            old.unlink()


if __name__ == "__main__":
    main()
