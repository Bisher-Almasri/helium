# `<std.io>`

Files, stdin and stderr. For stdout, use the built-in print and println.

## Functions

### `read_file`

```he
fn read_file(path: string) -> Result<string, Error>
```

Reads a whole file.

### `read_lines`

```he
fn read_lines(path: string) -> Result<list<string>, Error>
```

Reads a whole file and splits it into lines.

### `write_file`

```he
fn write_file(path: string, text: string) -> Result<Nothing, Error>
```

Replaces the contents of a file, creating it if needed.

### `append_file`

```he
fn append_file(path: string, text: string) -> Result<Nothing, Error>
```

Adds to the end of a file, creating it if needed.

### `write_lines`

```he
fn write_lines(path: string, lines: list<string>) -> Result<Nothing, Error>
```

Writes lines to a file, each followed by a newline.

### `read_line`

```he
fn read_line() -> Maybe<string>
```

Reads a line from stdin, without its line ending. It is None at the end of the input.

### `prompt`

```he
fn prompt(question: string) -> Maybe<string>
```

Asks a question and reads the answer.

### `read_input`

```he
fn read_input() -> string
```

Reads everything that is left on stdin.

### `flush`

```he
fn flush()
```

Makes output from print show up now, even if there is no newline yet.

### `eprint`

```he
fn eprint(text: string)
```

### `eprintln`

```he
fn eprintln(text: string)
```
