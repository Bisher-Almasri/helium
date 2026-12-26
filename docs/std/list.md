# `<std.list>`

Working with lists. Functions that have to compare items take a function that does it: \<std.compare> has some.

Lists are shared when they are passed, so functions that say so change the caller's list.

## Functions

### `copy`

```he
fn copy<T>(xs: list<T>) -> list<T>
```

### `slice`

```he
fn slice<T>(xs: list<T>, from: int, to: int) -> list<T>
```

The items from `from` up to, but not including, `to`, as a new list.

### `extend`

```he
fn extend<T>(xs: list<T>, more: list<T>)
```

Adds every item of `more` to the end of `xs`.

### `clear`

```he
fn clear<T>(xs: list<T>)
```

### `same`

```he
fn same<T>(a: list<T>, b: list<T>, is_same: func(T, T) -> bool) -> bool
```

Whether two lists have the same items, in the same order.

### `find`

```he
fn find<T>(xs: list<T>, x: T, is_same: func(T, T) -> bool) -> int
```

Where the first `x` is, or -1.

### `has`

```he
fn has<T>(xs: list<T>, x: T, is_same: func(T, T) -> bool) -> bool
```

### `insert`

```he
fn insert<T>(xs: list<T>, index: int, x: T)
```

Puts `x` at `index`, and moves the items from there on one place up. The index can be the length.

### `remove`

```he
fn remove<T>(xs: list<T>, index: int) -> T
```

Takes out the item at `index`, moves the ones after it one place down, and returns it.

### `swap`

```he
fn swap<T>(xs: list<T>, a: int, b: int)
```

### `reverse`

```he
fn reverse<T>(xs: list<T>)
```

Reverses the list itself.

### `map`

```he
fn map<T, U>(xs: list<T>, f: func(T) -> U) -> list<U>
```

Calls `f` on every item, and returns a list of the results.

### `filter`

```he
fn filter<T>(xs: list<T>, keep: func(T) -> bool) -> list<T>
```

Returns a list of the items that `keep` is true for.

### `reduce`

```he
fn reduce<T, U>(xs: list<T>, start: U, f: func(U, T) -> U) -> U
```

Combines the items one by one, from the left: f(f(f(start, xs\[0]), xs\[1]), xs\[2]), and so on.

### `sort`

```he
fn sort<T>(xs: list<T>, is_less: func(T, T) -> bool)
```

Sorts the list itself, as in `sort(words, string_is_less)`. `is_less` says whether its first argument has to
come before the second. Equal items stay in the order they were in.

### `binary_search`

```he
fn binary_search<T>(xs: list<T>, x: T, is_less: func(T, T) -> bool) -> int
```

Where `x` is in a list that sort() has sorted with the same `is_less`, or -1. Much faster than find\_item for
long lists.

### `range`

```he
fn range(from: int, to: int) -> list<int>
```

The numbers from `from` up to, but not including, `to`.

### `sum`

```he
fn sum(xs: list<int>) -> int
```

### `smallest`

```he
fn smallest(xs: list<int>) -> int
```

### `largest`

```he
fn largest(xs: list<int>) -> int
```

### `ints_to_strings`

```he
fn ints_to_strings(xs: list<int>) -> list<string>
```

### `join_ints`

```he
fn join_ints(xs: list<int>, separator: string) -> string
```
