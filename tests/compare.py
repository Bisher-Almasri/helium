#!/usr/bin/env python3
"""Checks that two Helium compilers agree on every .he file in the project.

    python3 tests/compare.py build/hlc build/helium

For each file, both have to print the same tokens, tree and types, or fail with the same error. This
doesn't look at the programs they generate, which may use different IR: tests/run.py checks those.
"""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = ["tests", "std", "examples", "compiler", "src/helium"]
STAGES = ["tokens", "tree", "types"]


def dump(compiler, stage, path):
    result = subprocess.run(
        [compiler, "--dump", stage, path.name],
        cwd=path.parent,
        env=os.environ | {"HELIUM_HOME": str(ROOT)},
        capture_output=True,
        timeout=60,
    )
    return result.returncode, result.stdout, result.stderr


def first_difference(a, b):
    if a[0] != b[0]:
        return f"exit codes {a[0]} and {b[0]}\n    {(a[2] or b[2]).decode(errors='replace')}"
    for one, two in ((a[1], b[1]), (a[2], b[2])):
        for line, (x, y) in enumerate(zip(one.splitlines() + [b""], two.splitlines() + [b""]), 1):
            if x != y:
                return f"line {line}\n    {x.decode(errors='replace')}\n    {y.decode(errors='replace')}"
    return None if a == b else "different lengths"


def compare(compilers, stage, path):
    return first_difference(*(dump(compiler, stage, path) for compiler in compilers))


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    compilers = [str(Path(arg).resolve()) for arg in sys.argv[1:]]
    paths = sorted(path for folder in FOLDERS for path in (ROOT / folder).rglob("*.he"))
    jobs = [(stage, path) for path in paths for stage in STAGES]

    with ThreadPoolExecutor() as pool:
        results = list(pool.map(lambda job: compare(compilers, *job), jobs))

    failed = 0
    for (stage, path), problem in zip(jobs, results):
        if problem is not None:
            failed += 1
            print(f"DIFFERENT {stage} of {path.relative_to(ROOT)}: {problem}")
    print(f"{len(jobs) - failed} of {len(jobs)} dumps are the same")
    sys.exit(1 if failed or not jobs else 0)


if __name__ == "__main__":
    main()
