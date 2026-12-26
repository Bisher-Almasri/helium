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

### `bits`

```he
fn bits(random: *Random) -> int
```

32 random bits: from 0 to 4294967295.

### `between`

```he
fn between(random: *Random, low: int, high: int) -> int
```

From `low` up to, but not including, `high`.

### `fraction`

```he
fn fraction(random: *Random) -> float
```

From 0.0 up to, but not including, 1.0.

### `flip`

```he
fn flip(random: *Random) -> bool
```

### `chance`

```he
fn chance(random: *Random, percent: int) -> bool
```

True `percent` out of 100 times.

### `shuffle`

```he
fn shuffle<T>(random: *Random, xs: list<T>)
```

Puts the list itself in a random order.
