# `<std.random>`

Random numbers for games, tests and simulations. They can be predicted, so don't use them for passwords
or keys.

## Types

### `Random`

```he
struct Random {
    state: int
}
```

#### `Random.bits`

```he
fn Random.bits(self: *Random) -> int
```

32 random bits: from 0 to 4294967295.

#### `Random.between`

```he
fn Random.between(self: *Random, low: int, high: int) -> int
```

From `low` up to, but not including, `high`.

#### `Random.fraction`

```he
fn Random.fraction(self: *Random) -> float
```

From 0.0 up to, but not including, 1.0.

#### `Random.flip`

```he
fn Random.flip(self: *Random) -> bool
```

#### `Random.chance`

```he
fn Random.chance(self: *Random, percent: int) -> bool
```

True `percent` out of 100 times.

#### `Random.shuffle`

```he
fn Random.shuffle<T>(self: *Random, xs: list<T>)
```

Puts the list itself in a random order.

## Functions

### `from_seed`

```he
fn from_seed(seed: int) -> *Random
```

The same seed always gives the same numbers.

### `new_random`

```he
fn new_random() -> *Random
```

Different numbers every time.
