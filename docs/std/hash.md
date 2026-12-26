# `<std.hash>`

Turning text into numbers that identify it.

## Functions

### `hash_string`

```he
fn hash_string(text: string) -> int
```

A fast hash for tables, which is never negative. Don't store it: it may change between versions.

### `hash_int`

```he
fn hash_int(x: int) -> int
```

The same for a number

### `crc32`

```he
fn crc32(text: string) -> int
```

The CRC-32 checksum that zip, gzip and png use. It finds damaged data, not tampering.

### `sha256`

```he
fn sha256(text: string) -> string
```

The SHA-256 hash, as 64 hexadecimal digits.
