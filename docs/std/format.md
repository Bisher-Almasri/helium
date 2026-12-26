# `<std.format>`

Turning values into text for people to read, and numbers in other bases.

## Functions

### `fill`

```he
fn fill(template: string, values: list<string>) -> string
```

Replaces each `{}` with the next value: format("{} is {}", \["x", string(42)]). Write `{{` and `}}` for
actual braces. There have to be exactly as many values as there are `{}`.

### `group_digits`

```he
fn group_digits(value: int) -> string
```

"1,234,567"

### `decimal`

```he
fn decimal(value: float, decimals: int) -> string
```

A float with this many decimals, rounded: decimal(2.0 / 3.0, 2) is "0.67".

### `fixed`

```he
fn fixed(value: int, decimals: int) -> string
```

Puts a decimal point before the last `decimals` digits: fixed(1234, 2) is "12.34". For amounts that are counted in
small units, like cents.

### `count`

```he
fn count(count: int, one: string, many: string) -> string
```

"1 file" or "2 files"

### `size`

```he
fn size(bytes: int) -> string
```

A number of bytes, in units of 1000: "999 B", "1.5 kB" or "2.0 GB". Rounded down.

### `table`

```he
fn table(rows: list<list<string>>) -> string
```

Lines up the columns of a table, with two spaces between them. The lines end in newlines.

### `to_base`

```he
fn to_base(value: int, base: int) -> string
```

Writes a number in base 2 to 36, with small letters: to\_base(255, 16) is "ff".

### `to_hex`

```he
fn to_hex(value: int) -> string
```

### `to_binary`

```he
fn to_binary(value: int) -> string
```

### `digit_value`

```he
fn digit_value(c: byte) -> int
```

The value of a digit, such as 11 for 'b' or 'B', or -1 if it isn't one.

### `parse_base`

```he
fn parse_base(text: string, base: int) -> Result<int, Error>
```

Reads a number in base 2 to 36, such as "ff" or "-FF". There can't be anything else in the text, including a prefix
like "0x", and it has to fit in an int.
