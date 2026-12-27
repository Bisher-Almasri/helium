# Helium in half an hour

This is for people who can already program in another language. It builds a small program step by step: one that reads
a list of expenses and says where the money went. At the end, you know enough to write your own. The
[reference](reference.md) has all of the details.

## Start

[Install Helium](../README.MD#installing), and save this as `hello.he`:

```he
println("Hello!")
```
```output
Hello!
```

Then run it:

```bash
helium run hello.he
```

There is no `main`: a program is executed from top to bottom. `helium build hello.he` makes a program that runs without
Helium.

## Variables and text

```he
let price = 12
let name = "coffee"
price += 3
println("{name} costs {price}")
println("two of them: {price * 2}")
```
```output
coffee costs 15
two of them: 30
```

`let` makes a variable, and its type comes from its value. You can change it, but only to something of the same type. What
is in braces in a string is an expression.

The basic types are `int`, `float`, `bool`, `string` and `byte`. They don't mix by themselves, so convert them:

```he
let total = 45
let count = 4
println(total / count)
println(float(total) / float(count))
```
```output
11
11.25
```

Newlines end statements, and there are no semicolons.

## Functions

```he
fn is_large(amount: int) -> bool {
    if (amount > 100) { -> true }
    -> false
}

fn show(amount: int) -> string = "{amount / 100}.{amount % 100}"

println(is_large(250))
println(show(1250))
```
```output
true
12.50
```

`->` returns a value. If a function is only one expression, write it after `=`. Parameters and results always
have their types, so you can see how to use a function from its first line.

But try `show(1205)`: it says `12.5`, and not `12.05`. Let's fix that with the library:

```he
use <std.string>

fn show(amount: int) -> string = "{amount / 100}.{string.pad_left(string(amount % 100), 2, '0')}"

println(show(1205))
```
```output
12.05
```

`use <std.string>` loads a part of the library, and `string.pad_left` is a function in it. The
[library's reference](std/README.md) lists all of them.

## Lists and loops

```he
let amounts = [1250, 480, 9900]
amounts.push(320)

let sum = 0
for (amount in amounts) { sum += amount }
println("{amounts.len} expenses, {sum} in all")

for (i, amount in amounts) {
    if (amount > 1000) { println("number {i + 1} is large") }
}
for (i in 0..3) { print("{i} ") }
println("")
```
```output
4 expenses, 11950 in all
number 1 is large
number 3 is large
0 1 2 
```

There also is `while (condition) { ... }`, and `break` and `continue` do what you expect. Conditions need parentheses, and
scopes always need braces. For more than one condition, use `if`, `elif` and `else`.

An index that doesn't exist stops the program, and says where:

```he fails
let amounts = [1250, 480]
println(amounts[2])
```
```output
example.he:2:17: runtime error: index 2 is out of range (the length is 2)
```

A list that is passed to a function, or stored somewhere else, is still the same list. Everything else is copied.

## Structs and methods

An expense is more than its amount:

```he
struct Expense {
    category: string
    amount: int
}

fn Expense.is_large(self: Expense) -> bool = self.amount > 1000

fn Expense.add_tip(self: *Expense, percent: int) {
    self.amount += self.amount * percent / 100
}

let dinner = Expense { category: "food", amount: 4000 }
dinner.add_tip(10)
println("{dinner.category}: {dinner.amount}")
println(dinner.is_large())
```
```output
food: 4400
true
```

A method belongs to a struct. `add_tip` changes the expense, so it takes a *pointer* to it: `*Expense`. `is_large` only looks,
so a copy is fine. You call both in the same way.

## Functions as values

Sorting needs to know what comes first. That is a function, and it doesn't need a name:

```he
use <std.list>

struct Expense {
    category: string
    amount: int
}

let expenses = [
    Expense { category: "food", amount: 1250 },
    Expense { category: "rent", amount: 90000 },
    Expense { category: "books", amount: 480 }
]

list.sort(expenses, fn (a, b) = a.amount > b.amount)
let large = list.filter(expenses, fn (e) = e.amount > 1000)
println("{expenses[0].category} is the most expensive")
println("{large.len} are large")
```
```output
rent is the most expensive
2 are large
```

`fn (a, b) = ...` is a function from the expenses to a `bool`. It can use the variables around it, and change them. Like all
lists, this one has items of only one type. `sort` and `filter` work with any.

## Enums

An enum is one of several things, and each can have values of its own:

```he
enum Period {
    Once
    Monthly
    Every(days: int)
}

fn times_per_year(period: Period) -> int {
    match (period) {
        Once { -> 1 }
        Monthly { -> 12 }
        Every(days) { -> 365 / days }
    }
}

println(times_per_year(Period.Monthly))
println(times_per_year(Period.Every(7)))
```
```output
12
52
```

`match` looks at which one it is, and gives names to the values in it. If you add a variant and forget to handle it
somewhere, the compiler tells you.

## When something isn't there

The library has two enums that you will see everywhere. A `Maybe` is `Some` value or `None`:

```he
use <std.map> { Map, string_map }

let totals: Map<string, int> = string_map()
totals.set("food", 1250)

match (totals.get("food")) {
    Some(amount) { println("food: {amount}") }
    None { println("no food") }
}
println("travel: {totals.get("travel").or(0)}")
```
```output
food: 1250
travel: 0
```

`string_map()` doesn't say what the values are, so `totals` needs its type written out. The other names in `<>` are
types too: this `Map` goes from a `string` to an `int`.

## When something goes wrong

A `Result` is `Ok` with a value, or `Failed` with an error. Text might not be a number, for example:

```he
use <std.result> { Error, ErrorKind, Result, failed }
use <std.string>

struct Expense {
    category: string
    amount: int
}

// Reads a line like `food 1250`.
fn parse(line: string) -> Result<Expense, Error> {
    let words = string.split_words(line)
    if (words.len != 2) { -> failed(ErrorKind.Invalid, "expected a category and an amount: `{line}`") }
    let amount = string.parse_int(words[1])?
    -> Result.Ok(Expense { category: words[0], amount: amount })
}

for (line in ["food 1250", "rent", "books many"]) {
    match (parse(line)) {
        Ok(expense) { println("{expense.amount} for {expense.category}") }
        Failed(error) { println(error.message) }
    }
}
```
```output
1250 for food
expected a category and an amount: `rent`
`many` isn't a whole number
```

Look at the `?`. `string.parse_int` returns a `Result`. If it is `Ok`, the `?` takes the number out of it. If it is
`Failed`, `parse` returns that error at once. So errors go up to whoever can do something about them, and you can see
each place where that happens.

## Pointers

`new` puts something in memory, where several places can share it. You need this for things that contain others of their
own kind:

```he
struct Category {
    name: string
    parent: ?*Category
}

fn full_name(category: *Category) -> string {
    let parent = category.parent
    if (!parent) { -> category.name }
    -> full_name(parent) + "/" + category.name
}

let food = new Category { name: "food", parent: null }
let coffee = new Category { name: "coffee", parent: food }
println(full_name(coffee))
```
```output
food/coffee
```

A `*Category` always points to one. A `?*Category` might be `null`, and the compiler makes you check it before you use it.
After the `if`, it knows that `parent` isn't `null`. You don't have to free anything.

## More than one file

Now put it all together. First, a file with what an expense is. Other files can use what is marked `pub`:

```he test
// expenses.he
use <std.assert> { assert_int, assert_string }
use <std.map> { Map, string_map }
use <std.result> { Error, ErrorKind, Result, failed }
use <std.string>

pub struct Expense {
    category: string
    amount: int
}

// Reads a line like `food 1250`.
pub fn parse(line: string) -> Result<Expense, Error> {
    let words = string.split_words(line)
    if (words.len != 2) { -> failed(ErrorKind.Invalid, "expected a category and an amount: `{line}`") }
    -> Result.Ok(Expense { category: words[0], amount: string.parse_int(words[1])? })
}

// How much was spent on each category
pub fn total(expenses: list<Expense>) -> Map<string, int> {
    let totals: Map<string, int> = string_map()
    for (e in expenses) { totals.set(e.category, totals.get_or(e.category, 0) + e.amount) }
    -> totals
}

pub fn show(amount: int) -> string = "{amount / 100}.{string.pad_left(string(amount % 100), 2, '0')}"

test "adds up each category" {
    let totals = total([Expense { category: "a", amount: 1 }, Expense { category: "a", amount: 2 }])
    assert_int(totals.get_or("a", 0), 3)
}

test "shows cents" { assert_string(show(1205), "12.05") }
```

The `test` blocks only run with `helium test expenses.he`:

```
expenses.he
  ok    adds up each category
  ok    shows cents
2 of 2 tests passed
```

Then the program. It reads lines until there are no more, and shows a table:

```he
// report.he
use <std.format>
use <std.io>
use <std.string>
use "expenses.he" { Expense, parse, show, total }

let expenses: list<Expense> = []
for (line in string.split_lines(io.read_input())) {
    if (string.trim(line) == "") { continue }
    match (parse(line)) {
        Ok(expense) { expenses.push(expense) }
        Failed(error) { io.eprintln(error.message) }
    }
}

let rows = [["Category", "Total"]]
let totals = total(expenses)
for (i, category in totals.keys) { rows.push([category, show(totals.values[i])]) }
print(format.table(rows))
```

```bash
helium build --release report.he
printf 'food 1250\nrent 90000\nfood 455\nbooks\n' | ./report
```

```
expected a category and an amount: `books`
Category  Total
food      17.05
rent      900.00
```

## Where to go from here

- The [reference](reference.md) has every rule, and what happens in the corner cases.
- The [library](std/README.md) has files, JSON, dates, random numbers and more.
- [`examples/`](../examples) has larger programs: a chess engine, SQL queries for CSV files, and a website generator.
- `helium fmt` gives your files the usual layout, and the [extension for VS Code](../editors/vscode) shows
  errors while you type.
