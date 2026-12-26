<div align="center">
<img src="Logo.svg" alt="Helium Logo" width="100"/>

# Helium
</div>

A small programming language that compiles to native programs through [LLVM](https://llvm.org).
See the [roadmap](ROADMAP.md) for where it is going.

## Example

```he
fn fib(n: int) -> int {
    if (n < 2) {
        -> n
    }
    -> fib(n - 1) + fib(n - 2)
}

let i = 0
while (i < 10) {
    println(fib(i))
    i = i + 1
}
```

## Building

You need CMake 3.20 or later, a C++20 compiler, LLVM (tested with 22.1), and `clang`, which `hlc`
runs to produce the final program. On macOS, `hlc` uses the `clang` from Xcode or its command line
tools.

```bash
cmake -S . -B build
cmake --build build
```

## Usage

```bash
./build/hlc example.he   # writes example.ll (LLVM IR) and the program itself, example
./example
```

[`examples/wc.he`](examples/wc.he) is a larger program: it counts the words in files.

## Language

**Variables** get their type from their value, or from an annotation. An inner scope can reuse a name
from an outer one.

```he
let x = 42
let name: string = "helium"
x = x + 1
```

**Types**

| Type | Values |
|---|---|
| `int` | 64-bit whole numbers |
| `byte` | 0 to 255, or a character such as `'a'`; counts as an `int` in arithmetic and comparisons |
| `bool` | `true` and `false` |
| `string` | text, which can't be changed |
| `list<T>` | a list that can grow; copies share their contents |
| `*T` | a pointer to a `T`, or `null` |
| `func(int, int) -> bool` | a function |
| structs and enums | see below |

**Operators**, from loosest to tightest:

| Operators | Works on |
|---|---|
| `\|\|` | conditions |
| `&&` | conditions |
| `==` `!=` | numbers, `bool`s, `string`s, pointers, and enums without values |
| `<` `>` `<=` `>=` | `int` |
| `+` `-` | `int`; `+` also joins two `string`s |
| `*` `/` `%` | `int` |
| `-x` `!x` `*x` | `int`, conditions, pointers |

A **condition** is a `bool`, a number (true unless it is 0), a `string` (true unless it is empty) or a
pointer (true unless it is `null`).

**Control flow** is `if`/`elif`/`else`, `while`, `break` and `continue`.

**Functions** return a value with `->`, or are written as a single expression. They can be called
before they are declared, but can't use top-level variables.

```he
fn max(a: int, b: int) -> int {
    if (a > b) { -> a }
    -> b
}

fn square(x: int) -> int = x * x
fn greet() = println("Hello!")
```

**Strings and lists** are indexed from 0. Going out of range stops the program with an error that
says where, and so do using a null pointer and dividing by zero.

```he
let s = "hello"
println(s.len)         // 5
println(s[0])          // h
println(s[1:3] + "!")  // el!  (`s[:3]` and `s[1:]` work too)

let xs = [1, 2]
let empty: list<string> = []
xs.push(3)
xs[0] = xs.pop()
println(xs.len)        // 2
```

**Conversions** are written `int(x)`, `byte(x)` and `string(x)`. `string` takes a number, `bool` or
`list<byte>`. `byte` keeps only the lowest 8 bits.

**Structs** are copied when you assign or pass them. `new` puts a copy of a value on the heap and
returns a pointer to it. Nothing is ever freed.

```he
struct Node {
    value: int
    next: *Node
}

let last = new Node { value: 2, next: null }
let first = Node { value: 1, next: last }
first.next.value = 3   // `.` also works through a pointer
println(last.value)    // 3
```

**Enums** are one of several variants, which can have values. `match` takes them apart, and has to
handle every variant or have an `else`. It works on pointers to enums too.

```he
enum Shape {
    Circle(radius: int)
    Rect(width: int, height: int)
    Empty
}

fn area(shape: Shape) -> int {
    match (shape) {
        Rect(width, height) { -> width * height }
        Circle(r) { -> 3 * r * r }
        Empty { -> 0 }
    }
}

println(area(Shape.Rect(2, 5)))
```

**Other files** are loaded with `use`: `use "lexer.he"` is relative to the file it is in, and
`use <std.io>` is part of the standard library. They can only contain declarations. All files share
one namespace.

| Library | Contains |
|---|---|
| `<std.io>` | `read_file`, `write_file`, `eprint`, `eprintln` |
| `<std.os>` | `args`, `run` |
| `<std.string>` | `append`, `parse_int`, `is_digit`, `is_letter`, `is_space` |

`hlc` finds the library in the directory it was built from. Set `HELIUM_HOME` to use another one.

**C functions** can be declared with `extern fn`. Write C's `int` as `c_int`; it converts to and from
`int` automatically. A `string` is passed as a NUL-terminated copy.

```he
extern fn system(command: string) -> c_int
system("date")
```

**Built-in functions** are `print(x)`, `println(x)` and `exit(code)`.

**Escapes** in strings and characters are `\n`, `\t`, `\r`, `\0`, `\"`, `\'` and `\\`.

**Newlines** end a statement, unless they are inside parentheses or square brackets, or follow an operator.

## Tests

```bash
python3 tests/run.py build/hlc         # everything
python3 tests/run.py build/hlc core    # only tests with "core" in their name
```

Each file in `tests/` lists its expected output, exit code or error in `//!` comments.

## Project structure

- `src/main.cpp` runs the stages below, then `clang`
- `src/tokenization.hpp` turns source text into tokens
- `src/loader.hpp` finds the files that a program uses
- `src/parser.hpp` turns tokens into a tree
- `src/checker.hpp` resolves names and checks types
- `src/generation.hpp` turns the tree into LLVM IR
- `std/` is the standard library, written in Helium
