# `<std.json>`

Reading and writing JSON (RFC 8259).

## Types

### `Entry`

```he
struct Entry {
    key: string
    value: Json
}
```

### `Json`

```he
enum Json {
    Null
    Bool(value: bool)
    Int(value: int)
    Float(value: float) // any number that isn't an int, or doesn't fit in one
    String(text: string)
    Array(items: list<Json>)
    Object(entries: list<Entry>)
}
```

#### `Json.get`

```he
fn Json.get(self: Json, key: string) -> Json
```

The value of a key, or Null if there is none, or if this isn't an object.

#### `Json.has`

```he
fn Json.has(self: Json, key: string) -> bool
```

#### `Json.items`

```he
fn Json.items(self: Json) -> list<Json>
```

The items of an array. Anything else has none.

#### `Json.is_null`

```he
fn Json.is_null(self: Json) -> bool
```

#### `Json.int_or`

```he
fn Json.int_or(self: Json, fallback: int) -> int
```

#### `Json.float_or`

```he
fn Json.float_or(self: Json, fallback: float) -> float
```

Works for ints too.

#### `Json.bool_or`

```he
fn Json.bool_or(self: Json, fallback: bool) -> bool
```

#### `Json.string_or`

```he
fn Json.string_or(self: Json, fallback: string) -> string
```

#### `Json.to_string`

```he
fn Json.to_string(self: Json) -> string
```

All on one line.

#### `Json.to_pretty_string`

```he
fn Json.to_pretty_string(self: Json) -> string
```

With every item on its own line, indented by two spaces for each level.

## Functions

### `quote`

```he
fn quote(text: string) -> string
```

Text as a JSON string, with the quotes.

### `parse`

```he
fn parse(text: string) -> Result<Json, Error>
```

If the text isn't JSON, the error says where: "expected `:` at line 2, column 8".
