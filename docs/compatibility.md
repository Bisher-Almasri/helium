# What stays the same

**A program that compiles with Helium 1.0 compiles with every 1.x, and does the same.**

So you can always update to a newer 1.x. This is what the promise covers:

- **The language**, as the [reference](reference.md) describes it. New versions can add to it, but only what was an
  error before. For example, new words with a meaning can only be ones like `test`, which can still be names.
- **The library**, as [its reference](std/README.md) describes it. Every `pub` function, type, field, variant and constant
  stays, with the same types and the same behavior. Structs get no new fields and enums no new variants, since that would
  break programs that make one or `match` it. There can be new functions, types and files. They don't clash with your own,
  because their names only come in if you ask for them.
- **The command line**: the commands and options that `helium --help` shows, and that exit codes are 0 if everything
  went well.

And this is what it doesn't cover:

- **Bugs.** If Helium does something else than the reference says, that will be fixed. The same goes for programs that the
  compiler should have rejected.
- **Messages.** The text of errors and warnings can change, both of the compiler and of the library. There can be new
  warnings, which never keep a program from compiling. Use the `kind` of an `Error`, not its `message`.
- **What only people read**: the layout that `helium fmt` makes, the pages of `helium doc`, and traces.
- **What is inside**: the LLVM IR, what `--dump` shows, memory layout, the order in which memory is freed, and files and
  functions in `std/` that aren't `pub`.
- **Speed and memory**, though both should only get better.
- **Your system.** A new version can need a newer `clang`, macOS or Linux.

Something in the library can be *deprecated*: its documentation then says what to use instead. It will still work until 2.0.

## How this is checked

`tests/compatible/` has programs from each release. They are never changed, so that they show if a new version breaks them.
`tests/compatible/std.txt` lists everything that is `pub` in the library, and `python3 tests/compatible.py` fails if
something in it is gone or different.
