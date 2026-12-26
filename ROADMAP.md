# Helium roadmap: from here to self-hosting

**Goal:** the Helium compiler is written in Helium, and compiling it with itself
reproduces the same compiler.

Each milestone ends with a program that must work. Don't start the next one until it does.

| # | Milestone | Done when |
|---|---|---|
| 0 | Fix the foundation | every bug below has a passing regression test |
| 1 | A real core language | `src/helium/main.he` prints its expected output |
| 2 | Functions | recursive `fib` and the functions in `syntax.he` work |
| 3 | Data and memory | a tagged-union expression tree can be built and evaluated in Helium |
| 4 | Modules and a small standard library | a Helium program reads a file and counts its words |
| 5 | Rewrite the compiler in Helium | it matches the C++ compiler on every test |
| 6 | Bootstrap | stage 2 and stage 3 output are byte-identical |

## Where it is today

Tested against LLVM 22.1.

**Done:** every milestone. Helium is self-hosting. Run the tests with `python3 tests/run.py build/hlc`. The
[README](README.MD) describes the language.

**Missing:** everything in "Save for after bootstrap" below.

**Known limits:**

- Functions can't use top-level variables.
- All files share one namespace, so two files can't use the same name for different things.
- `read_file` says that it failed, but not why.

## Milestone 0: Fix the foundation (done)

These bugs are fixed, and each has a test in `tests/foundation`:

| Bug | Example | Cause |
|---|---|---|
| `-` and `/` operands are swapped | `exit(10-3)` gives -7, `exit(8/2)` gives 0 | the `NodeBinExpr*` structs declare `rhs` before `lhs`, but `parseExpression` fills them left then right (`parser.hpp`) |
| Variables leak out of scopes | `{ let q: int = 8 { } } let q: int = 5` is rejected | `end_scope` returns early without popping `m_scopes` (`generation.hpp`) |
| Compiler segfaults on strings in expressions | `if ("a") {...}`, `exit("a"+1)` | string literals generate a null value |
| Compiler crashes on a missing `}` | `if (1) { exit(1)` | `parseStatement` calls `peek().value()` at end of file |
| Compiler crashes on large integers | `exit(3000000000)` | `std::stoi` is 32-bit; values are 64-bit |
| Compiler crashes on long files | 20,000 assignments; 5,000 is fine | the arena is a fixed 4 MB (`parser.hpp`) |
| Unterminated `/*` is accepted | `/* abc` | the tokenizer never checks |
| `_` is not allowed in names | `my_var` | the tokenizer uses only `isalnum` |

Also:

- [x] Add a test runner: a folder of `.he` files, each with an expected output and exit code,
      or an expected error. **Everything later depends on this**, including milestone 5.
- [x] Run `llvm::verifyModule` before writing IR, so generator bugs fail loudly.
- [x] Stop emitting `ret` after `exit`'s `unreachable`. It only works because the text is re-parsed.
- [x] Put a line and column on every token (string tokens have line 0) and in every error.
- [x] Set the module's target triple, to silence clang's warning on every compile.
- [x] Update the README. It still describes NASM and x86-64 output, and never mentions LLVM.
- [x] Delete `generation-old.hpp` once strings and printing are ported.

## Milestone 1: A real core language (done)

- [x] **Add a type-checking pass between the parser and generator.** The generator currently
      guesses types as it goes. A separate pass that labels each expression with its type makes
      every later feature easier. Do this first.
- [x] String literals with escapes (`\n`, `\"`, `\\`, `\0`), plus `print` and `println`
- [x] `bool`, `true`, `false`, `== != < > <= >=`, short-circuiting `&& ||`, and `!`
- [x] Unary minus and `%`
- [x] `while`, `break`, `continue`
- [x] Type inference: `let x = 3`
- [x] Shadowing in inner scopes

Put every `alloca` in the function's entry block. Inside a loop body, they grow the stack on
every iteration.

## Milestone 2: Functions (done)

