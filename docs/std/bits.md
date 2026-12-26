# `<std.bits>`

Working with single bits of an int, which is a 64-bit two's complement number. The operators `&`, `|`, `^`, `~`,
`<<` and `>>` do most of it.

## Functions

### `power_of_two`

```he
fn power_of_two(count: int) -> int
```

2 to the power of `count`, which is 0 to 63. For 63, that is the sign bit.

### `shift_right_unsigned`

```he
fn shift_right_unsigned(a: int, count: int) -> int
```

`>>` fills the top with copies of the sign bit. This fills it with zeros. `count` is 0 to 63.

### `has`

```he
fn has(a: int, index: int) -> bool
```

Bits are numbered from 0, the lowest, to 63.

### `set`

```he
fn set(a: int, index: int) -> int
```

### `clear`

```he
fn clear(a: int, index: int) -> int
```

### `count`

```he
fn count(a: int) -> int
```

How many bits are 1.

### `rotate_right_32`

```he
fn rotate_right_32(a: int, count: int) -> int
```

Moves the bits of a 32-bit number to the right. The ones that fall off come back at the left. `count` is 0 to 32.

### `wrapping_add`

```he
fn wrapping_add(a: int, b: int) -> int
```

### `wrapping_subtract`

```he
fn wrapping_subtract(a: int, b: int) -> int
```

### `wrapping_multiply`

```he
fn wrapping_multiply(a: int, b: int) -> int
```
