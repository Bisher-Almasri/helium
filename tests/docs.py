#!/usr/bin/env python3
"""Runs the examples in docs/reference.md, docs/tutorial.md and website/index.html, and compares what they show.

    python3 tests/docs.py [compiler]     the compiler is build/helium if left out

What a block of code is follows from the first line of its fence:

    ```he          a program, which has to end with exit code 0
    ```he fails    one that stops with an error while it runs
    ```he error    one that the compiler has to reject
    ```he test     one whose tests have to pass
    ```he part     not a whole program, so nothing checks it
    ```output      what the block before it writes, with the errors after the output

If a program starts with a comment like `// shapes.he`, that is its name, and the ones after it in the same document
can use it. The others are called example.he. In HTML, a program is a <pre class="he" data-kind="he">.
"""

import html
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FENCE = re.compile(r"^```(.*?)\n(.*?)^```$", re.MULTILINE | re.DOTALL)
PRE = re.compile(r'<pre class="(?:he" data-kind=")?([^"]+)">(.*?)</pre>', re.DOTALL)
KINDS = {"he": ("run", 0), "he fails": ("run", 1), "he error": ("run", 1), "he test": ("test", 0)}


def check(compiler, kind, code, files, expected):
    """Returns what went wrong, or None."""
    action, exit_code = KINDS[kind]
    with tempfile.TemporaryDirectory() as directory:
        for name, text in files.items():
            Path(directory, name).write_text(text)
        name = re.match(r"// (\w+\.he)\n", code)
        name = name[1] if name else "example.he"
        Path(directory, name).write_text(code)
        result = subprocess.run([compiler, action, name], cwd=directory, input="", capture_output=True, text=True, timeout=60)
        was_rejected = subprocess.run([compiler, "check", name], cwd=directory, capture_output=True, timeout=60).returncode != 0
        formatted = subprocess.run([compiler, "fmt", name], cwd=directory, capture_output=True, text=True, timeout=60)
    output = result.stdout + result.stderr
    if result.returncode != exit_code or was_rejected != (kind == "he error"):
        return f"exit code {result.returncode}:\n{output}"
    if expected is not None and output.rstrip() != expected.rstrip():
        return f"expected:\n{expected}got:\n{output}"
    if formatted.stdout:
        return "it doesn't have the layout that `helium fmt` makes"
    return None


def main():
    compiler = str(Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/helium").resolve())
    jobs = []
    for path in (ROOT / "docs/reference.md", ROOT / "docs/tutorial.md", ROOT / "website/index.html"):
        text = path.read_text()
        files = {}
        is_html = path.suffix == ".html"
        blocks = []
        for match in (PRE if is_html else FENCE).finditer(text):
            code = html.unescape(match[2]) + "\n" if is_html else match[2]
            blocks.append((match[1], code, text.count("\n", 0, match.start()) + 1))
        for i, (kind, code, line) in enumerate(blocks):
            place = f"{path.relative_to(ROOT)}:{line}"
            if kind.startswith("he") and kind not in KINDS and kind != "he part":
                sys.exit(f"{place}: there is no kind of block called `{kind}`")
            if kind not in KINDS:
                continue
            expected = blocks[i + 1][1] if i + 1 < len(blocks) and blocks[i + 1][0] == "output" else None
            jobs.append((place, (compiler, kind, code, dict(files), expected)))
            name = re.match(r"// (\w+\.he)\n", code)
            if name:
                files[name[1]] = code

    with ThreadPoolExecutor() as pool:
        problems = list(pool.map(lambda job: check(*job[1]), jobs))
    for (place, _), problem in zip(jobs, problems):
        if problem is not None:
            print(f"FAIL {place}\n    " + problem.rstrip().replace("\n", "\n    "))
    failed = sum(problem is not None for problem in problems)
    print(f"{len(jobs) - failed} of {len(jobs)} examples work")
    sys.exit(1 if failed or not jobs else 0)


if __name__ == "__main__":
    main()