- [x] `fn name(a: int) -> int { ... }`, with `->` to return
- [x] The short form: `fn square(x: int) -> int = x * x`
- [x] Recursion, and calling functions defined later in the file (collect signatures first)
- [x] An error when a path doesn't return a value
- [x] `extern fn` for calling C. This gives you `malloc`, `fopen` and `system` without
      writing a runtime. C's 32-bit `int` is written `c_int` there, and converts to and from `int`.
      Use `*byte` for C pointers to anything else.

## Milestone 3: Data and memory (done)

This is the largest language milestone, because a compiler is mostly trees and lists.

- [x] `byte`, with character literals like `'a'`
- [x] Structs with field access
- [x] Pointers, `null`, and heap allocation
- [x] Strings as pointer + length, with indexing, slicing, `==` and concatenation
- [x] A growable `list<T>`, built into the compiler
- [x] Enums with data, plus `match` that reports missing cases. This replaces `std::variant`
      and `std::visit`.

**Memory:** never free. Programs call `malloc` directly; an arena can replace it if that is slow. The C++ compiler already does this for its tree, and a
compiler is a short-lived process. Leave garbage collection and ownership until after bootstrap.

## Milestone 4: Modules and a small standard library (done)

- [x] `use <std.io>` and `use` for your own files, each loaded once
- [x] Read a file, write a file, print to stderr
- [x] Command-line arguments, `exit`, and running a command
- [x] A string builder and int/string conversion
- [x] Everything else in `std/`, such as maps, JSON and dates, written in Helium without compiler changes

The compiler only needs the first four. A map is optional, since variable lookup is a linear search today.

## Milestone 5: Rewrite the compiler in Helium (done)

**Write LLVM IR as plain text; don't bind to LLVM's C++ API.** `hlc` already writes a `.ll` file and
passes it to `clang`, so a Helium version only needs strings and file output.

Port one stage at a time. Add a `--dump` flag to both compilers and compare them on the whole
test suite:

The result is in `compiler/`. `tests/compare.py` compares the dumps, and `tests/run.py` the programs.

- [x] Tokenizer: identical token dumps
- [x] Parser: identical tree dumps
- [x] Type checker: identical types and errors
- [x] Generator: compiled programs behave identically (the IR text may differ)

Freeze the C++ compiler's features when this starts, and write the Helium version using only what
the frozen compiler supports.

## Milestone 6: Bootstrap (done)

1. The C++ compiler builds the Helium source, giving **stage 1**.
2. Stage 1 builds the same source, giving **stage 2**.
3. Stage 2 builds it again, giving **stage 3**.

- [x] The `.ll` files for stage 2 and stage 3 are byte-identical
- [x] Stage 2 passes the full test suite
- [x] A script runs all of this from a clean checkout: `./bootstrap.sh`
- [x] Keep the C++ compiler, tagged in git as `bootstrap`, as the way to bootstrap from nothing

## Decisions to make early

These get expensive to change once code depends on them.

1. **Do newlines end statements?** *Decided:* yes, unless the newline is inside parentheses or
   follows an operator. Two statements may still share a line.
2. **What is top-level code?** *Decided:* the file being run may mix functions and statements.
   Files loaded with `use` contain declarations only.
3. **How are function types written?** *Decided:* `func(int) -> int`. `func<int>` in `syntax.he`
   doesn't give the parameter types.
4. **Can variables be reassigned by default?** *Decided:* yes.

## Save for after bootstrap

None of these are needed to self-host: string interpolation (`"z = {z}"`), user-defined generics,
closures, floats, garbage collection, a native backend, a package manager, editor support.

## Next steps

Choose what to do with the C++ compiler. For now, `src/` and `compiler/` are kept equal, so every change to
the language is made twice. To make them only in Helium, stop comparing the two. From then on, `compiler/`
may only use features that the C++ compiler at the `bootstrap` tag supports, or else that tag has to build
an older version of `compiler/` first.

Then pick from "Save for after bootstrap".
