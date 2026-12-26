# `<std.color>`

Colors and styles for text in a terminal. Check use\_color first, so that no codes end up in a file.

## Types

### `Color`

```he
enum Color {
    Black
    Red
    Green
    Yellow
    Blue
    Magenta
    Cyan
    White
    Gray
}
```

## Functions

### `use_color`

```he
fn use_color() -> bool
```

Whether stdout is a terminal, and the user hasn't turned colors off with NO\_COLOR (no-color.org).

### `colored`

```he
fn colored(text: string, color: Color) -> string
```

### `on_color`

```he
fn on_color(text: string, color: Color) -> string
```

### `bold`

```he
fn bold(text: string) -> string
```

### `dim`

```he
fn dim(text: string) -> string
```

### `italic`

```he
fn italic(text: string) -> string
```

### `underlined`

```he
fn underlined(text: string) -> string
```
