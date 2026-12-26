# `<std.fs>`

Files and directories. To read and write files, see \<std.io>.

## Functions

### `exists`

```he
fn exists(path: string) -> bool
```

Whether there is anything at `path`. For a link, that means what it leads to.

### `is_dir`

```he
fn is_dir(path: string) -> bool
```

### `is_file`

```he
fn is_file(path: string) -> bool
```

Whether there is something other than a directory at `path`.

### `is_link`

```he
fn is_link(path: string) -> bool
```

### `size`

```he
fn size(path: string) -> Result<int, Error>
```

In bytes.

### `delete`

```he
fn delete(path: string) -> Result<Nothing, Error>
```

Deletes a file, or a link, but not what the link leads to.

### `delete_dir`

```he
fn delete_dir(path: string) -> Result<Nothing, Error>
```

Deletes a directory, which has to be empty.

### `move`

```he
fn move(from: string, to: string) -> Result<Nothing, Error>
```

Renames or moves a file or directory. This replaces a file that is already at `to`. It can't move
anything to another disk.

### `copy`

```he
fn copy(from: string, to: string) -> Result<Nothing, Error>
```

Copies the contents of a file, replacing a file that is already at `to`. Its permissions aren't copied.

### `make_dir`

```he
fn make_dir(path: string) -> Result<Nothing, Error>
```

### `make_dirs`

```he
fn make_dirs(path: string) -> Result<Nothing, Error>
```

Also makes the directories that `path` is in, if needed. It is fine if they all exist already.

### `list_dir`

```he
fn list_dir(path: string) -> Result<list<string>, Error>
```

The names of everything in a directory, sorted. `.` and `..` aren't included.

### `list_files`

```he
fn list_files(path: string) -> Result<list<string>, Error>
```

The paths of all files in a directory and the directories in it. Links are listed, but not followed.
Directories in it that can't be read are left out.
