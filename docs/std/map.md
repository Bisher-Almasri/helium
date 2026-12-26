# `<std.map>`

Tables from keys to values, and sets.

Like lists, maps and sets are shared when they are copied or passed to a function. The keys stay in
the order they were added in, until one is removed: then the last one takes its place.

## Types

### `Map`

```he
struct Map<K, V> {
    // All keys and all values, in the same order. These are the map's own lists, so don't change them.
    keys: list<K>
    values: list<V>
    hashes: list<int> // of the keys
    slots: list<int>  // a hash table of positions in the lists above, where -1 is an empty slot
    hash: func(K) -> int
    is_same: func(K, K) -> bool
}
```

#### `Map.len`

```he
fn Map.len<K, V>(self: Map<K, V>) -> int
```

#### `Map.has`

```he
fn Map.has<K, V>(self: Map<K, V>, key: K) -> bool
```

#### `Map.get`

```he
fn Map.get<K, V>(self: Map<K, V>, key: K) -> Maybe<V>
```

#### `Map.get_or`

```he
fn Map.get_or<K, V>(self: Map<K, V>, key: K, fallback: V) -> V
```

#### `Map.position`

```he
fn Map.position<K, V>(self: Map<K, V>, key: K) -> int
```

Where a key is in `keys`, and its value in `values`, or -1.

#### `Map.set`

```he
fn Map.set<K, V>(self: Map<K, V>, key: K, value: V) -> bool
```

Adds a key, or replaces its value. Returns whether the key is new.

#### `Map.add`

```he
fn Map.add<K>(self: Map<K, int>, key: K, amount: int) -> int
```

Adds to a number, which counts as 0 if the key isn't there yet. Returns the new number.

#### `Map.remove`

```he
fn Map.remove<K, V>(self: Map<K, V>, key: K) -> bool
```

Returns whether the key was there.

#### `Map.clear`

```he
fn Map.clear<K, V>(self: Map<K, V>)
```

### `Set`

```he
struct Set<T> {
    map: Map<T, bool> // the values mean nothing
}
```

#### `Set.len`

```he
fn Set.len<T>(self: Set<T>) -> int
```

#### `Set.items`

```he
fn Set.items<T>(self: Set<T>) -> list<T>
```

This is the set's own list, so don't change it.

#### `Set.has`

```he
fn Set.has<T>(self: Set<T>, item: T) -> bool
```

#### `Set.add`

```he
fn Set.add<T>(self: Set<T>, item: T) -> bool
```

Returns whether the item is new.

#### `Set.add_all`

```he
fn Set.add_all<T>(self: Set<T>, items: list<T>)
```

#### `Set.remove`

```he
fn Set.remove<T>(self: Set<T>, item: T) -> bool
```

Returns whether the item was there.

#### `Set.clear`

```he
fn Set.clear<T>(self: Set<T>)
```

#### `Set.union`

```he
fn Set.union<T>(self: Set<T>, other: Set<T>) -> Set<T>
```

The items that are in this set, in `other`, or in both, as a new set.

#### `Set.intersection`

```he
fn Set.intersection<T>(self: Set<T>, other: Set<T>) -> Set<T>
```

The items that are in both.

#### `Set.difference`

```he
fn Set.difference<T>(self: Set<T>, other: Set<T>) -> Set<T>
```

The items that are in this set, but not in `other`.

## Functions

### `new_map`

```he
fn new_map<K, V>(hash: func(K) -> int, is_same: func(K, K) -> bool) -> Map<K, V>
```

A map with any type of keys. `hash` turns a key into a number, which has to be the same for two keys that
`is_same` is true for.

### `string_map`

```he
fn string_map<V>() -> Map<string, V>
```

These need to know what type the values have, as in `let ages: Map<string, int> = string_map()`.

### `int_map`

```he
fn int_map<V>() -> Map<int, V>
```

### `new_set`

```he
fn new_set<T>(hash: func(T) -> int, is_same: func(T, T) -> bool) -> Set<T>
```

A set with any type of items; see new\_map().

### `string_set`

```he
fn string_set() -> Set<string>
```

### `int_set`

```he
fn int_set() -> Set<int>
```
