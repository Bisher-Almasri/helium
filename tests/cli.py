#!/usr/bin/env python3
"""Checks the command line of the compiler.

    python3 tests/cli.py [compiler]     the compiler is build/helium if left out
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    if len(sys.argv) > 2:
        sys.exit(__doc__)
    compiler = str(Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/helium").resolve())
    failed = 0

    with tempfile.TemporaryDirectory() as directory:
        temporary = Path(directory, "tmp")
        temporary.mkdir()
        env = os.environ | {"TMPDIR": str(temporary), "HELIUM_HOME": str(ROOT)}

        def run(*command):
            return subprocess.run(command, cwd=directory, env=env, input="line\n", capture_output=True, text=True, timeout=60)

        def check(what, ok, result=None):
            nonlocal failed
            if not ok:
                failed += 1
                print(f"FAIL {what}\n    {result}")

        def exists(*names):
            return [name for name in names if Path(directory, name).exists()]

        def clean(*names):
            for name in names:
                Path(directory, name).unlink(missing_ok=True)

        echo = "echo it.he"
        Path(directory, echo).write_text(
            'use <std.io>\nuse <std.os>\n'
            'for (i, arg in os.args()) { if (i > 0) { println("[{arg}]") } }\n'
            'println(io.read_line().or(""))\nexit(os.args().len)\n'
        )
        Path(directory, "wrong.he").write_text("let x: int = true\n")

        result = run(compiler, "run", echo, "a b", "--release", "'$x'")
        check("run passes arguments, input and the exit code",
              (result.returncode, result.stdout, result.stderr) == (4, "[a b]\n[--release]\n['$x']\nline\n", ""), result)
        result = run(compiler, "run", "--release", echo)
        check("run --release", (result.returncode, result.stdout) == (1, "line\n"), result)
        check("run leaves nothing behind", not list(temporary.iterdir()) and not exists("echo it", "echo it.ll"),
              list(temporary.iterdir()))
        result = run(compiler, "run", "wrong.he")
        check("run shows errors", result.returncode == 1 and "wrong.he:1:14: error:" in result.stderr, result)

        Path(directory, "panic.he").write_text("use <std.assert> { panic }\nfn f() = panic(\"x\")\nf()\n")
        result = run(compiler, "run", "panic.he")
        check("errors show how the program got there", (result.returncode, result.stderr) ==
              (1, "panic: x\n  called from panic.he:2:10, in `f`\n  called from panic.he:3:1\n"), result)
        result = run(compiler, "run", "--release", "panic.he")
        check("with --release, they don't", (result.returncode, result.stderr) == (1, "panic: x\n"), result)
        # LLVM may only keep the address before the text here. The garbage collector must still find the text.
        Path(directory, "backwards.he").write_text("""use <std.memory>
use <std.string>
fn backwards(text: string) -> string {
    let out = ""
    let i = text.len
    while (i > 0) {
        i -= 1
        out += string(text[i])
        memory.collect()
        let _ = string.repeat("x", text.len)
    }
    -> out
}
for (n in 0..50) { println(backwards(string.repeat("ab", 20) + string(n))) }
""")
        result = run(compiler, "run", "--release", "backwards.he")
        expected = "".join(("ab" * 20 + str(n))[::-1] + "\n" for n in range(50))
        check("optimized programs keep their memory", (result.returncode, result.stdout) == (0, expected), result)
        run(compiler, "build", "--emit-ir", "panic.he")
        check("programs don't say where the library is", str(ROOT) not in Path(directory, "panic.ll").read_text())
        clean("panic.ll")

        for command in ([echo], ["build", echo], ["build", "--release", echo]):
            result = run(compiler, *command)
            check(f"{command} builds quietly", (result.returncode, result.stdout, result.stderr) == (0, "", ""), result)
            check(f"{command} names the program after the file", exists("echo it", "echo it.ll") == ["echo it", "echo it.ll"])
            clean("echo it", "echo it.ll")

        result = run(compiler, "build", "-o", "tmp/other", echo)
        check("build -o", result.returncode == 0 and exists("tmp/other", "tmp/other.ll", "echo it") == ["tmp/other", "tmp/other.ll"], result)
        clean("tmp/other", "tmp/other.ll")

        result = run(compiler, "build", "--emit-ir", echo)
        check("build --emit-ir", result.returncode == 0 and exists("echo it", "echo it.ll") == ["echo it.ll"], result)
        clean("echo it.ll")

        result = run(compiler, "check", echo)
        check("check", (result.returncode, result.stdout, result.stderr) == (0, "", "") and not exists("echo it", "echo it.ll"), result)
        result = run(compiler, "check", "wrong.he")
        check("check shows errors", result.returncode == 1 and "expected int, found bool" in result.stderr, result)

        Path(directory, "plain").write_text("print(1)\n")
        result = run(compiler, "build", "plain")
        check("build doesn't replace the source", result.returncode == 1 and Path(directory, "plain").read_text() == "print(1)\n", result)

        for command in ([], ["run"], ["build", "-x", echo], ["run", "missing.he"], [echo, "wrong.he"], ["--dump", "x", echo], ["check", "-o", "x", echo]):
            result = run(compiler, *command)
            check(f"{command} is refused", result.returncode == 1 and result.stderr and not result.stdout, result)
        result = run(compiler, "--help")
        check("--help", result.returncode == 0 and "helium run" in result.stdout, result)

        Path(directory, "exit.he").write_text("extern fn no_such_function()\nno_such_function()\n")
        result = run(compiler, "run", "exit.he")
        check("a failed link is an error", result.returncode == 1 and "clang failed" in result.stderr, result)
        check("a failed link leaves nothing behind", not list(temporary.iterdir()))

    print("the command line works" if not failed else f"{failed} checks failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
