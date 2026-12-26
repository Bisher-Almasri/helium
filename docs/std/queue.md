# `<std.queue>`

Queues, where the first item in is the first one out, and a priority queue. For a stack, use a list:
`push` and `pop` work on its end.

Like lists, these are shared when they are copied or passed to a function.

## Types

### `Queue`

```he
struct Queue<T> {
    incoming: list<T>
    outgoing: list<T> // in reverse, so that the next item is the last one
}
```

#### `Queue.len`

```he
fn Queue.len<T>(self: Queue<T>) -> int
```

#### `Queue.push`

```he
fn Queue.push<T>(self: Queue<T>, item: T)
```

#### `Queue.pop`

```he
fn Queue.pop<T>(self: Queue<T>) -> T
```

Takes out the oldest item. The queue can't be empty.

### `PriorityQueue`

```he
struct PriorityQueue<T> {
    // A binary heap: the items below `i` are at `2 * i + 1` and `2 * i + 2`, and never go before it.
    priorities: list<int>
    items: list<T>
}
```

Items come out in order of priority, the lowest number first. If two have the same priority, either
may come first.

#### `PriorityQueue.len`

```he
fn PriorityQueue.len<T>(self: PriorityQueue<T>) -> int
```

#### `PriorityQueue.push`

```he
fn PriorityQueue.push<T>(self: PriorityQueue<T>, priority: int, item: T)
```

#### `PriorityQueue.next`

```he
fn PriorityQueue.next<T>(self: PriorityQueue<T>) -> int
```

The lowest priority number in the queue, which can't be empty.

#### `PriorityQueue.pop`

```he
fn PriorityQueue.pop<T>(self: PriorityQueue<T>) -> T
```

Takes out the item with the lowest priority number. The queue can't be empty.

## Functions

### `new_queue`

```he
fn new_queue<T>() -> Queue<T>
```

### `new_priority_queue`

```he
fn new_priority_queue<T>() -> PriorityQueue<T>
```
