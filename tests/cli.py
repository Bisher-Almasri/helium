#!/usr/bin/env python3
"""Checks the command line of the compiler.

    python3 tests/cli.py [compiler]     the compiler is build/helium if left out
"""

import os
import re
import shutil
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

        # helium fmt
        Path(directory, "code").mkdir()
        Path(directory, "code/messy.he").write_text("fn f( a:int )->int{\n->a*2\n}\n\n\n\nprint( f(1) )  // one")
        Path(directory, "code/neat.he").write_text("print(1)\n")
        Path(directory, "code/broken.he").write_text("print( (1)\n")
        result = run(compiler, "fmt", "code")
        check("fmt formats a directory, and names what it can't read", result.returncode == 1 and
              result.stdout == "formatted code/messy.he\n" and "code/broken.he:" in result.stderr, result)
        check("fmt changes files", Path(directory, "code/messy.he").read_text() ==
              "fn f(a: int) -> int {\n    -> a * 2\n}\n\nprint(f(1))  // one\n", Path(directory, "code/messy.he").read_text())
        check("fmt leaves files with errors alone", Path(directory, "code/broken.he").read_text() == "print( (1)\n")
        clean("code/broken.he")
        Path(directory, "code/windows.he").write_bytes(b"//! out: 1\r\nprint(1)\r\n")
        result = run(compiler, "fmt", "code")
        check("fmt has nothing to do the second time", (result.returncode, result.stdout, result.stderr) == (0, "", ""), result)
        for name in ("compiler", "std", "examples"):
            shutil.copytree(ROOT / name, Path(directory, "all", name))
        result = run(compiler, "fmt", "all")
        check("Helium's own source is formatted", (result.returncode, result.stdout, result.stderr) == (0, "", ""), result)

        # helium test
        Path(directory, "good.he").write_text(
            'use <std.assert>\nfn twice(n: int) -> int = n * 2\ntest "doubles" {\n    println("not shown")\n'
            '    assert.assert_int(twice(2), 4)\n}\nprintln("not run")\n')
        Path(directory, "bad.he").write_text('test "exits" { exit(3) }\ntest "fails" {\n    print("why")\n    let x: list<int> = []\n    println(x[0])\n}\n')
        result = run(compiler, "test", "good.he")
        check("test", result.returncode == 0 and "ok    doubles" in result.stdout and "1 of 1 test" in result.stdout and
              "not" not in result.stdout, result)
        result = run(compiler, "test", "good.he", "bad.he")
        check("test shows what failed", result.returncode == 1 and "FAIL  exits" in result.stdout and
              "index 0 is out of range" in result.stdout and "why" in result.stdout and "1 of 3 tests passed" in result.stdout, result)
        check("test without tests", run(compiler, "test", "plain").returncode == 1)
        check("test leaves nothing behind", not list(temporary.iterdir()) and not exists("good", "good.ll"), list(temporary.iterdir()))

        # helium doc
        Path(directory, "shape.he").write_text("// Shapes. All of them.\n\n// The <area>:\n//     area(2)\npub fn area(n: int) -> int = n\nfn hidden() {}\n")
        result = run(compiler, "doc", "-o", "pages", "shape.he")
        check("doc", result.returncode == 0 and exists("pages/README.md", "pages/shape.md") == ["pages/README.md", "pages/shape.md"], result)
        page = Path(directory, "pages/shape.md").read_text()
        check("doc has what is public", "fn area(n: int) -> int" in page and "The \\<area>:\n\n    area(2)" in page and "hidden" not in page, page)
        result = run(compiler, "doc", "-o", "std", str(ROOT / "std"))
        pages = {path.name: path.read_text() for path in Path(directory, "std").iterdir()}
        committed = {path.name: path.read_text() for path in (ROOT / "docs/std").iterdir()}
        check("docs/std is up to date; run `helium doc -o docs/std std`", pages == committed, result)

        # helium lsp. editors/vscode/spec has the tests of what it answers.
        def message(text):
            return f"Content-Length: {len(text)}\r\n\r\n{text}".encode()

        ask = message('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}')
        leave = message('{"jsonrpc":"2.0","id":2,"method":"shutdown"}') + message('{"jsonrpc":"2.0","method":"exit"}')
        for what, text, code in (("lsp", ask + leave, 0), ("lsp without a shutdown", ask, 1)):
            result = subprocess.run([compiler, "lsp"], input=text, env=env, capture_output=True, timeout=60)
            check(what, result.returncode == code and b'"capabilities"' in result.stdout and not result.stderr, result)

        # helium build --debug
        result = run(compiler, "build", "--debug", "-o", "debug", "panic.he")
        ir = Path(directory, "debug.ll").read_text()
        check("build --debug", result.returncode == 0 and "!DILocation" in ir and str(ROOT) not in ir, result)
        if sys.platform == "darwin":
            lines = run("xcrun", "dwarfdump", "--debug-line", "debug.dSYM").stdout
            check("debuggers can find the lines", "panic.he" in lines, lines)
            shutil.rmtree(Path(directory, "debug.dSYM"), ignore_errors=True)
        clean("debug", "debug.ll")

        for command in ([], ["run"], ["test"], ["fmt", "-x"], ["lsp", echo], ["build", "--debug", "--release", echo], ["build", "-x", echo], ["run", "missing.he"], [echo, "wrong.he"], ["--dump", "x", echo], ["check", "-o", "x", echo]):
            result = run(compiler, *command)
            check(f"{command} is refused", result.returncode == 1 and result.stderr and not result.stdout, result)
        result = run(compiler, "--help")
        check("--help", result.returncode == 0 and "helium run" in result.stdout, result)

        result = run(compiler, "--version")
        check("--version", result.returncode == 0 and re.fullmatch(r"helium \d+\.\d+(\.\d+)?\n", result.stdout), result)

        Path(directory, "exit.he").write_text("extern fn no_such_function()\nno_such_function()\n")
        result = run(compiler, "run", "exit.he")
        check("a failed link is an error", result.returncode == 1 and "clang failed" in result.stderr, result)
        check("a failed link leaves nothing behind", not list(temporary.iterdir()))

    print("the command line works" if not failed else f"{failed} checks failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
