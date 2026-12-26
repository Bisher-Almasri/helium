# `<std.memory>`

Memory is freed on its own: a garbage collector finds what the program can't reach anymore, and reuses it. There is
rarely a reason to use this library, other than to measure something.

C functions are the exception. What they allocate is never freed on its own, so call C's `free` for it. And the
collector only looks at the stack and at memory from Helium: if C code keeps a pointer after its function returned,
keep one in Helium too.

## Functions

### `collect`

```he
fn collect()
```

Frees everything that can't be reached anymore, now instead of when it is needed.

### `used`

```he
fn used() -> int
```

How much memory the program uses, in bytes, without anything that can be freed. This collects first, so it is slow.
