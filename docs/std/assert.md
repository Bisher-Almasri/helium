# `<std.assert>`

Stopping the program when something is wrong. All of these print to stderr and exit with code 1.

## Functions

### `panic`

```he
fn panic(message: string)
```

### `assert`

```he
fn assert(ok: bool, message: string)
```

### `assert_int`

```he
fn assert_int(actual: int, expected: int)
```

### `assert_float`

```he
fn assert_float(actual: float, expected: float)
```

Two floats are rarely equal after a calculation. For those, use assert() with math.is\_close().

### `assert_bool`

```he
fn assert_bool(actual: bool, expected: bool)
```

### `assert_string`

```he
fn assert_string(actual: string, expected: string)
```

### `not_null`

```he
fn not_null<T>(pointer: ?*T) -> *T
```

For a pointer that can't be null, for a reason that the compiler doesn't know.
