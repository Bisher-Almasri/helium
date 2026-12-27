# Helium roadmap: from self-hosting to 1.0

**Goal:** someone who has never seen Helium can install it, write a real program in it, and rely on that
program still compiling a year later.

Each milestone ends with something that must work. Don't start the next one until it does.

| # | Milestone | Done when |
|---|---|---|
| 0–6 | From nothing to self-hosting | **done**: the compiler reproduces itself |
| 7 | One compiler | **done**: a clean machine with only `clang` builds Helium, and CI proves it on macOS and Linux |
| 8 | Everyday comfort | **done**: the compiler's own source has no hand-counted loops left |
| 9 | Generics and methods | **done**: `std/list.he` has one `sort`, not one for each type |
| 10 | Modules | **done**: two libraries can both have a `max` |
| 11 | Errors as values | **done**: `read_file` says why it failed |
| 12 | Memory | **done**: a program can run for a day without growing |
| 13 | Pointers that are never null | **done**: the compiler has no null pointer left that it doesn't expect |
| 14 | Floats and closures | **done**: the n-body benchmark and a sort by captured key both work |
| 15 | Tools | **done**: the editor, formatter and compiler share one parser |
| 16 | 1.0 | **done**: the language is written down, and stays compatible |

Milestones 7 to 10 are in the order they depend on each other. 11 needs 9. 13 to 15 can trade places.

## Where it is today

Helium is self-hosting, and its language is [written down](docs/reference.md). All 263 tests pass on macOS and Linux, and
both build exactly the same compiler (26 December 2026).

What gets in the way most, with where it shows:

| Problem | Evidence |
|---|---|
| Endless recursion ends without a message | only the system notices that the stack is full |
| Lists of the same kind can't be compared, and generic code can't compare a `T` | `examples/query` has a `same_values` of its own |
| A function that calls `panic` at its end still has to return something | the compiler only knows that `exit` never returns |

All of these can be solved in a 1.x, since they are errors now.

## Milestone 7: One compiler

**The seed.** To build a compiler written in Helium, you need one that already works. Attach the `.ll` file
of each released compiler to its GitHub release. `clang` alone can turn that into a program, so
nobody needs CMake or LLVM's libraries. The `bootstrap` tag stays as the way to start from nothing.

**The rule.** `compiler/` and `std/` may only use features that the *previous release* supports. To use a new
feature in the compiler: add it, release, then use it.

- [x] CI on macOS and Linux that runs `bootstrap.sh`, `tests/run.py` and the VS Code extension's tests.
      Do this before removing anything
- [x] Check that one seed works on both systems. The IR names no target, so it should; if not,
      release one for each
- [x] Make `bootstrap.sh` start from the seed, and still require stages 2 and 3 to be identical
- [x] Turn what `compare.py` checks into expected dumps in `tests/`, so that they outlive the C++ compiler
- [x] Delete `src/` and `CMakeLists.txt`, and make `helium` the only name (the extension looks for `hlc`)
- [x] Find `std/` relative to the compiler, not from the directory it was built in
- [x] Add a license: CC BY-NC 4.0
- [x] Delete `test.asm`, which is left over from the assembly version
- [x] Release 0.1

## Milestone 8: Everyday comfort

Small features that don't change the type system. Each is a good first change to the new, single compiler.

- [x] `for (x in xs)`, `for (i in 0..n)`, and `for (i, x in xs)`
- [x] `+=`, `-=`, `*=`, `/=` and `%=`
- [x] String interpolation: `"z = {z}"`. A plain `{` in a string changes meaning, so do it before 1.0,
      and choose its escape
- [x] `const` at the top level, which functions can use. This removes most of the need for global variables
- [x] `==` on structs, and on enums with values
- [x] `match` on ints, strings and bytes
- [x] Report every error in a file, not only the first: carry on at the next statement after a syntax
      error, and give a wrong expression an "unknown" type that never causes another error
- [x] Show the source line under each error, with a marker
- [x] `helium run file.he`, `helium build -o name file.he`, `--release` (`-O2`), and no `Executing:` line
- [x] Rewrite the loops in `std/` and `compiler/`, one release later

## Milestone 9: Generics and methods

The largest milestone, and the one that changes how Helium programs look.

