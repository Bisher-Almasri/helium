# `<std.string>`

Working with text.

Strings never change, so `a + b` copies both. That is fine for a few parts. In a loop it copies everything so far each
time: adding one character 200,000 times that way copies 20 GB. Use `join` if the parts are in a list, and a
Builder for anything else:

    let out = string.new_builder()
    for (name in names) { out.add_line("- {name}") }
    print(out.to_string())

## Types

### `Builder`

```he
struct Builder {
    bytes: list<byte>
}
```

Text that is put together piece by piece. Copies of a Builder share their text.

#### `Builder.add`

```he
fn Builder.add(self: Builder, text: string)
```

#### `Builder.add_byte`

```he
fn Builder.add_byte(self: Builder, c: byte)
```

#### `Builder.add_line`

```he
fn Builder.add_line(self: Builder, text: string)
```

#### `Builder.len`

```he
fn Builder.len(self: Builder) -> int
```

#### `Builder.to_string`

```he
fn Builder.to_string(self: Builder) -> string
```

## Functions

### `new_builder`

```he
fn new_builder() -> Builder
```

### `append`

```he
fn append(out: list<byte>, text: string)
```

Adds text to the end of a list, for when there is one already.

### `is_digit`

```he
fn is_digit(c: byte) -> bool
```

### `is_letter`

```he
fn is_letter(c: byte) -> bool
```

### `is_space`

```he
fn is_space(c: byte) -> bool
```

### `parse_int`

```he
fn parse_int(text: string) -> Result<int, Error>
```

Reads a whole number, such as "42" or "-7". There can't be anything else in the text, and it has to fit in an int.

### `parse_float`

```he
fn parse_float(text: string) -> Result<float, Error>
```

Reads a number, such as "42", "-0.5" or "6.02e23". There can't be anything else in the text.

### `is_upper`

```he
fn is_upper(c: byte) -> bool
```

### `is_lower`

```he
fn is_lower(c: byte) -> bool
```

### `is_alphanumeric`

```he
fn is_alphanumeric(c: byte) -> bool
```

### `is_punctuation`

```he
fn is_punctuation(c: byte) -> bool
```

### `upper_byte`

```he
fn upper_byte(c: byte) -> byte
```

### `lower_byte`

```he
fn lower_byte(c: byte) -> byte
```

### `index_of`

```he
fn index_of(text: string, part: string) -> int
```

Where `part` first starts in `text`, or -1.

### `index_of_from`

```he
fn index_of_from(text: string, part: string, from: int) -> int
```

Like index\_of, but starts looking at `from`. The result still counts from the start of `text`.

### `last_index_of`

```he
fn last_index_of(text: string, part: string) -> int
```

Where `part` last starts in `text`, or -1.

### `contains`

```he
fn contains(text: string, part: string) -> bool
```

### `starts_with`

```he
fn starts_with(text: string, start: string) -> bool
```

### `ends_with`

```he
fn ends_with(text: string, end: string) -> bool
```

### `count`

```he
fn count(text: string, part: string) -> int
```

How often `part` occurs, without overlaps.

### `compare`

```he
fn compare(a: string, b: string) -> int
```

Negative if `a` comes before `b`, 0 if they are equal, and positive if it comes after. This compares
bytes, so capital letters come before small ones.

### `to_upper`

```he
fn to_upper(text: string) -> string
```

### `to_lower`

```he
fn to_lower(text: string) -> string
```

### `capitalize`

```he
fn capitalize(text: string) -> string
```

Makes the first letter a capital, and leaves the rest alone.

### `equals_ignore_case`

```he
fn equals_ignore_case(a: string, b: string) -> bool
```

### `trim_start`

```he
fn trim_start(text: string) -> string
```

### `trim_end`

```he
fn trim_end(text: string) -> string
```

### `trim`

```he
fn trim(text: string) -> string
```

### `remove_prefix`

```he
fn remove_prefix(text: string, start: string) -> string
```

Leaves the text alone if it doesn't start with `start`.

### `remove_suffix`

```he
fn remove_suffix(text: string, end: string) -> string
```

### `replace`

```he
fn replace(text: string, old: string, new_text: string) -> string
```

Replaces every `old`. If that is empty, there is nothing to replace.

### `repeat`

```he
fn repeat(text: string, count: int) -> string
```

Nothing, if `count` is 0 or less.

### `reverse`

```he
fn reverse(text: string) -> string
```

Reverses the bytes, so only use it on ASCII text.

### `pad_left`

```he
fn pad_left(text: string, width: int, fill: byte) -> string
```

Adds copies of `fill` at the start until the text is `width` bytes long. Longer text stays as it is.

### `pad_right`

```he
fn pad_right(text: string, width: int, fill: byte) -> string
```

### `pad_both`

```he
fn pad_both(text: string, width: int, fill: byte) -> string
```

Puts the text in the middle. If the space can't be divided evenly, more of it goes on the right.

### `split`

```he
fn split(text: string, separator: string) -> list<string>
```

Splits at every `separator`: split("a,,b", ",") is \["a", "", "b"]. If the separator is empty, the
result is the whole text.

### `split_lines`

```he
fn split_lines(text: string) -> list<string>
```

Splits into lines, without their line endings (\n or \r\n). A newline at the very end doesn't start
another line.

### `split_words`

```he
fn split_words(text: string) -> list<string>
```

Splits at any amount of space, so none of the words are empty.

### `join`

```he
fn join(parts: list<string>, separator: string) -> string
```

### `split_characters`

```he
fn split_characters(text: string) -> list<string>
```

Splits into characters, which are 1 to 4 bytes each. Any byte that isn't valid UTF-8 ends up in some
item too, so joining them always gives the original text.

### `utf8_encode`

```he
fn utf8_encode(code: int) -> string
```

The character with a Unicode code point: utf8\_encode(233) is "é". Numbers that aren't characters
become U+FFFD, the replacement character.
