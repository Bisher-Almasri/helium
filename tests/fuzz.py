#!/usr/bin/env python3
"""Looks for input that crashes the compiler.

    python3 tests/fuzz.py [--seconds 60] [--seed 1] [--compiler build/helium] [--jobs 8] [--keep directory]

Every input is a program from this repository with random changes. It goes through `helium build --emit-ir`, `helium fmt`
and `helium lsp`. The compiler may accept it or report errors. Anything else is a bug: a signal, a panic, an internal
error, no message, or taking too long. If it accepts the input, clang has to accept the IR.

The same seed gives the same inputs. Each one that finds a bug is kept as a file, with its number in the name.
"""

import argparse
import json
import os
import random
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TIMEOUT = 20

TOKEN = re.compile(rb'//[^\n]*|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'|\w+|\s+|[-+*/%&|^<>=!]=|->|&&|\|\||\.\.|.', re.S)

INTERESTING = [
    b"0", b"1", b"-1", b"9223372036854775807", b"-9223372036854775808", b"9223372036854775808", b"1e999", b"0.0", b"1e-400",
    b"null", b"true", b"[]", b'""', b'"{x}"', b"'a'", b"'\\0'", b"'\xff'", b"new", b"fn (x) = x", b"fn () {}", b"_", b"self",
    b"int", b"float", b"byte", b"string", b"bool", b"void", b"list<int>", b"list<list<string>>", b"?*int", b"*int", b"auto",
    b"func(int) -> int", b"c_int", b"c_func()", b"T", b"<T>", b"Maybe", b"Maybe.None", b"Result", b"Ok", b"Failed", b"else", b"->", b"?",
    b"(", b")", b"{", b"}", b"[", b"]", b"<", b">", b">>", b">>=", b":", b",", b".", b"..", b"=", b"==", b"!", b"~", b"*", b"&&",
    b"\n", b'"', b"'", b"/*", b"*/", b"//", b"\\", b"\x00", b"\xff", b"\xe2\x82\xac", b"\r", b"pub", b"use <std.list>",
    b"match (x) {", b"while (true) {", b"for (x in 0..3) {", b"if (x) {", b"break", b"continue", b"let x = ", b"const X = ",
    b"struct S {", b"enum E {", b"fn f() {", b"extern fn g()", b'test "t" {', b"string(x, 1)", b".len", b".ptr", b".push(x)", b".pop()",
]

# What must not be in the output of the compiler
BROKEN = re.compile(rb"(?m)Internal compiler error|^panic:|out of range|doesn't fit in an int\n  called|called from|division by zero\n  called|is null")


def corpus():
    paths = [
        path for folder in ("tests", "examples", "std", "compiler", "docs/tutorial") for path in sorted((ROOT / folder).rglob("*.he"))
        if path.stat().st_size < 20000
    ]
    return [path.read_bytes() for path in paths]


def mutate(rng, programs):
    """A program with a few random changes."""
    if rng.random() < 0.02:
        return nested(rng)
    tokens = TOKEN.findall(rng.choice(programs))
    other = TOKEN.findall(rng.choice(programs))
    for _ in range(rng.choice([1, 1, 1, 2, 3, 5, 10])):
        if not tokens:
            break
        at = rng.randrange(len(tokens))
        length = rng.choice([1, 1, 2, 5, 20, 100])
        kind = rng.randrange(8)
        if kind == 0:
            del tokens[at:at + length]
        elif kind == 1:
            tokens.insert(at, rng.choice(INTERESTING))
        elif kind == 2:
            tokens[at] = rng.choice(INTERESTING)
        elif kind == 3:
            tokens[at] = rng.choice(tokens)
        elif kind == 4:
            tokens[at:at] = tokens[at:at + length]
        elif kind == 5 and other:
            start = rng.randrange(len(other))
            tokens[at:at] = other[start:start + length]
        elif kind == 6:
            to = rng.randrange(len(tokens))
            tokens[at], tokens[to] = tokens[to], tokens[at]
        elif kind == 7:
            if rng.random() < 0.3:
                del tokens[at:]
            else:
                text = bytearray(tokens[at])
                text[rng.randrange(len(text))] = rng.randrange(256)
                tokens[at] = bytes(text)
    return b"".join(tokens)


def nested(rng):
    """Something inside itself many times"""
    count = rng.choice([50, 1000, 20000, 100000])
    start, middle, end = rng.choice([
        (b"(", b"1", b")"), (b"[", b"", b"]"), (b"-", b"x", b""), (b"!", b"x", b""), (b"new ", b"1", b""), (b"f(", b"1", b")"),
        (b"{", b"", b"}"), (b"if (x) {", b"", b"}"), (b"x[", b"0", b"]"), (b"fn () = ", b"1", b""), (b"1 + ", b"1", b""),
        (b"x", b"", b".y"), (b"x", b"", b"()"), (b"x", b"", b"?"), (b"let x: " + b"*" * 9, b"int = 1", b""), (b"1 + (", b"1", b")"),
        (b"if (x) {} elif (x) {} el", b"", b"if (x) {}"), (b"/*", b"", b"*/"), (b'"{', b"x", b'}"'), (b"S { a: ", b"1", b"}"),
        (b"match (x) { else {", b"", b"}}"),
    ])
    prefix = rng.choice([b"", b"let x = 1\n", b"let y = ", b"println(1)\nlet z: ", b"const X = ", b"let x: int = "])
    if rng.random() < 0.2:
        end = b""
    return prefix + start * count + middle + end * count + b"\n"


def run(command, cwd, env, text=b"", only_errors=False):
    """Returns the exit code and output, or None if it took too long. The output can be only that on stderr."""
    try:
        result = subprocess.run(command, cwd=cwd, env=env, input=text, capture_output=True, timeout=TIMEOUT)
        return result.returncode, (b"" if only_errors else result.stdout) + result.stderr
    except subprocess.TimeoutExpired:
        return None


def questions(rng, source):
    """What an editor could ask about a file, as input for `helium lsp`"""
    text = source.decode(errors="replace")
    document = {"textDocument": {"uri": "file:///v/main.he"}}
    messages = [
        {"id": 0, "method": "initialize", "params": {}},
        {"method": "textDocument/didOpen", "params": {"textDocument": {"uri": "file:///v/main.he", "text": text}}},
    ]
    lines = text.split("\n")
    for method in ("hover", "definition", "references", "documentHighlight", "completion", "signatureHelp", "prepareRename", "rename",
                   "documentSymbol", "documentLink", "semanticTokens/full", "inlayHint", "formatting", "codeAction") + ("completion", "hover") * 3:
        line = rng.randrange(len(lines))
        place = {"line": line, "character": rng.randrange(len(lines[line]) + 2)}
        params = document | {"position": place, "range": {"start": place, "end": place}, "context": {"diagnostics": []}, "newName": "renamed"}
        messages.append({"id": len(messages), "method": f"textDocument/{method}", "params": params})
    messages += [{"id": len(messages), "method": "shutdown"}, {"method": "exit"}]
    result = b""
    for message in messages:
        content = json.dumps({"jsonrpc": "2.0"} | message).encode()
        result += b"Content-Length: %d\r\n\r\n%s" % (len(content), content)
    return result


def problem_with(compiler, source, rng):
    """What the compiler does wrong with this input, or None"""
    env = os.environ | {"HELIUM_HOME": str(ROOT)}
    with tempfile.TemporaryDirectory() as directory:
        Path(directory, "program.he").write_bytes(source)
        for command in (["build", "--emit-ir", "program.he"], ["build", "--debug", "--emit-ir", "-o", "debug", "program.he"], ["fmt", "program.he"]):
            result = run([compiler, *command], directory, env)
            if result is None:
                return f"{command[0]} takes too long"
            code, output = result
            if code not in (0, 1):
                return f"{command[0]} stopped with {code}"
            # Errors quote the source, which may have any of these words in it.
            messages = b"\n".join(line for line in output.splitlines() if not re.match(rb".*:\d+:\d+: (error|warning):|  +\d* \|", line))
            if BROKEN.search(messages):
                return f"{command[0]}: " + BROKEN.search(messages).group().decode() + ": " + messages[:200].decode(errors="replace")
            if code == 1 and b"error:" not in output:
                return f"{command[0]} failed without an error"
            if command[0] == "build" and code == 0:
                ir = command[-2] + ".ll" if "-o" in command else "program.ll"
                clang = ["xcrun", "clang"] if sys.platform == "darwin" else ["clang"]
                result = run([*clang, "-Wno-override-module", "-c", "-o", "program.o", ir], directory, env)
                if result and result[0] != 0:
                    return "clang refuses the IR: " + result[1][:300].decode(errors="replace")
            if command[0] == "fmt" and code == 0:
                result = run([compiler, *command], directory, env)
                if result != (0, b""):
                    return "fmt changes its own result"
        result = run([compiler, "lsp"], directory, env, questions(rng, source), only_errors=True)
        if result is None:
            return "lsp takes too long"
        if result != (0, b""):
            return f"lsp stopped with {result[0]}: " + result[1][-300:].decode(errors="replace")
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--compiler", default=ROOT / "build/helium")
    parser.add_argument("--jobs", type=int, default=os.cpu_count())
    parser.add_argument("--keep", default=ROOT / "build/fuzz")
    options = parser.parse_args()
    compiler = str(Path(options.compiler).resolve())
    keep = Path(options.keep)
    programs = corpus()
    end = time.time() + options.seconds

    def attempt(number):
        if time.time() > end:
            return False
        rng = random.Random(f"{options.seed}/{number}")
        source = mutate(rng, programs)
        problem = problem_with(compiler, source, rng)
        if problem:
            keep.mkdir(parents=True, exist_ok=True)
            path = keep / f"{options.seed}_{number}.he"
            path.write_bytes(source)
            print(f"FAIL {path}\n    {problem}", flush=True)
            problems.append(problem)
        return True

    problems, count, batch = [], 0, 200
    with ThreadPoolExecutor(options.jobs) as pool:
        while time.time() < end:
            count += sum(pool.map(attempt, range(count, count + batch)))
    print(f"{count} inputs, {len(problems)} problems")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