- [x] Generic functions: `fn first<T>(xs: list<T>) -> T`, with `T` worked out from the arguments
- [x] Generic structs and enums: `struct Pair<A, B>`, `enum Maybe<T>`
- [x] Methods: `fn Point.length(self: *Point) -> int`, called as `p.length()`
- [x] A way to say what a `T` has to support, for `sort` and for map keys. Start by passing functions, as
      `sort_ints_by` does now, and add interfaces only if that gets painful
- [x] `Map<K, V>`, `Set<T>`, `Queue<T>` and `Maybe<T>` replace the versions for each type in `std/`

Compile a separate copy for each set of types. It fits the generator, which already needs to know the size of
everything, and `clang` can optimize each copy. Check generic code once, where it is written, so that errors
point there and not at the caller.

## Milestone 10: Modules

This breaks every program that uses a library, so do it before there are many of them.

- [x] Each file has its own names. `use <std.math>` gives `math.max`, and `use <std.math> { max }` gives `max`
- [x] `pub` marks what other files can see; everything else is private
- [x] An error when two files use each other's names in a way that can't work, with the path between them
- [x] Rename the library to fit: `map_list(xs, f)` becomes `list.map(xs, f)`

## Milestone 11: Errors as values

- [x] `Result<T, E>` in the library
- [x] `?` after an expression returns the error to the caller
- [x] `std.io`, `std.fs`, `std.json` and `std.os` return a `Result` that says what went wrong
- [x] A warning for a `Result` that is ignored
- [x] A stack trace when a program panics

Out-of-range indexes and division by zero still stop the program. Those are bugs, not errors
to handle.

## Milestone 12: Memory

**Use a garbage collector.** Lists are shared when they are copied, string slices point into the original
string, and pointers can form cycles. Ownership rules would change what all of that means, and reference
counting misses the cycles.

