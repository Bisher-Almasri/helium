The programs on the front page. `tests/docs.py` runs them, and checks what they show.

```he
use <std.list>

struct Planet {
    name: string
    moons: int
}

fn most_moons(planets: list<Planet>) -> string {
    list.sort(planets, fn (a, b) = a.moons > b.moons)
    -> planets[0].name
}

let planets = [
    Planet { name: "Earth", moons: 1 },
    Planet { name: "Mars", moons: 2 }
]
println("{most_moons(planets)} has the most")
```
```output
Mars has the most
```

```he error
struct Node {
    value: int
    next: ?*Node
}

fn second(node: *Node) -> int = node.next.value
```
```output
example.he:6:33: error: `node.next` may be null; check it first, as in `if (node.next) { ... }`
  6 | fn second(node: *Node) -> int = node.next.value
    |                                 ^
```

```he fails
use <std.result> { Error, Result }
use <std.string>

fn total(a: string, b: string) -> Result<int, Error> =
    Result.Ok(string.parse_int(a)? + string.parse_int(b)?)

println(total("20", "22")?)
println(total("20", "many")?)
```
```output
42
error: `many` isn't a whole number
```

```he
enum Shape {
    Circle(radius: float)
    Rect(width: float, height: float)
}

fn area(shape: Shape) -> float {
    match (shape) {
        Circle(r) { -> 3.14159 * r * r }
        Rect(width, height) { -> width * height }
    }
}

println(area(Shape.Rect(2.0, 5.5)))
```
```output
11.0
```

