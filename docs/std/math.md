# `<std.math>`

Math with ints, and with floats. As with `+` and `*`, a result that doesn't fit in an int stops the program.

Angles are in radians: a full turn is 2.0 \* PI.

## Functions

### `max_int`

```he
fn max_int() -> int
```

### `min_int`

```he
fn min_int() -> int
```

### `add_fits`

```he
fn add_fits(a: int, b: int) -> bool
```

Whether a + b, a - b and a \* b fit in an int, for when they may not. To let them wrap around, see \<std.bits>.

### `subtract_fits`

```he
fn subtract_fits(a: int, b: int) -> bool
```

### `multiply_fits`

```he
fn multiply_fits(a: int, b: int) -> bool
```

### `abs`

```he
fn abs(x: int) -> int
```

### `sign`

```he
fn sign(x: int) -> int
```

-1, 0 or 1

### `min`

```he
fn min(a: int, b: int) -> int
```

### `max`

```he
fn max(a: int, b: int) -> int
```

### `clamp`

```he
fn clamp(x: int, low: int, high: int) -> int
```

The closest number to `x` that is between `low` and `high`.

### `is_even`

```he
fn is_even(x: int) -> bool
```

### `is_odd`

```he
fn is_odd(x: int) -> bool
```

### `floor_div`

```he
fn floor_div(a: int, b: int) -> int
```

`/` rounds towards zero. This rounds down: floor\_div(-7, 2) is -4.

### `modulo`

```he
fn modulo(a: int, b: int) -> int
```

The remainder for floor\_div. It has the sign of `b`, so modulo(-1, 7) is 6.

### `ceil_div`

```he
fn ceil_div(a: int, b: int) -> int
```

Rounds up: ceil\_div(7, 2) is 4.

### `int_pow`

```he
fn int_pow(base: int, exponent: int) -> int
```

### `pow_mod`

```he
fn pow_mod(base: int, exponent: int, modulus: int) -> int
```

base^exponent % modulus, without wrapping around. The modulus can be up to 3037000500.

### `int_sqrt`

```he
fn int_sqrt(x: int) -> int
```

The square root, rounded down.

### `int_log`

```he
fn int_log(x: int, base: int) -> int
```

The logarithm, rounded down.

### `gcd`

```he
fn gcd(a: int, b: int) -> int
```

The greatest common divisor.

### `lcm`

```he
fn lcm(a: int, b: int) -> int
```

The least common multiple.

### `factorial`

```he
fn factorial(n: int) -> int
```

### `is_prime`

```he
fn is_prime(n: int) -> bool
```

### `sqrt`

```he
fn sqrt(x: float) -> float
```

### `pow`

```he
fn pow(base: float, exponent: float) -> float
```

### `exp`

```he
fn exp(x: float) -> float
```

E to the power of x.

### `log`

```he
fn log(x: float) -> float
```

The natural logarithm, with base E.

### `log2`

```he
fn log2(x: float) -> float
```

### `log10`

```he
fn log10(x: float) -> float
```

### `sin`

```he
fn sin(x: float) -> float
```

### `cos`

```he
fn cos(x: float) -> float
```

### `tan`

```he
fn tan(x: float) -> float
```

### `asin`

```he
fn asin(x: float) -> float
```

### `acos`

```he
fn acos(x: float) -> float
```

### `atan`

```he
fn atan(x: float) -> float
```

### `atan2`

```he
fn atan2(y: float, x: float) -> float
```

The angle of the point (x, y).

### `floor`

```he
fn floor(x: float) -> float
```

The next whole number down. It is a float; int(...) makes it an int.

### `ceil`

```he
fn ceil(x: float) -> float
```

The next whole number up.

### `round`

```he
fn round(x: float) -> float
```

The closest whole number. Halves go away from zero.

### `float_abs`

```he
fn float_abs(x: float) -> float
```

### `float_min`

```he
fn float_min(a: float, b: float) -> float
```

If one of them is `nan`, so is the result.

### `float_max`

```he
fn float_max(a: float, b: float) -> float
```

### `is_nan`

```he
fn is_nan(x: float) -> bool
```

`nan` is the result of calculations like 0.0 / 0.0. It isn't equal to anything, not even to itself.

### `is_infinite`

```he
fn is_infinite(x: float) -> bool
```

### `is_close`

```he
fn is_close(a: float, b: float, distance: float) -> bool
```

Whether two floats are at most `distance` apart. Calculations round their results, so `==` is often too strict:
0.1 + 0.2 is 0.30000000000000004.

## Constants

### `PI`

```he
const PI = 3.141592653589793
```

### `E`

```he
const E = 2.718281828459045
```
