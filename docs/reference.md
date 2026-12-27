# The Helium language

This describes Helium 1.0: how a program is written, what it means, and what happens in the corner cases. To learn the
language, start with the [tutorial](tutorial.md). The library has a [reference of its own](std/README.md).

If the compiler does something else than what it says here, one of the two has a bug.
[Compatibility](compatibility.md) says what will stay the same in later versions.

- [How to read this](#how-to-read-this)
- [Source text](#source-text)
- [Programs and files](#programs-and-files)
- [Types](#types)
- [Variables and constants](#variables-and-constants)
- [Expressions](#expressions)
- [Statements](#statements)
- [Functions](#functions)
- [Structs](#structs)
- [Enums](#enums)
- [Generics](#generics)
- [Pointers and null](#pointers-and-null)
- [Errors](#errors)
- [Memory](#memory)
- [C functions](#c-functions)
- [Tests](#tests)
- [Limits](#limits)

## How to read this

The grammar is in blocks like this one:

```
let = "let" name [ ":" ( type | "auto" ) ] "=" expression
```

Text in quotes is written as it is. `[ x ]` may be left out, `{ x }` can be repeated any number of times, also none, and
`x | y` is one of the two.

A program is **rejected** if the compiler reports an error, so that it never runs. It **stops** if there is an error
while it runs: then it writes a message to its error output, and ends with exit code 1.

## Source text

A file is read as bytes. Text in strings and comments is usually UTF-8, but Helium doesn't check that. Spaces, tabs
and carriage returns separate words, and mean nothing else.

**Comments** go from `//` to the end of the line, or from `/*` to the next `*/`. The second kind can't contain itself.

**Names** start with a letter or `_`, and go on with letters, digits and `_`. Only the letters of ASCII count. Upper
and lower case are different. These words are taken:

```
auto   bool    break  byte     c_double  c_func  c_int  const  continue  elif    else  enum
exit   extern  false  float    fn        for     func   if     int       let     match new
null   print   println  pub    string    struct  true   use    void      while
```

`list`, `test`, `in` and `as` only mean something in certain places, and can be names in others.

**Numbers** are decimal. An `int` is digits: `42`. A `float` has digits on both sides of a dot, or an exponent, or both:
`1.5`, `2e10`, `6.02E-23`. A number that is too large for its type is rejected.

**Strings** are between `"`, and can go over several lines. These escapes stand for one byte each:

| Escape | Byte | Escape | Byte |
|---|---|---|---|
| `\n` | newline | `\"` | `"` |
| `\t` | tab | `\'` | `'` |
| `\r` | carriage return | `\\` | `\` |
| `\0` | zero | `\{` `\}` | `{` `}` |

A `{` starts an expression, which ends at its `}` on the same line. The value becomes part of the string. It can be
anything that `string(x)` takes. `{}` is just those two characters, and a `}` alone needs no escape.

**Characters** are between `'`, and are of type `byte`. So `'é'` is rejected, since it is two bytes in UTF-8.

**Newlines** end a statement, except:

- inside of parentheses and square brackets, but not in the braces of a struct or function in there
- after an operator, a comma, or anything else that can't be the end

So an operator can be the last thing on a line, but not the first on the next one. Several statements can also be on the
same line, without anything between them.

```he
let sum = 1 +
    2
let same = (
    1
    + 2
)
println(sum == same)  println("done")
```
```output
true
done
```

## Programs and files

```
file        = { declaration | statement }
declaration = use | [ "pub" ] ( function | extern | struct | enum | const ) | test
use         = "use" ( string | "<" name { "." name } ">" ) [ "{" name { [ "," ] name } "}" | "as" name ]
```

The file that is run can have statements between its declarations. They are executed from top to bottom, and then the
program ends with exit code 0. A function called `main` is nothing special.

Declarations can be in any order: a function can use another one, or a type, from further down.

**`use`** makes what is in another file available. `use "shapes.he"` looks for a path relative to the file it is in, and
`use <std.io>` for `std/io.he` in the library. The files that are used can only contain declarations. Two files can use
each other. A file is loaded once, no matter how many others use it.

| Written as | Gives access to |
|---|---|
| `use <std.path>` | `path.join` and everything else that is `pub`, by the name of the file |
| `use <std.path> as paths` | `paths.join`, by another name |
| `use <std.path> { join, stem }` | `join` and `stem`, and nothing else |

A file can be used in several of these ways at once. What isn't marked `pub` can only be used in its own file. Fields and
variants don't need `pub`: they can be used wherever their type can. Tests can't be `pub`.

```he
// shapes.he
pub struct Square { side: int }
pub fn area(square: Square) -> int = times(square.side, square.side)
fn times(a: int, b: int) -> int = a * b
```

```he
use "shapes.he"
use <std.math> { max }
println(shapes.area(shapes.Square { side: max(2, 3) }))
```
```output
9
```

**Names** of functions and constants are separate from those of types, so a function can have the name of a struct. In a
file, two functions, types or constants can't have the same name. There is no overloading. A variable hides a function,
constant or file with the same name.

## Types

```
type     = "int" | "float" | "byte" | "bool" | "string" | "list" "<" type ">"
         | [ "?" ] "*" type
         | "func" "(" [ type { "," type } ] ")" [ "->" type ]
         | [ name "." ] name [ "<" type { "," type } ">" ]
```

| Type | Values | Copies |
|---|---|---|
| `int` | whole numbers from -2⁶³ to 2⁶³ - 1 | are independent |
| `float` | 64-bit floating-point numbers, as in IEEE 754 | are independent |
| `byte` | 0 to 255 | are independent |
| `bool` | `true` and `false` | are independent |
| `string` | any number of bytes, which can't change | can't be told apart |
| `list<T>` | any number of `T`s | share their items |
| `*T` | where a `T` is in memory, never `null` | point to the same `T` |
| `?*T` | the same, or `null` | point to the same `T` |
| `func(A) -> B` | a function | share the variables they use |
| a struct | a value for each field | are independent, but each field is copied as described here |
| an enum | one of its variants, and its values | the same |

Types never convert by themselves, with two exceptions: a `byte` counts as an `int` in arithmetic and comparisons, and
a `*T` can be used where a `?*T` is expected. So `let x: float = 1` is rejected, and also `let b: byte = 65`.

**Conversions** are written like calls:

| Conversion | Takes | Result |
|---|---|---|
| `int(x)` | numbers, `bool` | a `float` is rounded towards zero; the program stops if it doesn't fit, or is `nan`. `true` is 1 |
| `float(x)` | numbers | the closest one, since a `float` has only 53 bits for its digits |
| `byte(x)` | numbers | the lowest 8 bits: `byte(321)` is 65 |
| `string(x)` | numbers, `bool`, `string` | the text that `print` would write. A `byte` is a character |
| `string(xs)` | `list<byte>` | text with those bytes |
| `string(p, n)` | `*byte`, `int` | the `n` bytes in memory at `p`, which aren't copied |

`<std.string>` has functions that turn text into numbers.

A `float` is shown with the fewest digits that give the same number when read again, and always as a `float`: `1.0`,
`0.1`, `1e+16`, `inf`, `-inf`, `nan`.

## Variables and constants

```
let   = "let" name [ ":" ( type | "auto" ) ] "=" expression
const = "const" name [ ":" type ] "=" expression
```

**`let`** makes a variable, which always starts with a value. Its type is that of the value, unless there is another
one. `auto` is the same as leaving it out. Some values have no type of their own, so they need one from somewhere: `[]`,
`null`, a generic variant such as `Maybe.None`, and functions without the types of their parameters.

```he error
let xs = []
let p = null
```
```output
example.he:1:10: error: can't tell what type this list has; write it out, as in `let xs: list<int> = []`
  1 | let xs = []
    |          ^
example.he:2:9: error: can't tell what type this `null` has; write it out, as in `let p: ?*int = null`
  2 | let p = null
    |         ^
```

A variable exists from the statement after its `let` to the end of the braces it is in. In inner braces, another one can
have the same name, and hides it. In the same ones, that is an error. `let y = y + 1` uses the outer `y`.

`_` as a name means that you don't need the value. It can be used many times, and can't be read.

**Top-level variables** can only be used by statements at the top level, and by functions without a name there. Other
functions get what they need as parameters.

```he error
let greeting = "Hello"
fn greet() = println(greeting)
```
```output
example.he:2:22: error: `greeting` is a top-level variable, which functions can't use; pass it as a parameter
  2 | fn greet() = println(greeting)
    |                      ^
```

**`const`** gives a name to a value that is known when the program is compiled. It can be used everywhere in its file,
also before its declaration. The value can have literals, operators, conversions, strings with expressions in them, enum
variants without values, and other constants. It can't have calls, lists, structs or pointers. Errors in it, such as a
division by zero, are found by the compiler.

## Expressions

```
expression = unary { operator unary }
unary      = ( "-" | "!" | "~" | "*" | "new" ) unary | term { suffix }
suffix     = "(" [ arguments ] ")" | "[" expression "]" | "[" [ expression ] ":" [ expression ] "]" | "." name | "?"
arguments  = expression { "," expression } [ "," ]
term       = number | string | character | "true" | "false" | "null" | name | "(" expression ")"
           | "[" [ arguments ] "]" | struct_value | closure
           | ( "int" | "float" | "byte" | "string" ) "(" arguments ")"
           | ( "print" | "println" | "exit" ) "(" expression ")"
```

**Order.** Everything is evaluated from left to right: the parts of an operator, the arguments of a call, and the items
of a list. The one exception is an assignment, `a = b`, which evaluates `b` first.

**Operators**, from loosest to tightest. Those on the same line group from the left: `a - b - c` is `(a - b) - c`.

| Operators | Works on | Result |
|---|---|---|
| `\|\|` | conditions | `bool` |
| `&&` | conditions | `bool` |
| `==` `!=` | two of the same type, see below | `bool` |
| `<` `>` `<=` `>=` | `int`, `byte`, `float` | `bool` |
| `\|` | `int`, `byte` | `int` |
| `^` | `int`, `byte` | `int` |
| `&` | `int`, `byte` | `int` |
| `<<` `>>` | `int`, `byte` | `int` |
| `+` `-` | `int`, `byte`, `float`; `+` also joins two strings | `int`, `float` or `string` |
| `*` `/` `%` | `int`, `byte`, `float` | `int` or `float` |

`&` binds tighter than `==`, unlike in C, so `x & 1 == 0` does what it looks like.

- An `int` and a `float` don't mix. Convert one of them.
- If the result of `+`, `-`, `*`, `/` or a negation doesn't fit in an `int`, the program stops.
- `/` on `int`s rounds towards zero, and `%` has the sign of the left side: `-7 / 2` is `-3`, and `-7 % 2` is `-1`.
  Dividing by zero stops the program.
- On `float`s, nothing stops the program: `1.0 / 0.0` is `inf`, and `0.0 / 0.0` is `nan`.
- Shifts are by 0 to 63 bits, or the program stops. `<<` drops the bits that don't fit. `>>` keeps the sign.
- `&&` and `||` only evaluate the right side if the left side doesn't decide.

**Equality** works on numbers, `bool`s, strings, pointers, and structs and enums that are made of those. Strings are equal
if their bytes are, structs if all of their fields are, and enums if they are the same variant with equal values. Pointers
are equal if they point to the same place, whatever is there. Lists and functions can't be compared, and neither can a `T`
in generic code. `nan` isn't equal to anything, also not to itself. `0.0 == -0.0` is true.

**Conditions** are what `if`, `while`, `!`, `&&` and `||` take:

| Type | Is true |
|---|---|
| `bool` | if it is `true` |
| `int`, `byte` | unless it is 0 |
| `string` | unless it is empty |
| `?*T` | unless it is `null` |

**Indexes** start at 0. `s[i]` is a `byte` of a string, and `xs[i]` an item of a list. `s[from:to]` is the part of a
string from `from` up to but not including `to`. Without `from`, it starts at the beginning, and without `to`, it goes on
to the end. An index that is out of range stops the program, also a negative one, and a slice that ends before it
starts. Lists have no slices; use `list.slice` from `<std.list>`.

```he fails
let xs = [1, 2, 3]
println(xs[xs.len - 1])
println(xs[xs.len])
```
```output
3
example.he:3:12: runtime error: index 3 is out of range (the length is 3)
```

**Fields and methods.** `.` works on a value and through a pointer to one. These are built in:

| Field or method | Of | Result |
|---|---|---|
| `s.len` | `string`, `list<T>` | the number of bytes or items |
| `s.ptr` | `string` | a `*byte` to the first one, for C functions |
| `xs.push(x)` | `list<T>` | nothing; adds an item at the end |
| `xs.pop()` | `list<T>` | the last item, after removing it. If there is none, the program stops |

**`print(x)`** writes a number, `bool`, `byte` or string, and `println(x)` a newline after it. A `byte` is written as a
character. **`exit(code)`** ends the program. The system only keeps the lowest 8 bits of the code.

**Lists** are written `[1, 2, 3]`. All items have the same type, which is that of the first one unless something else
says which.

## Statements

```
scope     = "{" { statement } "}"
statement = let | scope | "break" | "continue"
          | expression
          | expression ( "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "&=" | "|=" | "^=" | "<<=" | ">>=" ) expression
          | "->" [ expression ]
          | "if" "(" expression ")" scope { "elif" "(" expression ")" scope } [ "else" scope ]
          | "while" "(" expression ")" scope
          | "for" "(" name [ "," name ] "in" expression [ ".." expression ] ")" scope
          | match
```

**Expressions** can be statements if they do something: calls, and `?`. `1 + 2` on its own is rejected.

**Assignments** change a variable, a field, an item of a list, or what a pointer points to. Parameters are variables too.
Strings, constants and `len` can't be assigned to. `x += 1` is the same as `x = x + 1`, but evaluates `x` only once. The
result has to have the type of `x`, so `+=` doesn't work on a `byte`.

**`while`** repeats its scope while the condition is true.

**`for`** goes through:

- a range: `for (i in 0..10)` is 0 to 9. Both ends are evaluated once, before the start. If the end isn't larger than
  the start, nothing happens.
- a list: a list can change during the loop, which ends when there is no item at the next index. So items that are added at
  the end are visited too.
- a string: its bytes.

With two names, as in `for (i, x in xs)`, the first is the index. A range has none. Each round has new variables, so changing
them doesn't change the loop or the list, and functions that use them each keep their own.

```he
let xs = [1, 2]
for (x in xs) {
    if (x == 2) { xs.push(3) }
    x *= 10
    print("{x} ")
}
println(xs.len)
```
```output
10 20 30 3
```

**`break`** ends the innermost loop, and **`continue`** goes on with its next round.

**`->`** returns from a function. The value has to start on the same line. At the top level, there is no function to
return from; use `exit(0)`.

**`match`** is described with [enums](#enums).

## Functions

```
function   = "fn" [ name "." ] name [ type_names ] "(" [ parameter { "," parameter } [ "," ] ] ")" [ "->" type ]
             ( scope | "=" expression )
parameter  = name ":" type
closure    = "fn" "(" [ name [ ":" type ] { "," name [ ":" type ] } [ "," ] ] ")" [ "->" type ] ( scope | "=" expression )
type_names = "<" name { "," name } ">"
```

Without `->`, a function has no result, which can also be written `-> void`. `fn f() = x` is short for
`fn f() { -> x }`, or for `fn f() { x }` if there is no result.

If there is a result, every path has to return one. The compiler counts `exit(...)` and an endless `while (true)` as the
end of a path, but not calls to other functions, such as `panic`.

Arguments are copied to the parameters, in the way that the [table of types](#types) says. So a function can add to a list
that it gets, but not change a caller's struct. For that, it needs a pointer.

**A function is a value** if its name is used without a call. For a generic one, its type has to be known from where it is
used. `print`, `println`, `exit` and conversions aren't values.

**Functions without a name** can use the variables around them, and change them. Those variables live as long as the
function does. The types of the parameters and the result can be left out if they follow from where the function is used.

```he
fn counter() -> func() -> int {
    let count = 0
    -> fn () {
        count += 1
        -> count
    }
}
let first = counter()
let second = counter()
first()
println("{first()} {second()}")
```
```output
2 1
```

Such a function can't call itself through the variable that it is stored in, since that only exists after it.

**Methods** are functions that belong to a struct or enum: `fn Point.move(self: *Point, dx: int)`. They have to be in the
same file as the type. The first parameter can have any name, but its type is that type, or a pointer to it. In
`p.move(1)`, `p` becomes the first argument. If the method takes a pointer and `p` is a value, it gets a pointer to `p`
itself, so it can change it. If it takes a value and `p` is a pointer, it gets a copy.

A struct can't have a field and a method with the same name. If a field is a function, `p.f()` calls it.

## Structs

```
struct       = "struct" name [ type_names ] "{" { name ":" type [ "," ] } "}"
struct_value = [ name "." ] name "{" { name ":" expression [ "," ] } "}"
```

A value has to set each field once, in any order. They are evaluated in the order they are written. There are no
default values. A struct can't contain itself, but it can contain a pointer to itself, or a list.

```he
struct Point {
    x: int
    y: int
}

let a = Point { x: 1, y: 2 }
let b = a
b.x = 5
let p = new a
p.y = 7
println("{a.x} {b.x} {a.y} {p.y}")
println(*p == Point { y: 7, x: 1 })
```
```output
1 5 2 7
true
```

## Enums

```
enum    = "enum" name [ type_names ] "{" variant { [ "," ] variant } "}"
variant = name [ "(" { name ":" type [ "," ] } ")" ]
match   = "match" "(" expression ")" "{" { pattern scope } [ "else" scope ] "}"
pattern = name [ "(" name { "," name } ")" ] | number | character | string | "-" number
```

A variant is written `Shape.Circle(2.0)`, or `Shape.Empty` if it has no values. It always needs the name of its enum.

**`match`** on an enum, or on a pointer to one, runs the scope of its variant. The names in parentheses become variables
with the values, in order, and there has to be one for each. These are copies: changing them doesn't change the enum, and
changing the enum doesn't change them. Each variant can only appear once. All of them have to, unless there is an `else`.

**`match`** on an `int`, `byte` or `string` compares it with constants. Each value can only appear once, and there has to be
an `else`. It doesn't work on `float` and `bool`.

There is no falling through to the next scope, and `break` in a `match` ends the loop around it.

```he
const LIMIT = 10

enum Shape {
    Circle(radius: int)
    Rect(width: int, height: int)
    Empty
}

fn describe(shape: Shape) -> string {
    match (shape) {
        Circle(r) { -> "a circle of {r}" }
        Rect(w, h) { -> "{w} by {h}" }
        Empty { -> "nothing" }
    }
}

println(describe(Shape.Rect(2, 3)))
match (5 + 5) {
    LIMIT { println("the limit") }
    -1 { println("less than nothing") }
    else { println("something else") }
}
```
```output
2 by 3
the limit
```

## Generics

Functions, structs and enums can have names for types, in `<>`. Each use has a type for every one of them. For functions
and values, these always follow from the arguments, or from the type that is expected; they can't be written in a call.

```he
struct Pair<A, B> {
    first: A
    second: B
}

fn Pair.flip<A, B>(self: Pair<A, B>) -> Pair<B, A> = Pair { first: self.second, second: self.first }

fn apply<T, U>(xs: list<T>, change: func(T) -> U) -> list<U> {
    let result: list<U> = []
    for (x in xs) { result.push(change(x)) }
    -> result
}

println(Pair { first: 1, second: "a" }.flip().first)
println(apply([1, 2], fn (x) = "<{x}>")[1])
```
```output
a
<2>
```

Generic code is checked once, for any `T`. So it can store, pass and return one, but not add, compare or print it. If it
needs to, it has to take a function for that.

A method can also be for only one kind of a generic type, as in `fn Pair.sum(self: Pair<int, int>) -> int`.

## Pointers and null

`new x` puts a copy of `x` in memory of its own, and is a pointer to it. `*p` is the value that `p` points to. There is
no arithmetic with pointers, and no way to get one to a variable, except by calling a method that takes a pointer.
Such a pointer must not be kept after the method returns.

A `*T` is never `null`. A `?*T` may be, and has to be checked before it is used:

```he error
struct Node {
    value: int
    next: ?*Node
}

fn second(node: *Node) -> int = node.next.value
```
```output
example.he:6:33: error: `node.next` may be null; check it first, as in `if (node.next) { ... }`
  6 | fn second(node: *Node) -> int = node.next.value
    |                                 ^
```

Where a check says that it isn't `null`, it counts as a `*T`. This works for variables, and for fields of variables, such as
`a.b.c`. The checks are:

- `if (p)`, `while (p)`, `p != null` and `p == null`
- in the scopes that follow, and after an `if` or `while` whose scope can't be left at its end:
  `if (!p) { -> 0 }` makes sure that `p` isn't `null` below
- on the right side of `&&` and `||`: `p && p.value > 3`
- setting it to something that isn't `null`

Setting the variable or field to something that may be `null` ends it. So does a loop that does this further down, from
its start.

Another function might set a *field* to `null` between the check and its use, which the compiler can't see. So Helium looks at
fields again when they are used, and stops the program with `null pointer` if that has happened.

`not_null(p)` from `<std.assert>` turns a `?*T` into a `*T`, or stops the program.

## Errors

Functions that can fail return a `Result<T, E>`, from `<std.result>`. It is an enum with the variants `Ok(value: T)` and
`Failed(error: E)`. The library uses the struct `Error` for `E`.

`x?` is the value of an `Ok`. If `x` is `Failed`:

- in a function, that returns the error. So the function has to return a `Result` with the same type of error.
- at the top level, it stops the program after showing the error. In a test, the test fails.
  There, the error has to be a string, or have a field `message` that is one.

The compiler warns if a `Result` isn't used. `let _ = f()` says that this is on purpose.

```he fails
use <std.result> { Error, Result }
use <std.string>

fn double(text: string) -> Result<int, Error> {
    let number = string.parse_int(text)?
    -> Result.Ok(number * 2)
}

println(double("21")?)
println(double("many").or(0))
println(double("many")?)
```
```output
42
0
error: `many` isn't a whole number
```

What can't be handled this way stops the program: a bad index, an overflow, a division by zero, and what calls `panic`. The
message says where that happened, and which calls led there. With `--release`, it leaves the calls out.

```he fails
fn average(xs: list<int>) -> int {
    let sum = 0
    for (x in xs) { sum += x }
    -> sum / xs.len
}
println(average([]))
```
```output
example.he:4:12: runtime error: division by zero
  called from example.he:6:9
```

## Memory

A garbage collector frees what the program can't reach anymore, at any time that the program asks for more memory. There is
nothing that runs when a value is freed, so files have to be closed by hand. If the system has no more memory, the
program stops.

Helium programs run in one thread.

## C functions

```
extern = "extern" "fn" name "(" [ parameter { "," parameter } ] ")" [ "->" type ]
```

This declares a function that is written in C. The compiler can't check that the declaration is right. The program is
linked with the C library and its `libm`.

| In the declaration | In C | In Helium |
|---|---|---|
| `int` | `int64_t`, `size_t` | `int` |
| `c_int` | `int` | `int`; the program stops if it doesn't fit |
| `float`, `c_double` | `double` | `float` |
| `byte`, `bool` | `unsigned char`, `bool` | the same |
| `*T`, `?*T` | `T *` | the same; the program stops if C returns `NULL` for a `*T` |
| `string` | `const char *` | `string`; C gets a copy with a zero at the end |
| `c_func(*T) -> c_int` | a function pointer | the name of a function that was declared with `fn` |

A `string` as the result is copied up to its zero. Structs have the layout that they have in C. The garbage collector doesn't
look at memory that C has, so a pointer that only C knows can become invalid. `c_int`, `c_double` and `c_func` can only
be used in an `extern fn`.

```he
extern fn abs(x: c_int) -> c_int
extern fn getenv(name: string) -> ?*byte
println(abs(-5))
if (!getenv("NO_SUCH_VARIABLE")) { println("not set") }
```
```output
5
not set
```

## Tests

```
test = "test" string scope
```

`helium test` runs the tests in a file, each as a program of its own. They can use everything in the file, except for its
top-level variables and statements, which don't run. A test fails if it stops with an error, or if it ends with an exit
code that isn't 0. Other commands check tests, but leave them out of the program. The names have to be different, and
can't have expressions in them.

```he test
use <std.assert> { assert_int }

fn double(n: int) -> int = n * 2

test "doubles negative numbers" { assert_int(double(-2), -4) }
```

## Limits

The compiler rejects programs that go past these:

| What | Limit |
|---|---|
| Expressions, types and scopes inside of each other; `a + b + c` counts as two | 500 |
| Strings inside of the expressions of others | 50 |
| Names in one type, as in `Pair<int, list<int>>`, which has four | 100 |
| Values in a struct or enum, with those in its fields | 10,000 |
| Bytes in the text of a constant | 1,000,000 |
| Kinds of types that one generic function is used with | 1,000 |

Later versions may raise them, but not lower them.

How deep functions can call each other depends on the size of the stack, which the system decides: usually 8 MB, enough for
tens of thousands of calls. Past that, the system ends the program, without a message from Helium.
