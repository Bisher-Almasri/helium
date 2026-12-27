<div align="center">
<img src="Logo.svg" alt="Helium Logo" width="100"/>

# Helium
</div>

A small programming language that compiles to native programs through [LLVM](https://llvm.org).
Start with the [tutorial](docs/tutorial.md), look things up in the [reference](docs/reference.md), and read
[what stays the same](docs/compatibility.md) in later versions. The [roadmap](ROADMAP.md) says how it got here.

## Example

```he
fn fib(n: int) -> int {
    if (n < 2) {
        -> n
    }
    -> fib(n - 1) + fib(n - 2)
}

for (i in 0..10) {
    println("fib({i}) = {fib(i)}")
}
```

## Installing

You need `clang`. On macOS, it comes with Xcode's command line tools: `xcode-select --install`. On Linux, your
distribution has a package for it, such as `sudo apt install clang`.

With [Homebrew](https://brew.sh):

```bash
brew tap bisher-almasri/helium https://github.com/Bisher-Almasri/helium
brew install helium
```

Or download it for Linux from the [latest release](https://github.com/Bisher-Almasri/helium/releases/latest). Use
`helium-linux-arm64` if `uname -m` says `aarch64`:

```bash
curl -LO https://github.com/Bisher-Almasri/helium/releases/latest/download/helium-linux-x86_64.tar.gz
tar -xzf helium-linux-x86_64.tar.gz
sudo mv helium-linux-x86_64 /opt/helium
sudo ln -s /opt/helium/bin/helium /usr/local/bin/helium
```

It needs the C library of Ubuntu 22.04 or later. The same release has `helium-macos-arm64`, for Macs without Homebrew.

## Building

```bash
./bootstrap.sh
```

This makes `build/helium`. The compiler is [written in Helium](compiler), so the script downloads a released
one to compile it with. Then the result compiles itself twice more, to check that it comes out the same.

`./package.sh <new directory>` makes a faster one, together with the library, that can be moved anywhere.

## Usage

```bash
helium run example.he           # runs a program
helium build example.he         # writes the program, example, and example.ll with its LLVM IR
helium build -o hi example.he   # the same, but calls it hi
helium check example.he         # only looks for errors
helium test example.he          # runs the tests in it
helium fmt example.he           # fixes its indentation and spaces
helium doc -o docs example.he   # makes Markdown pages from the comments above what is `pub`
```

`test`, `fmt` and `doc` take any number of files and directories. `fmt` has no options, and keeps your line breaks.

Add `--release` to `run` or `build` for a faster program, which takes longer to build. Anything after the file
name in `helium run` goes to the program. `helium example.he` is short for `helium build example.he`.

With `--release`, errors while the program runs don't show how it got there.

All errors in a program are reported at once, unless there are syntax errors: those come first.

```
example.he:3:13: error: `nope` is not declared
  3 | let x = 1 + nope
    |             ^
```

**Editors** can use `helium lsp`, a language server. The [extension for VS Code](editors/vscode) does.

**Debuggers** can show the lines and variables of a program that was built with `--debug`:

```bash
helium build --debug example.he
lldb -o "command script import editors/lldb/helium.py" example
(lldb) breakpoint set --file example.he --line 5
(lldb) run
```

The script is only needed to show strings, lists and enums the way that Helium writes them.

`helium --dump tokens`, `--dump tree` and `--dump types` show what a stage of the compiler makes of a program.

There are larger programs in [`examples/`](examples): `wc.he` counts the words in files, `top_words.he` finds the most
common ones, and `n_body.he` moves planets. Three have over 1,000 lines each:

- [`chess/`](examples/chess) plays chess, and shows how many moves a position has
- [`query/`](examples/query) answers questions about CSV files that are asked in SQL
- [`site/`](examples/site) makes a website from Markdown files

## Language

This is an overview. The [reference](docs/reference.md) has all of the rules.

**Variables** get their type from their value, or from an annotation. An inner scope can reuse a name
from an outer one.

```he
let x = 42
let name: string = "helium"
x = x + 1
x += 1        // also -=, *=, /=, %=, &=, |=, ^=, <<= and >>=
```

**Constants** are declared at the top level with `const`, and can be used everywhere, also in functions. Their
value has to be known when the program is compiled: it can use literals, operators, conversions, enum variants
without values and other constants.

```he
const VERSION = 2
const TITLE = "Helium {VERSION}"
```

**Types**

| Type | Values |
|---|---|
| `int` | 64-bit whole numbers |
| `float` | 64-bit numbers with decimals, such as `1.5` and `6.02e23` |
| `byte` | 0 to 255, or a character such as `'a'`; counts as an `int` in arithmetic and comparisons |
| `bool` | `true` and `false` |
| `string` | text, which can't be changed |
| `list<T>` | a list that can grow; copies share their contents |
| `*T` | a pointer to a `T`, which is never `null` |
| `?*T` | a pointer to a `T`, or `null` |
| `func(int, int) -> bool` | a function |
| structs and enums | see below |

**Operators**, from loosest to tightest:

| Operators | Works on |
|---|---|
| `\|\|` | conditions |
| `&&` | conditions |
| `==` `!=` | numbers, `bool`s, `string`s, pointers, and structs and enums that are made of those |
| `<` `>` `<=` `>=` | `int`, `float` |
| `\|` | the bits of `int`s: or |
| `^` | exclusive or |
| `&` | and |
| `<<` `>>` | shifts by 0 to 63; `>>` keeps the sign |
| `+` `-` | `int`, `float`; `+` also joins two `string`s |
| `*` `/` `%` | `int`, `float` |
| `-x` `~x` `!x` `*x` | numbers, bits, conditions, pointers |

An `int` and a `float` don't mix: write `float(count) * 1.5`. `float`s aren't exact, so `0.1 + 0.2 == 0.3` is `false`;
compare them with `math.is_close`.

A **condition** is a `bool`, an `int` or `byte` (true unless it is 0), a `string` (true unless it is empty) or a
`?*T` (true unless it is `null`).

**Control flow** is `if`/`elif`/`else`, `while`, `for`, `break` and `continue`.

```he
for (x in [1, 2, 3]) { println(x) }                    // also goes through the bytes of a string
for (i, name in ["a", "b"]) { println("{i}: {name}") }
for (i in 0..10) { println(i) }                        // 0 to 9
```

Use `_` for a name that you don't need. A list can grow or shrink while you loop over it.

**Text** in a string that is between `{` and `}` is an expression, whose value becomes part of the string. It can
be a number, `bool`, `string` or byte. Write `\{` for an actual brace; `{}` is also just that.

```he
let z = 3
println("z = {z}, and one more is {z + 1}")
```

**Functions** return a value with `->`, or are written as a single expression. They can be called
before they are declared, but can't use top-level variables, only constants.

```he
fn max(a: int, b: int) -> int {
    if (a > b) { -> a }
    -> b
}

fn square(x: int) -> int = x * x
fn greet() = println("Hello!")
```

A **function without a name** is a value. It can use the variables around it, and change them. They stay alive for as
long as it does. Types that follow from where it is used can be left out:

```he
use <std.list>

let ages = [40, 7, 23]
let order = [0, 1, 2]
list.sort(order, fn (a, b) = ages[a] < ages[b])    // 1, 2, 0

fn counter() -> func() -> int {
    let count = 0
    -> fn () {
        count += 1
        -> count
    }
}
let next = counter()
println(next() + next())                           // 3

let half = fn (x: float) -> float = x / 2.0        // nothing else says what `x` is
```

**Strings and lists** are indexed from 0. Going out of range stops the program with an error that
says where, and how the program got there. So do dividing by zero, and arithmetic whose result
doesn't fit in an `int`. With `float`s, those give `inf` or `nan`.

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

**Conversions** are written `int(x)`, `float(x)`, `byte(x)` and `string(x)`. `string` takes a number, `bool` or
`list<byte>`. `byte` keeps only the lowest 8 bits. `int` rounds a `float` towards zero, and stops the program if it doesn't
fit.

**Structs** are copied when you assign or pass them. `new` puts a copy of a value on the heap and
returns a pointer to it. A garbage collector frees what the program can't reach anymore.

```he
struct Node {
    value: int
    next: ?*Node
}

let last = new Node { value: 2, next: null }
let first = Node { value: 1, next: last }
last.value = 3                                   // `.` also works through a pointer
if (first.next) { println(first.next.value) }    // 3
```

**Pointers that may be null** have a type of their own, `?*T`. Before you can use one, the program has to check it. Where
the check says that it isn't `null`, it counts as a `*T`:

```he
fn length(node: ?*Node) -> int {
    let count = 0
    while (node) {
        count += 1
        node = node.next
    }
    -> count
}

fn last_value(node: ?*Node) -> int {
    if (!node) { -> 0 }
    let last = node                              // so this is a *Node
    while (last.next) { last = last.next }
    -> last.value
}
```

This works for variables and their fields, with `if`, `while`, `!`, `&&`, `||` and comparisons with `null`. Setting them
to something else ends it, also for the start of a loop that does so further on. Another function may change a field after the check, so Helium looks at those again when
the program runs. If you know that a pointer isn't `null` for another reason, use `not_null(p)` from `<std.assert>`: it stops
the program if you are wrong.

**Enums** are one of several variants, which can have values. `match` takes them apart, and has to
handle every variant or have an `else`. It works on pointers to enums too. With numbers and strings, `match`
compares with constants, and needs an `else`.

```he
enum Shape {
    Circle(radius: float)
    Rect(width: float, height: float)
    Empty
}

fn area(shape: Shape) -> float {
    match (shape) {
        Rect(width, height) { -> width * height }
        Circle(r) { -> 3.14159 * r * r }
        Empty { -> 0.0 }
    }
}

println(area(Shape.Rect(2.0, 5.5)))

match (2 + 2) {
    4 { println("four") }
    else { println("something else") }
}
```

**Methods** are functions that belong to a struct or enum. The value before the dot becomes the first parameter:
a pointer to it or a copy of it, whichever the method asks for. If it is a pointer, the method can change the
original.

```he
struct Point {
    x: int
    y: int
}

fn Point.move(self: *Point, dx: int) { self.x += dx }
fn Point.is_origin(self: Point) -> bool = self.x == 0 && self.y == 0

let p = Point { x: -1, y: 0 }
p.move(1)
println(p.is_origin())  // true
```

Don't keep such a pointer after the method returns, unless the value was made with `new`: a variable is gone when
its function ends.

**Generics** work with any type. In a declaration, the names in `<>` stand for types; where it is used, Helium
works out which ones from the arguments, or from the type that the result should have.

```he
struct Pair<A, B> {
    first: A
    second: B
}

enum Maybe<T> {
    None
    Some(value: T)
}

fn find<T>(xs: list<T>, matches: func(T) -> bool) -> Maybe<T> {
    for (x in xs) {
        if (matches(x)) { -> Maybe.Some(x) }
    }
    -> Maybe.None
}

fn Pair.flip<A, B>(self: Pair<A, B>) -> Pair<B, A> = Pair { first: self.second, second: self.first }

let found = find([5, 20], fn (x) = x > 10)   // a Maybe<int>
let nothing: Maybe<string> = Maybe.None      // only the annotation says which type
println(Pair { first: 1, second: "a" }.flip().first)  // a
```

Generic code can't assume anything about a `T`: it can store, pass and return one, but not add, compare or print
it. Pass a function for that, like `matches` above.

**Other files** are loaded with `use`: `use "lexer.he"` is relative to the file it is in, and `use <std.io>` is part
of the standard library. They can only contain declarations. Each file has its own names, and other files only see
the ones that are marked `pub`.

```he
// shapes.he
pub struct Square { side: int }
pub fn area(square: Square) -> int = times(square.side, square.side)
fn times(a: int, b: int) -> int = a * b    // only for this file
```

```he
use "shapes.he"                    // shapes.area, shapes.Square
use <std.math> { max, min }        // just max and min
use <std.path> as paths            // paths.join, for when `path` is a variable

println(shapes.area(shapes.Square { side: max(2, 3) }))
```

Fields and enum variants can be used wherever their type can. Methods need `pub` too, and have to be in the same
file as their type. Two files may use each other.

**Errors** are values. A function that can fail returns a `Result`, which is `Ok` with a value or `Failed` with an
error:

```he
use <std.io>
use <std.result> { Error, ErrorKind, Result }
use <std.string>

fn read_number(path: string) -> Result<int, Error> {
    let text = io.read_file(path)?      // if this is Failed, return that
    -> string.parse_int(string.trim(text))
}

match (read_number("size.txt")) {
    Ok(size) { println("the size is {size}") }
    Failed(error) {
        if (error.kind == ErrorKind.NotFound) {
            println("there is no size yet")
        } else {
            println(error.message)       // such as: can't read `size.txt`: Permission denied
        }
    }
}
println(read_number("size.txt").or(10))
```

The library's errors have a `kind` for the program and a `message` for people. Your own functions can return
`failed(ErrorKind.Invalid, "...")`, or use any other type of error.

`?` takes the value out of an `Ok`, and returns a `Failed` to the caller. At the top level, it shows the error and
ends the program with exit code 1, if the error is a string or has a `message`. In a test, it makes the test fail. Helium warns if you ignore a `Result`; write `let _ = ...` if that is what you want.

**Tests** can be next to the code that they check. `helium test` runs each one as a program of its own, and the other
commands leave them out. A test fails if it stops with an error, as `assert_int` does, or with an exit code that isn't 0.
Its output is only shown if it fails.

```he
use <std.assert> { assert_int }

fn double(n: int) -> int = n * 2

test "doubles negative numbers" {
    assert_int(double(-2), -4)
}
```

**The library**

| Library | Contains |
|---|---|
| `<std.assert>` | `panic`, `assert`, `not_null`, `assert_int`, `assert_string`, `assert_float`, `assert_bool` |
| `<std.bits>` | `has`, `set`, `clear`, `count`, `shift_right_unsigned`, and `wrapping_add` and others, which may overflow |
| `<std.color>` | `colored`, `bold` and other terminal styles, `use_color` |
| `<std.compare>` | `int_is_less`, `float_is_less`, `string_is_less`, `same_int`, `same_string`: to pass to `list.sort` and others |
| `<std.csv>` | `parse`, `to_string` |
| `<std.encoding>` | hexadecimal, base64 and URL encoding: `hex_encode`, `hex_decode`, ... |
| `<std.flags>` | `parse` for command-line options, whose result has `has`, `get` and `get_or` |
| `<std.format>` | `fill("{} is {}", [...])`, `decimal(x, 2)`, `table`, `size`, `group_digits`, `to_hex`, `parse_base` |
| `<std.fs>` | `exists`, `is_dir`, `list_dir`, `list_files`, `make_dirs`, `copy`, `move`, `delete` |
| `<std.hash>` | `hash_string`, `hash_int`, `crc32`, `sha256` |
| `<std.io>` | `read_file`, `write_file`, `append_file`, `read_lines`, `read_line`, `prompt`, `eprintln` |
| `<std.json>` | `parse`, and `Json` with `get`, `items`, `int_or`, `float_or`, `to_string`, `to_pretty_string` |
| `<std.list>` | `sort(xs, is_less)`, `map`, `filter`, `find`, `insert`, `binary_search`, ..., `range`, `sum` |
| `<std.map>` | `Map<K, V>` and `Set<T>`: `string_map()`, `int_map()`, `string_set()`, `int_set()`, or `new_map` for other keys |
| `<std.math>` | for `int`s `min`, `max`, `abs`, `int_pow`, `int_sqrt`, `gcd`, `modulo`, `is_prime`; for `float`s `sqrt`, `pow`, `log`, `sin`, `floor`, `round`, `float_max`, `is_close`, `PI`, ... |
| `<std.maybe>` | `Maybe<T>`, with `or(fallback)` and `is_some()`, and `or_null()` for pointers |
| `<std.memory>` | `used` and `collect`, to measure how much memory a program needs |
| `<std.os>` | `args`, `run`, `capture`, `shell_quote`, `env`, `current_dir`, `platform` |
| `<std.path>` | `join`, `base_name`, `dir_name`, `extension`, `normalize` |
| `<std.queue>` | `Queue<T>` and `PriorityQueue<T>` |
| `<std.random>` | `new_random()` or `from_seed(1)`, whose result has `between`, `fraction`, `chance`, `shuffle` |
| `<std.result>` | `Error`, `ErrorKind`, `failed`, and `Result<T, E>` with `or(fallback)`, `is_ok()` and `error()`; `done()` if there is no value |
| `<std.string>` | `split`, `join`, `trim`, `replace`, `contains`, `index_of`, `pad_left`, `parse_int`, `parse_float`, `Builder`, ... |
| `<std.time>` | `now`, `timer_ms`, `sleep_ms`, dates in UTC, `format_timestamp`, `parse_timestamp` |

```he
use <std.compare> { string_is_less }
use <std.list>
use <std.map> { Map, string_map }

let ages: Map<string, int> = string_map()
ages.set("Ann", 40)
ages.set("Bob", 7)
println(ages.get("Cy").or(0))       // 0
let names = list.copy(ages.keys)
list.sort(names, string_is_less)
```

The [reference](docs/std/README.md) describes everything in it. It is made from the comments in [`std/`](std).

`helium` finds the library in the closest directory above itself that has `std` in it. Set `HELIUM_HOME` to
use another one.

**C functions** can be declared with `extern fn`. Write C's `int` as `c_int` and its
`double` as `c_double`; they convert to and from `int` and `float` automatically, and a number that doesn't fit in a
`c_int` stops the program. A `string` is passed as a NUL-terminated
copy. Write `?*T` for pointers that may be null. If a function returns null where its type is a `*T`, the program stops.

```he
extern fn system(command: string) -> c_int
extern fn getenv(name: string) -> ?*byte
system("date")
if (!getenv("EDITOR")) { println("no editor") }
```

C can also call Helium. A parameter of type `c_func` takes the name of a function that was declared with `fn`. Values
of type `func` don't work there, since C can't pass along the variables that they use.

```he
extern fn qsort(items: *int, count: int, size: int, compare: c_func(*int, *int) -> c_int)
fn compare(a: *int, b: *int) -> int = int(*a > *b) - int(*a < *b)
```

The garbage collector doesn't look at memory from C. If C code keeps a pointer after its function returned, keep one in
Helium too. What a C function allocates has to be freed with C's `free`. Helium code can only run in one thread.

**Built-in functions** are `print(x)`, `println(x)` and `exit(code)`.

**Escapes** in strings and characters are `\n`, `\t`, `\r`, `\0`, `\"`, `\'`, `\\`, `\{` and `\}`.

**Newlines** end a statement, unless they are inside parentheses or square brackets, or follow an operator.

## Tests

```bash
python3 tests/run.py                       # compiles and runs every program in tests/
python3 tests/run.py build/helium core     # only tests with "core" in their name
python3 tests/cli.py                       # checks the command line
python3 tests/dumps.py                     # compares the tokens, tree and types with the expected ones
python3 tests/docs.py                      # runs the examples in the tutorial and the reference
python3 tests/compatible.py                # checks that nothing is gone from the library
python3 tests/fuzz.py --seconds 60         # looks for input that crashes the compiler
node editors/vscode/spec/run.js            # the language server
```

`tests/compatible/` has programs that were written for a release. Never change those: they have to keep working.

Each file in `tests/` lists its input and expected output, exit code or error in `//!` comments. If you change
what `--dump` shows on purpose, run `python3 tests/dumps.py --update` and check the difference. After changing a comment or a function in `std/`, run
`helium doc -o docs/std std`. Helium's own source has the layout that `helium fmt` makes.

## Changing the compiler

`bootstrap.sh` starts from the *seed*: the LLVM IR of the release that `seed.txt` names. So `compiler/` and `std/`
can only use what that release supports. To use a new feature in the compiler itself, add it, release it, and then
use it.

To make a release:

1. Set `VERSION` in `compiler/helium.he` and the tag in `Formula/helium.rb`, and run `python3 tests/compatible.py --add`.
2. Publish a release with that version as its tag, such as `v1.0`, and attach `build/helium.ll`. It is the same on macOS and
   Linux. GitHub then adds the downloads for Linux and macOS.
3. Put its tag and the checksum of `helium.ll` in `seed.txt`.

To try a seed before releasing it, set `HELIUM_SEED` to its path.

The git tag `bootstrap` marks the last version that had a compiler written in C++, which can start from nothing.

## Project structure

The compiler is in `compiler/`:

- `compiler/helium.he` runs the stages below, then `clang`
- `compiler/errors.he` reports errors, with their place in the source
- `compiler/loader.he` finds the files that a program uses
- `compiler/tokens/` turns source text into tokens
- `compiler/parser/` turns tokens into a tree
- `compiler/tree/` is that tree: types, expressions, statements and declarations
- `compiler/checker/` resolves names and checks types
- `compiler/generator/` turns the tree into LLVM IR
- `compiler/dump.he` shows the tokens or the tree as text, for `--dump`
- `compiler/format.he` is `helium fmt`
- `compiler/describe.he` shows declarations and their comments, for `compiler/doc.he`, which is `helium doc`, and for editors
- `compiler/server/` is `helium lsp`

The rest:

- `std/` is the standard library, written in Helium, and `docs/std/` its reference
- `docs/` has the tutorial, the reference and the promise
- `website/` is the website, made with [SvelteKit](https://svelte.dev/docs/kit). It has the pages in `docs/` too, and a
  playground that compiles and runs programs in the browser. To work on it, run `./bootstrap.sh`, and then `npm install` and
  `npm run dev` in there. `npm test` runs the tests in `tests/` like the playground would
- `Formula/` is for Homebrew, and `package.sh` makes what can be downloaded
- `editors/vscode/` is the extension for VS Code
- `editors/lldb/` shows Helium's values in `lldb`

## License

Helium is licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): you may share and change
it if you give credit, but not for commercial purposes. See [`LICENSE`](LICENSE) for the exact terms.
