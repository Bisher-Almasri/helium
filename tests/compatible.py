#!/usr/bin/env python3
"""Checks that the library still has everything that docs/compatibility.md promises.

    python3 tests/compatible.py            fails if something in tests/compatible/std.txt is gone or different
    python3 tests/compatible.py --add      adds what is new in the library to that file, for a release

It reads the pages in docs/std, and tests/cli.py checks that those are up to date.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROMISED = ROOT / "tests/compatible/std.txt"


def library():
    """Every declaration in the library, on one line and without comments"""
    found = []
    for page in sorted((ROOT / "docs/std").glob("*.md")):
        if page.name == "README.md":
            continue
        for block in re.findall(r"^#+ `[^`]+`\n\n```he\n(.*?)^```$", page.read_text(), re.MULTILINE | re.DOTALL):
            lines = [re.sub(r"\s*//.*", "", line).strip() for line in block.splitlines()]
            found.append(f"{page.stem}: " + " ".join(line for line in lines if line))
    return found


def main():
    if len(sys.argv) > 2 or (len(sys.argv) == 2 and sys.argv[1] != "--add"):
        sys.exit(__doc__)
    promised = PROMISED.read_text().splitlines() if PROMISED.exists() else []
    found = library()
    missing = [line for line in promised if line not in found]
    for line in missing:
        print(f"GONE OR DIFFERENT {line}")
    if missing or not found:
        sys.exit(1)
    if len(sys.argv) == 2:
        PROMISED.write_text("".join(line + "\n" for line in sorted(found)))
        print(f"{len(found) - len(promised)} added")
    else:
        print(f"the library has all {len(promised)} things that it promised")


if __name__ == "__main__":
    main()
