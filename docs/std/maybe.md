# `<std.maybe>`

A value that may be missing. `match` makes sure that both cases are handled.

## Types

### `Maybe`

```he
enum Maybe<T> {
    Some(value: T)
    None
}
```

#### `Maybe.or`

```he
fn Maybe.or<T>(self: Maybe<T>, fallback: T) -> T
```

The value, or `fallback` if it is missing.

#### `Maybe.is_some`

```he
fn Maybe.is_some<T>(self: Maybe<T>) -> bool
```

#### `Maybe.or_null`

```he
fn Maybe.or_null<T>(self: Maybe<*T>) -> ?*T
```

A pointer that is null if there is nothing.
