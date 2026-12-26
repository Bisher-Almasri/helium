# `<std.os>`

The command line, the environment and other programs. To end the program, use the built-in exit.

## Types

### `CommandResult`

```he
struct CommandResult {
    code: int      // as in run
    output: string // what it wrote to stdout
}
```

## Functions

### `args`

```he
fn args() -> list<string>
```

The command line. The first item is the program itself.

### `last_error`

```he
fn last_error() -> string
```

What the system says about the last C function that failed, such as "No such file or directory". This is for
files with their own `extern fn`. Call it right after the function, before anything else can fail.

### `failure`

```he
fn failure<T>(problem: string) -> Result<T, Error>
```

The same as an error. `problem` is what couldn't be done, such as "can't make `x`".

### `checked`

```he
fn checked(worked: bool, problem: string) -> Result<Nothing, Error>
```

For a C function that says whether it worked. `problem` is as in `failure`.

### `run`

```he
fn run(command: string) -> Result<int, Error>
```

Runs a shell command, waits for it, and returns its exit code. As in a shell, that is 128 plus the
signal if one killed it. It is only Failed if the shell couldn't be started.

### `capture`

```he
fn capture(command: string) -> Result<CommandResult, Error>
```

Runs a shell command and collects its output. Its stderr isn't included; add `2>&1` to the command if
you want that too.

### `shell_quote`

```he
fn shell_quote(text: string) -> string
```

Makes any text safe to put in a command, as a single argument: run("rm " + shell\_quote(path)).

### `env`

```he
fn env(name: string) -> Maybe<string>
```

The value of an environment variable.

### `env_or`

```he
fn env_or(name: string, fallback: string) -> string
```

### `set_env`

```he
fn set_env(name: string, value: string) -> Result<Nothing, Error>
```

Changes the environment of this program and the commands it runs.

### `remove_env`

```he
fn remove_env(name: string) -> Result<Nothing, Error>
```

### `current_dir`

```he
fn current_dir() -> Result<string, Error>
```

### `change_dir`

```he
fn change_dir(path: string) -> Result<Nothing, Error>
```

### `process_id`

```he
fn process_id() -> int
```

### `platform`

```he
fn platform() -> string
```

"macos", "linux", or another system's own name in lowercase.

### `architecture`

```he
fn architecture() -> string
```

The kind of processor: "arm64", "x86\_64", or another system's own name for it.
