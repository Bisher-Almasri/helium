# `<std.encoding>`

Writing any bytes as plain text, and reading them back. Decoding is None if the text isn't valid.

## Functions

### `hex_encode`

```he
fn hex_encode(data: string) -> string
```

Two digits for each byte: hex\_encode("hi") is "6869".

### `hex_decode`

```he
fn hex_decode(text: string) -> Maybe<string>
```

### `base64_encode`

```he
fn base64_encode(data: string) -> string
```

### `base64_decode`

```he
fn base64_decode(text: string) -> Maybe<string>
```

### `url_encode`

```he
fn url_encode(text: string) -> string
```

Makes any text safe to use as one part of a URL: url\_encode("a b&c") is "a%20b%26c".

### `url_decode`

```he
fn url_decode(text: string) -> Maybe<string>
```

Leaves `+` alone. In form data it means a space, so replace it first if that is what you have.
