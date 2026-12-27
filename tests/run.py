#!/usr/bin/env python3
"""Compiles and runs every .he file under tests/, and checks what happens.

    python3 tests/run.py [compiler] [filter]     the compiler is build/helium if left out

Each test says what it expects in comments:

    //! out: hello          one line of output (repeat for more lines)
    //! exit: 3             the exit code (0 if left out)
    //! err: oops           one line on stderr (repeat for more lines)
    //! args: a b           arguments to run the program with
    //! in: hello           one line of input (repeat for more lines)
    //! error: 4:7: message the compiler must reject the file with this error at line 4, column 7
                            (or `file.he:4:7: message`, if the error is in another file).
                            Repeat it for more errors, in the order they are shown
    //! warning: 4:7: message   the same for a warning, but the program still has to run
    //! shown:   2 | x      a line below an error, which shows the source. Either list all of them, or none

A test passes only if its output matches exactly and compiling it prints only the warnings that are listed.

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



def doubled(first, step, count):
    """Lines in which each one uses the line before it twice"""
    return first + "".join(step.format(i=i, last=i - 1) + "\n" for i in range(1, count))


TOO_DEEP = "this is nested more than 500 levels deep; split it up"

# Too big to keep as files
GENERATED = {
    "generated/20000_assignments": "//! exit: 7\nlet x: int = 0\n" + "x = 1 + 2\n" * 20000 + "exit(x + 4)\n",

    # The compiler has to reject what it can't handle, instead of running out of memory.
    "generated/deep": "//! exit: 3\nlet x = " + "(" * 400 + "3" + ")" * 400 + "\n" + "if (true) {" * 400 + "exit(x)" + "}" * 400 + "\n",
    "generated/long_sum": "//! exit: 144\n" + "exit(" + " + ".join(["1"] * 400) + ")\n",
    "generated/deep_parentheses": f"//! error: 2:508: {TOO_DEEP}\nlet x = " + "(" * 100000 + "\n",
    "generated/deep_blocks": f"//! error: 501:5: {TOO_DEEP}\n" + "if (true) {\n" * 1000 + "}\n" * 1000,
    "generated/deep_type": f"//! error: 2:2503: {TOO_DEEP}\nlet x: " + "list<" * 100000 + "\n",
    "generated/deep_sum": f"//! error: 2:2007: {TOO_DEEP}\nlet x = " + "1 + " * 100000 + "1\n",
    "generated/deep_strings": "//! out: 1\nprintln(" + '"{' * 50 + "1" + '}"' * 50 + ")\n",
    "generated/deeper_strings": "//! error: 2:10: there are more than 50 strings inside of each other here\nlet x = " + '"{' * 51 + "1" + '}"' * 51 + "\n",
    "generated/long_constant": "//! error: 19:17: the text of this constant is too long, with more than 1000000 bytes\n" + doubled('const S0 = "abcdefgh"\n', "const S{i} = S{last} + S{last}", 40),
    "generated/long_type": "//! error: 8:10: the type of this is too long, with more than 100 names in it\n" + doubled("struct P<A, B> { a: A, b: B }\nlet x0 = P { a: 1, b: 2 }\n", "let x{i} = P {{ a: x{last}, b: x{last} }}", 7),
}


class Test:
    def __init__(self, source, directory=None):
        self.source = source
        self.directory = directory
        self.out, self.err, self.code, self.args, self.input = "", "", 0, [], ""
        self.errors, self.warnings, self.shown = [], [], []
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
            elif key in ("error", "warning"):
                value = value if re.match(r"\S+\.he:", value) else f"program.he:{value}"
                value = re.sub(r"^(.+?:\d+:\d+): ", rf"\1: {key}: ", value)
                (self.errors if key == "error" else self.warnings).append(value)
            elif key == "shown":
                self.shown.append(value)
            else:
                raise ValueError(f"unknown expectation: {line}")


def run(command, cwd, stdin=""):
    return subprocess.run(command, cwd=cwd, input=stdin, capture_output=True, text=True, timeout=TIMEOUT)


def messages(stderr):
    """The errors and warnings, without the source lines that are shown below each of them. Those start with spaces."""
    return [line for line in stderr.splitlines() if not line.startswith("  ")]


def check(compiler, test):
    """Returns what went wrong, or None if the test passed."""
    with tempfile.TemporaryDirectory() as directory:
        Path(directory, "program.he").write_text(test.source)
        if test.directory and Path(test.directory, "lib").is_dir():
            shutil.copytree(Path(test.directory, "lib"), Path(directory, "lib"))
        try:
            compiled = run([compiler, "program.he"], directory)
            if test.errors:
                # The locations are checked too. A crash has no message, so it can't pass.
                got = messages(compiled.stderr)
                want = test.errors
                if compiled.returncode != 1 or got != want:
                    return "expected errors:\n" + "\n".join(want) + f"\ngot ({compiled.returncode}):\n{compiled.stderr}"
                shown = [line for line in compiled.stderr.splitlines() if line.startswith("  ")]
                if test.shown and shown != test.shown:
                    return "expected to show:\n" + "\n".join(test.shown) + "\ngot:\n" + "\n".join(shown)
                return None
            if compiled.returncode != 0 or messages(compiled.stderr) != test.warnings:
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


def check_example(compiler, action, path):
    """Runs the `test` blocks of an example, or only compiles it if it has none."""
    try:
        result = run([compiler, action, str(path)], path.parent)
    except subprocess.TimeoutExpired:
        return "timed out"
    return None if result.returncode == 0 and not result.stderr else f"exit code {result.returncode}:\n{result.stdout}{result.stderr}"


def main():
    if len(sys.argv) > 3:
        sys.exit(__doc__)
    compiler = str(Path(sys.argv[1] if len(sys.argv) > 1 else TESTS.parent / "build/helium").resolve())
    name_filter = sys.argv[2] if len(sys.argv) == 3 else ""

    tests = {
        str(path.relative_to(TESTS).with_suffix("")): Test(path.read_text(), path.parent)
        for path in TESTS.rglob("*.he")
        if "lib" not in path.relative_to(TESTS).parts
    }
    tests |= {name: Test(source) for name, source in GENERATED.items()}

    # The example reads real files, so check it against one with known contents.
    test = Test((TESTS.parent / "examples/wc.he").read_text(), TESTS / "modules")
    test.args = ["lib/words.txt", "lib/missing.txt"]
    test.out, test.err, test.code = "3 7 41 lib/words.txt\n", "wc: can't read `lib/missing.txt`: No such file or directory\n", 1
    tests["examples/wc"] = test

    test = Test((TESTS.parent / "examples/top_words.he").read_text())
    test.args, test.input = ["--count", "3"], "b a c\nA d c B a\n"
    test.out = "a  3\nb  2\nc  2\n"
    tests["examples/top_words"] = test

    # The results that the Computer Language Benchmarks Game gives for 1000 steps
    test = Test((TESTS.parent / "examples/n_body.he").read_text())
    test.out = "-0.169075164\n-0.169087605\n"
    tests["examples/n_body"] = test

    # The larger examples have tests of their own.
    checks = {name: (lambda test=test: check(compiler, test)) for name, test in tests.items()}
    for path in (TESTS.parent / "examples").glob("*/*.he"):
        name = str(path.relative_to(TESTS.parent).with_suffix(""))
        action = "test" if '\ntest "' in path.read_text() else "check"
        checks[name] = lambda action=action, path=path: check_example(compiler, action, path)

    names = sorted(name for name in checks if name_filter in name)
    with ThreadPoolExecutor() as pool:
        problems = list(pool.map(lambda name: checks[name](), names))

    failed = 0
    for name, problem in zip(names, problems):
        if problem is not None:
            failed += 1
            print(f"FAIL {name}\n    " + problem.rstrip().replace("\n", "\n    "))
    print(f"{len(names) - failed} of {len(names)} tests passed")
    sys.exit(1 if failed or not names else 0)


if __name__ == "__main__":
    main()
