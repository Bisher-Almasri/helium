# `<std.flags>`

Reading command-line options:

    let options = flags.parse(os.args(), ["output"])
    if (options.has("verbose")) { ... }
    let output = options.get_or("output", "a.out")
    let files = options.rest

## Types

### `Flags`

```he
struct Flags {
    values: Map<string, string> // without the dashes; "" for an option without a value
    rest: list<string>          // the arguments that aren't options
    missing: list<string>       // options at the very end that need a value, but have none
}
```

#### `Flags.has`

```he
fn Flags.has(self: Flags, name: string) -> bool
```

#### `Flags.get`

```he
fn Flags.get(self: Flags, name: string) -> Maybe<string>
```

#### `Flags.get_or`

```he
fn Flags.get_or(self: Flags, name: string, fallback: string) -> string
```

#### `Flags.unknown`

```he
fn Flags.unknown(self: Flags, known: list<string>) -> list<string>
```

The options that aren't in `known`, for an error message.

## Functions

### `parse`

```he
fn parse(arguments: list<string>, with_value: list<string>) -> Flags
```

Understands `--name`, `--name=value`, `-n`, and for the names in `with_value` also `--name value`.
Anything after `--` isn't an option, and neither is `-` itself. The first argument is skipped, since it
is the program. If an option is given twice, the last one counts.
