# `<std.time>`

Clocks, waiting and dates. Dates are in UTC, in the Gregorian calendar.

## Types

### `DateTime`

```he
struct DateTime {
    year: int
    month: int // 1 to 12
    day: int   // 1 to 31
    hour: int
    minute: int
    second: int
}
```

## Functions

### `now`

```he
fn now() -> int
```

Seconds since the start of 1970: a timestamp.

### `now_ms`

```he
fn now_ms() -> int
```

### `timer_ns`

```he
fn timer_ns() -> int
```

For measuring how long something takes: compare two of these. Unlike now\_ms, this doesn't jump when
someone sets the clock.

### `timer_ms`

```he
fn timer_ms() -> int
```

### `sleep_ms`

```he
fn sleep_ms(milliseconds: int)
```

### `format_duration`

```he
fn format_duration(milliseconds: int) -> string
```

1234567 is "20m 34s", and 1500 is "1.500s".

### `is_leap_year`

```he
fn is_leap_year(year: int) -> bool
```

### `days_in_month`

```he
fn days_in_month(year: int, month: int) -> int
```

### `days_since_1970`

```he
fn days_since_1970(year: int, month: int, day: int) -> int
```

### `date_from_timestamp`

```he
fn date_from_timestamp(timestamp: int) -> DateTime
```

### `timestamp_from_date`

```he
fn timestamp_from_date(date: DateTime) -> int
```

### `weekday`

```he
fn weekday(date: DateTime) -> int
```

0 is Sunday.

### `weekday_name`

```he
fn weekday_name(date: DateTime) -> string
```

### `month_name`

```he
fn month_name(date: DateTime) -> string
```

### `format_date`

```he
fn format_date(date: DateTime) -> string
```

"2026-12-26"

### `format_time`

```he
fn format_time(date: DateTime) -> string
```

"14:30:05"

### `format_timestamp`

```he
fn format_timestamp(timestamp: int) -> string
```

"2026-12-26T14:30:05Z", as in ISO 8601.

### `parse_timestamp`

```he
fn parse_timestamp(text: string) -> Maybe<int>
```

Reads what format\_date or format\_timestamp wrote. It is None if the text is anything else, or a date
that doesn't exist.
