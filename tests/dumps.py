#!/usr/bin/env python3
"""Checks what each stage of the compiler makes of the programs in tests/.

    python3 tests/dumps.py [compiler]            the compiler is build/helium if left out
    python3 tests/dumps.py --update [compiler]   writes the expected dumps again

`--dump` shows the tokens, tree and types of a program. The expected ones are in tests/dumps/. If you
change the compiler on purpose, update them, and read through the difference before you commit it.

Tests that use the standard library are left out, since their dumps would change along with it.
"""

import difflib
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TESTS = Path(__file__).resolve().parent
EXPECTED = TESTS / "dumps"
STAGES = ["tokens", "tree", "types"]


def dump(compiler, path):
    text = ""
    for stage in STAGES:
        result = subprocess.run(
            [compiler, "--dump", stage, path.name],
            cwd=path.parent,
            env=os.environ | {"HELIUM_HOME": str(TESTS.parent)},
            capture_output=True,
            timeout=60,
        )
        if result.returncode not in (0, 1):
            return f"the compiler crashed: {result.returncode}\n"
        output = (result.stdout + result.stderr).decode(errors="backslashreplace")
        text += f"=== {stage}\n{output}"
    return text


def main():
    args = sys.argv[1:]
    update = "--update" in args
    if update:
        args.remove("--update")
    if len(args) > 1:
        sys.exit(__doc__)
    compiler = str(Path(args[0] if args else TESTS.parent / "build/helium").resolve())

    paths = sorted(path for path in TESTS.rglob("*.he") if not re.search(r"^use <", path.read_text(), re.M))
    with ThreadPoolExecutor() as pool:
        dumps = list(pool.map(lambda path: dump(compiler, path), paths))

    expected_files = {EXPECTED / path.relative_to(TESTS).with_suffix(".txt"): text for path, text in zip(paths, dumps)}
    old_files = set(EXPECTED.rglob("*.txt"))
    if update:
        for file in old_files - set(expected_files):
            file.unlink()
        for file, text in expected_files.items():
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text)
        print(f"wrote {len(expected_files)} dumps")
        return

    failed = 0
    for file, text in expected_files.items():
        want = file.read_text() if file.exists() else ""
        if text != want:
            failed += 1
            print(f"DIFFERENT {file.relative_to(EXPECTED)}")
            lines = difflib.unified_diff(want.splitlines(), text.splitlines(), "expected", "found", lineterm="", n=1)
            print("\n".join(list(lines)[:15]))
    for file in sorted(old_files - set(expected_files)):
        failed += 1
        print(f"UNUSED {file.relative_to(EXPECTED)}")
    print(f"{len(expected_files) - failed} of {len(expected_files)} dumps are as expected")
    sys.exit(1 if failed or not expected_files else 0)


if __name__ == "__main__":
    main()
