#!/usr/bin/env python3
"""Check X post lengths in launch/POSTS.md (and VIDEO_SCRIPT.md has none).

Counts like X's weighted length: code points in Latin/general-punctuation ranges
weigh 1, everything else (emoji, CJK, arrows, bullets) weighs 2; URLs and
{PLACEHOLDER} links weigh 23. Flags posts >= 280 and posts with [PENDING / [VERIFY.
Usage: python3 launch/check_posts.py [path]
"""
import re
import sys
from pathlib import Path

LIGHT = [(0, 4351), (8192, 8205), (8208, 8223), (8242, 8247)]
LINK = re.compile(r"(https?://\S+|\{(?:SITE|DOCS|VIDEO|REPO|TX|THREAD_LINK)\}\S*)")


def weight(text: str) -> int:
    n = 0
    text = LINK.sub(lambda m: "\x00", text)
    for ch in text:
        if ch == "\x00":
            n += 23
            continue
        cp = ord(ch)
        if 0xFE00 <= cp <= 0xFE0F or cp == 0x200D:  # variation selectors / ZWJ
            continue
        n += 1 if any(a <= cp <= b for a, b in LIGHT) else 2
    return n


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("POSTS.md")
    src = path.read_text()
    blocks = re.findall(r"```x\n(.*?)\n```", src, flags=re.S)
    bad = 0
    for i, b in enumerate(blocks, 1):
        text = b.replace("{N}", "10").replace("{HANDLE}", "@cubra_markets")
        w = weight(text)
        flag = ""
        if w >= 280:
            flag = "  <-- TOO LONG"
            bad += 1
        if "[PENDING" in b or "[VERIFY" in b:
            flag += "  (placeholder: recount after rewrite)"
        first = b.strip().splitlines()[0][:60]
        print(f"{i:3d} {w:4d}  {first}{flag}")
    print(f"\n{len(blocks)} X posts checked, {bad} too long.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
