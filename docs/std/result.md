# `<std.result>`

What a function returns if it can fail. `match` makes sure that both cases are handled, and `?` passes an error
on to the caller:

    fn count_lines(path: string) -> Result<int, Error> = Result.Ok(io.read_lines(path)?.len)

The compiler warns about a Result that is ignored. If it really doesn't matter, write `let _ = ...`.

## Types

### `Error`

```he
struct Error {
    kind: ErrorKind
    message: string
}
```

The error that the whole library uses, so that errors from different libraries fit together. `kind` is for the
program, and `message` for people: "can't read `x`: No such file or directory".

    match (io.read_file(path)) {
        Ok(text) { ... }
        Failed(error) {
            if (error.kind == ErrorKind.NotFound) { ... } else { println(error.message) }
        }
    }

### `Nothing`

```he
struct Nothing {}
```

For a function that has nothing to return if it works: Result\<Nothing, Error>.

### `Result`

```he
enum Result<T, E> {
    Ok(value: T)
    Failed(error: E)
}
```

#### `Result.or`

```he
fn Result.or<T, E>(self: Result<T, E>, fallback: T) -> T
```

The value, or `fallback` if there was an error.

#### `Result.is_ok`

```he
fn Result.is_ok<T, E>(self: Result<T, E>) -> bool
```

#### `Result.error`

```he
fn Result.error<T, E>(self: Result<T, E>) -> Maybe<E>
```

### `ErrorKind`

```he
enum ErrorKind {
    NotFound      // there is no such file, directory or program
    NotAllowed    // the user may not do this
    AlreadyExists
    Invalid       // text that isn't what it should be, such as a number or JSON
    Other
}
```

There may be more kinds later, so have an `else` when you match them.

## Functions

### `failed`

```he
fn failed<T>(kind: ErrorKind, message: string) -> Result<T, Error>
```

For your own functions: `-> failed(ErrorKind.Invalid, "the size is negative")`

### `done`

```he
fn done<E>() -> Result<Nothing, E>
```