- [x] Try the [Boehm collector](https://github.com/ivmai/bdwgc) first. It only has to replace `malloc` in
      `helium.alloc`, and it allows for pointers into the middle of an object, which slices need
- [x] Measure the compiler and a long-running program with it before writing one just for Helium
- [x] Free what C functions get: a `string` argument is a new copy on every call
- [x] A string builder in the library with a clear name, and a note on when `+` is too slow

*Result:* Boehm works, but every user would have to install it. A collector just for Helium turned out to be simple:
functions can't use top-level variables, so all pointers are on the stack or in the heap, and the compiler knows which
memory has none in it. It is about 500 lines of IR in `compiler/generator/collector.he`, and faster:

| | never freed | Boehm 8.2.12 | Helium's own |
|---|---|---|---|
| a program that keeps replacing its data | 0.61 s, 1548 MB | 0.78 s, 8 MB | 0.64 s, 13 MB |
| the same with `--release` | 0.48 s, 1548 MB | 0.52 s, 8 MB | 0.23 s, 13 MB |
| the compiler, checking itself | 0.10 s, 78 MB | 0.10 s, 40 MB | 0.09 s, 34 MB |

It has no support for threads.

## Milestone 13: Pointers that are never null

Null pointers are the last common way for a program to stop that the compiler could have found. This changes every
program that uses `null`, the compiler most of all, so do it before the features that come after it.

- [x] `?*T` is a pointer that may be null. Only those can be compared with `null` or set to it
- [x] `*T` never is, so using one needs no check while the program runs
- [x] `if (p) { ... }` and `if (!p) { -> ... }` make a `?*T` a `*T` for the code that follows
- [x] An `extern fn` says which of its pointers may be null
- [x] Convert `compiler/` and `std/`, one release later

*Result:* the compiler had a few dozen pointers that may be null, out of hundreds. Where a type can't say why one isn't, it now
calls `not_null`. One check stays while the program runs: a field that was checked is looked at again when it is used, since a
function that was called in between may have changed it.

## Milestone 14: Floats and closures

- [x] `float` (64 bits), with literals, arithmetic, printing that reads back as the same number, and `c_double`
- [x] Conversions between `int` and `float` are always written out
- [x] Bit operators, to replace the functions in `<std.bits>`
- [x] Closures: `fn (x) = x * factor`, which can use variables from around them. A function value becomes
      two pointers, so passing one to C needs a separate type
- [x] Add floats to `<std.math>`, and to `<std.json>`, which keeps decimals as text for now

Closures keep variables alive after their function returns, so they are easier once milestone 12 is done.

*Result:* a function value is one pointer, to the code and the variables together. A function that C can call has the type
`c_func`, which only the parameters of an `extern fn` can have. `examples/n_body.he` moves the planets 5 million times in 0.3 seconds
with `--release`.

## Milestone 15: Tools

The VS Code extension has its own copy of the tokenizer, parser and checker in `analyzer.js`. That is the same
problem as the two compilers, so solve it the same way.

- [x] `helium fmt`, with no options
- [x] `helium test`, which runs `test "name" { ... }` blocks
- [x] `helium lsp`, a language server. It needs the error recovery from milestone 8. Then delete `analyzer.js`
- [x] Debug information, so that `lldb` shows Helium lines and variables
- [x] `helium doc`, which makes pages from the comments in `std/`

*Result:* the extension only passes questions on to `helium lsp`, which uses the compiler's own tokenizer, parser and
checker. It checks all of the compiler in a quarter of a second. `std/` and `compiler/` can have `test` blocks once the seed is a
release that knows them.

## Milestone 16: 1.0

- [x] A language reference: the grammar, the types, and what happens in each corner case
- [x] A tutorial for people who can already program
- [x] Three programs of over 1,000 lines that aren't the compiler. They will find what is missing
- [x] Fuzz the compiler: no input may crash it
- [x] `brew install` and a download for Linux
- [x] A promise: programs that compile with 1.0 compile with every 1.x

*Result:* the three programs are a [chess engine](examples/chess), [SQL for CSV files](examples/query) and a
[website generator](examples/site). They were checked against others: the known numbers of moves in chess, SQLite on 1,500 random
queries, and the examples of the CommonMark specification, of which 486 of 652 give the same page. That is most of what people write.

They, the fuzzer and writing the reference found what tests had not:

- Expressions, types and strings that were nested a few thousand levels deep crashed the compiler. There are limits now
- Types and constants that double in size with each line could use up all memory
- A `?` in a `test` was refused
- The functions of `<std.random>` were the only ones that weren't methods, and are now
- A number that didn't fit in a `c_int` lost its upper bits. Now it stops the program
- Errors in C functions didn't say which call they came from
- `helium doc` left out functions that are written in C, so `sqrt` was in no reference

`tests/fuzz.py` tries about 40 programs a second on each run of CI. `tests/docs.py` runs the examples in the tutorial and the
reference, and `tests/compatible.py` guards the [promise](docs/compatibility.md).

## Decisions to make early

These get expensive to change once code depends on them. The first four were made on the way to self-hosting.

1. **Do newlines end statements?** *Decided:* yes, unless the newline is inside parentheses or square
   brackets, or follows an operator.
2. **What is top-level code?** *Decided:* the file being run may mix functions and statements. Files loaded
   with `use` contain declarations only.
3. **How are function types written?** *Decided:* `func(int) -> int`.
4. **Can variables be reassigned by default?** *Decided:* yes.
5. **What happens when an `int` overflows?** *Decided:* it stops the program, as for a bad index. `<std.bits>` has
   functions that wrap around, for hashing.
6. **Can any pointer be `null`?** *Decided:* no. `*T` never is, and `?*T` may be.
7. **Do method calls change the original?** *Decided:* `self` is a pointer when the method asks for one, and
   the caller doesn't have to write anything.
8. **What type is an error?** *Decided:* the library has one, `Error`, with a kind for the program and a message for
   people. With only one, errors from different libraries fit together with `?`.

## Not before 1.0

Each of these is a project of its own, and nothing above needs them: a package manager, threads and `async`,
a native backend in place of LLVM, macros, Windows, and WebAssembly.

## How it got here

| # | Milestone | Done when |
|---|---|---|
| 0 | Fix the foundation | every known bug has a passing regression test |
| 1 | A real core language | `src/helium/main.he` prints its expected output |
| 2 | Functions | recursive `fib` and the functions in `syntax.he` work |
| 3 | Data and memory | an expression tree can be built and evaluated in Helium |
| 4 | Modules and a small standard library | a Helium program reads a file and counts its words |
| 5 | Rewrite the compiler in Helium | it matches the C++ compiler on every test |
| 6 | Bootstrap | stage 2 and stage 3 are byte-identical |

The details are in [the previous roadmap](https://github.com/Bisher-Almasri/helium/blob/809bcf9/ROADMAP.md).
