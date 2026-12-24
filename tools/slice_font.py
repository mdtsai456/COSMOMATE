# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools", "brotli"]
# ///
"""Cut the 6 MB Swei Gothic font into the slices the site serves.

A browser downloads only the slices holding characters a page shows, so a visit costs a
few hundred kilobytes instead of the whole font. The characters are grouped the way
Google Fonts groups them for Noto Sans TC: by how often they appear together on the web.

    uv run tools/slice_font.py

Each slice is named after its content, so the server lets browsers keep it for good.
"""

import hashlib
import re
import tempfile
import urllib.request
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).parent
SOURCE = ROOT / "SweiGothicCJKtc-Regular.woff2"
OUTPUT = ROOT.parent / "frontend" / "fonts"
GROUPS_URL = "https://fonts.googleapis.com/css2?family=Noto+Sans+TC"
# Google only lists the groups for browsers that understand woff2.
BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"


def unicode_ranges() -> list[str]:
    request = urllib.request.Request(GROUPS_URL, headers={"User-Agent": BROWSER})
    with urllib.request.urlopen(request) as response:
        return re.findall(r"unicode-range: ([^;}]+)", response.read().decode())


def codepoints(unicode_range: str) -> set[int]:
    found = set()
    for part in unicode_range.replace("U+", "").split(","):
        first, _, last = part.strip().partition("-")
        found.update(range(int(first, 16), int(last or first, 16) + 1))
    return found


def main() -> None:
    for old in OUTPUT.glob("swei-gothic*"):
        old.unlink()

    rules = []
    with tempfile.TemporaryDirectory() as directory:
        # Uncompressed, the font opens fast enough to be read again for every slice.
        unpacked = Path(directory) / "source.ttf"
        font = TTFont(SOURCE)
        covered = set(font.getBestCmap())
        font.flavor = None
        font.save(unpacked)

        for unicode_range in unicode_ranges():
            wanted = codepoints(unicode_range) & covered
            if not wanted:
                continue
            options = Options(flavor="woff2", hinting=False, name_IDs=[0, 1, 2, 3, 4, 6, 13, 14])
            piece = TTFont(unpacked, lazy=True)
            subsetter = Subsetter(options)
            subsetter.populate(unicodes=wanted)
            subsetter.subset(piece)
            target = Path(directory) / "slice.woff2"
            piece.save(target)

            data = target.read_bytes()
            name = f"swei-gothic-{hashlib.sha256(data).hexdigest()[:12]}.woff2"
            (OUTPUT / name).write_bytes(data)
            rules.append(
                "@font-face {\n"
                '  font-family: "Swei Gothic CJK TC";\n'
                f'  src: url("/fonts/{name}") format("woff2");\n'
                "  font-weight: 100 900;\n"
                "  font-display: swap;\n"
                f"  unicode-range: {unicode_range.strip()};\n"
                "}\n"
            )
            print(f"{name}  {len(wanted):>5} characters  {len(data) / 1024:>6.0f} KB")

    header = "/* Written by tools/slice_font.py. One regular weight serves every weight. */\n\n"
    (OUTPUT / "swei-gothic.css").write_text(header + "\n".join(rules), encoding="utf-8")


if __name__ == "__main__":
    main()
