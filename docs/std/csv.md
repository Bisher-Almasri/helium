# `<std.csv>`

Tables as comma-separated values (RFC 4180), as spreadsheets use them.

## Functions

### `parse`

```he
fn parse(text: string) -> list<list<string>>
```

The rows, each a list of cells. This accepts any text: a quote in the wrong place counts as itself.

### `to_string`

```he
fn to_string(rows: list<list<string>>) -> string
```
