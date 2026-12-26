# `<std.path>`

Taking file paths apart and putting them together. These only look at the text; for the files
themselves, see \<std.fs>.

## Functions

### `is_absolute`

```he
fn is_absolute(path: string) -> bool
```

### `join`

```he
fn join(a: string, b: string) -> string
```

join\_path("a", "b") is "a/b". If `b` is absolute, the result is just `b`.

### `base_name`

```he
fn base_name(path: string) -> string
```

The last part: base\_name("a/b.txt") is "b.txt".

### `dir_name`

```he
fn dir_name(path: string) -> string
```

Everything before the last part: dir\_name("a/b.txt") is "a", and dir\_name("b.txt") is ".".

### `extension`

```he
fn extension(path: string) -> string
```

What comes after the last dot of the name, with the dot: ".txt". A name like ".gitignore" has none.

### `stem`

```he
fn stem(path: string) -> string
```

The name without its extension: stem("a/b.txt") is "b".

### `with_extension`

```he
fn with_extension(path: string, new_extension: string) -> string
```

with\_extension("a/b.he", ".ll") is "a/b.ll".

### `normalize`

```he
fn normalize(path: string) -> string
```

Removes `.`, `..` and extra slashes: normalize\_path("a//b/../c/.") is "a/c". This can change which file
a path leads to if one of the directories is a link.
