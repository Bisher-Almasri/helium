#!/usr/bin/env python3
"""Compiles and runs every .he file under tests/, and checks what happens.

    python3 tests/run.py build/hlc [filter]

Each test says what it expects in comments:

    //! out: hello          one line of output (repeat for more lines)
    //! exit: 3             the exit code (0 if left out)
    //! err: oops           one line on stderr (repeat for more lines)
    //! args: a b           arguments to run the program with
    //! in: hello           one line of input (repeat for more lines)
    //! error: 4:7: message the compiler must reject the file with this error at line 4, column 7
                            (or `file.he:4:7: message`, if the error is in another file)

A test passes only if its output matches exactly and compiling it prints no warnings.

A test is compiled as program.he in an empty directory, next to a copy of the `lib` directory beside
it, if there is one. Files in `lib` aren't tests themselves.
"""

import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TESTS = Path(__file__).resolve().parent
TIMEOUT = 60

# Too big to keep as files
GENERATED = {
    "generated/20000_assignments": "//! exit: 7\nlet x: int = 0\n" + "x = 1 + 2\n" * 20000 + "exit(x + 4)\n",
}


class Test:
    def __init__(self, source, directory=None):
        self.source = source
        self.directory = directory
        self.out, self.err, self.code, self.args, self.input, self.error = "", "", 0, [], "", None
        for line in source.splitlines():
            if not line.startswith("//! "):
                continue
            key, _, value = line[4:].partition(":")
            value = value.removeprefix(" ")
            if key == "out":
                self.out += value + "\n"
            elif key == "err":
                self.err += value + "\n"
            elif key == "exit":
                self.code = int(value)
            elif key == "args":
                self.args = value.split()
            elif key == "in":
                self.input += value + "\n"
            elif key == "error":
                self.error = value if re.match(r"\S+\.he:", value) else f"program.he:{value}"
            else:
                raise ValueError(f"unknown expectation: {line}")


def run(command, cwd, stdin=""):
    return subprocess.run(command, cwd=cwd, input=stdin, capture_output=True, text=True, timeout=TIMEOUT)


def check(hlc, test):
    """Returns what went wrong, or None if the test passed."""
    with tempfile.TemporaryDirectory() as directory:
        Path(directory, "program.he").write_text(test.source)
        if test.directory and Path(test.directory, "lib").is_dir():
            shutil.copytree(Path(test.directory, "lib"), Path(directory, "lib"))
        try:
            compiled = run([hlc, "program.he"], directory)
            if test.error is not None:
                # The location is checked too. A crash has no message, so it can't pass.
                file, line, col, message = test.error.split(":", 3)
                want = f"{file}:{line}:{col}: error:{message}\n"
                if compiled.returncode != 1 or compiled.stderr != want:
                    return f"expected error: {want}got ({compiled.returncode}): {compiled.stderr}"
                return None
            if compiled.returncode != 0 or compiled.stderr:
                return f"compiler returned {compiled.returncode}:\n{compiled.stderr}"

            ran = run([str(Path(directory, "program")), *test.args], directory, test.input)
        except subprocess.TimeoutExpired as timeout:
            return f"timed out: {timeout.cmd}"

    if ran.stdout != test.out:
        return f"expected output:\n{test.out}got:\n{ran.stdout}"
    if ran.stderr != test.err:
        return f"expected on stderr:\n{test.err}got:\n{ran.stderr}"
    if ran.returncode != test.code:
        return f"expected exit code {test.code}, got {ran.returncode}"
    return None


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    hlc = str(Path(sys.argv[1]).resolve())
    name_filter = sys.argv[2] if len(sys.argv) == 3 else ""

    tests = {
        str(path.relative_to(TESTS).with_suffix("")): Test(path.read_text(), path.parent)
        for path in TESTS.rglob("*.he")
        if path.parent.name != "lib"
    }
    tests |= {name: Test(source) for name, source in GENERATED.items()}

    # main.he lists its expected output in a comment at the end instead.
    test = Test((TESTS.parent / "src/helium/main.he").read_text())
    listed = test.source.rpartition("// expected output")[2]
    test.out = "".join(line.strip()[3:] + "\n" for line in listed.splitlines() if line.strip().startswith(">> "))
    test.code = 3
    tests["src/helium/main"] = test

    # The example reads real files, so check it against one with known contents.
    test = Test((TESTS.parent / "examples/wc.he").read_text(), TESTS / "modules")
    test.args = ["lib/words.txt", "lib/missing.txt"]
    test.out, test.err, test.code = "3 7 41 lib/words.txt\n", "wc: can't read lib/missing.txt\n", 1
    tests["examples/wc"] = test

    test = Test((TESTS.parent / "examples/top_words.he").read_text())
    test.args, test.input = ["--count", "3"], "b a c\nA d c B a\n"
    test.out = "a  3\nb  2\nc  2\n"
    tests["examples/top_words"] = test

    names = sorted(name for name in tests if name_filter in name)
    with ThreadPoolExecutor() as pool:
        problems = list(pool.map(lambda name: check(hlc, tests[name]), names))

    failed = 0
    for name, problem in zip(names, problems):
        if problem is not None:
            failed += 1
            print(f"FAIL {name}\n    " + problem.rstrip().replace("\n", "\n    "))
    print(f"{len(names) - failed} of {len(names)} tests passed")
    sys.exit(1 if failed or not names else 0)


if __name__ == "__main__":
    main()
