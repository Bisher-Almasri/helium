// node spec/run.js [repository root] [compiler]
//
// Checks the parts that don't need VS Code. The .he files in the repository are used as examples;
// with a compiler, its errors are checked too.

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const he = require('../src/analyzer');
const { format } = require('../src/formatter');
const { Project } = require('../src/project');
const compiler = require('../src/compiler');

const root = path.resolve(process.argv[2] || path.join(__dirname, '../../..'));
const helium = process.argv[3] ? path.resolve(process.argv[3]) : compiler.findCompiler('', [root]);

const tests = [];
const test = (name, run) => tests.push({ name, run });

// `|` marks the cursor.
function at(source) {
    const offset = source.indexOf('|');
    return { analysis: he.analyze(source.replace('|', '')), offset };
}
const typeOf = (source, name) => he.typeToString(he.analyze(source).symbols.filter((s) => s.name === name).pop().type);
const names = (source) => {
    const { analysis, offset } = at(source);
    return he.visibleAt(analysis, offset).map((s) => s.name).sort();
};
function definitionLine(source) {
    const { analysis, offset } = at(source);
    const ref = he.refAt(analysis, offset);
    return ref && analysis.text.slice(0, ref.symbol.start).split('\n').length;
}
// Renames the name at the cursor in `source`, and returns every file afterwards.
function renameIn(source, name, others = {}) {
    const files = { '/main.he': source.replace('|', ''), ...others };
    const project = projectOf(files);
    const ref = he.refAt(project.analyze('/main.he'), source.indexOf('|'));
    for (const { file, start, end } of project.rename(ref.symbol, name, Object.keys(files)).reverse()) {
        files[file] = files[file].slice(0, start) + name + files[file].slice(end);
    }
    return files;
}
const renamed = (source, name) => renameIn(source, name)['/main.he'];
const projectOf = (files) => new Project((file) => (file in files ? files[file] : null), '/home');

test('infers types', () => {
    const source = 'fn f(a: int) -> bool = a > 1\nfn g() -> func(int) -> bool = f\n';
    assert.strictEqual(typeOf(source + 'let x = f(1)', 'x'), 'bool');
    assert.strictEqual(typeOf(source + 'let x = f', 'x'), 'func(int) -> bool');
    assert.strictEqual(typeOf(source + 'let x = g()(2)', 'x'), 'bool');
    assert.strictEqual(typeOf('extern fn abs(x: c_int) -> c_int\nlet x = -abs(1) * 2', 'x'), 'int');
    assert.strictEqual(typeOf('let a: auto = "s"\nlet x = a', 'x'), 'string');
    assert.strictEqual(typeOf('let x = 1 + 2 < 3 && true', 'x'), 'bool');
    assert.strictEqual(typeOf('let x = missing(1)', 'x'), '?');
});

test('resolves names like the checker', () => {
    assert.strictEqual(definitionLine('let x = 1\n{\n let x = |x + 1\n}'), 1);
    assert.strictEqual(definitionLine('let x = 1\n{\n let x = 2\n print(|x)\n}'), 3);
    assert.strictEqual(definitionLine('let x = 1\n{\n let x = 2\n}\nprint(|x)'), 1);
    assert.strictEqual(definitionLine('|f()\nfn f() {}'), 2);
    assert.strictEqual(definitionLine('fn f(a: int)\n{\n print(|a)\n}'), 1);
    assert.strictEqual(definitionLine('print(|nope)'), null);
});

test('understands loops, constants and text', () => {
    assert.strictEqual(typeOf('for (i in 0..3) { let v = i }', 'v'), 'int');
    assert.strictEqual(typeOf('for (i, s in ["a"]) { let v = s }', 'v'), 'string');
    assert.strictEqual(typeOf('for (i, s in ["a"]) { let v = i }', 'v'), 'int');
    assert.strictEqual(typeOf('for (c in "abc") { let v = c }', 'v'), 'byte');
    assert.strictEqual(typeOf('fn f() { let v = A }\nconst A = B + 1\nconst B = 2', 'v'), 'int');
    assert.strictEqual(typeOf('let v = "a {1 + 2} b"', 'v'), 'string');
    assert.strictEqual(typeOf('let v = 1\nmatch (v) { 1 { let w = v } else {} }', 'w'), 'int');
    assert.strictEqual(definitionLine('let x = 1\nprint("a {"b {|x}"} c")'), 1);
    assert.strictEqual(definitionLine('const A = 1\nfn f() -> int = |A'), 1);
    assert.strictEqual(definitionLine('const A = 1\nmatch (1) { |A {} else {} }'), 1);
    assert.strictEqual(definitionLine('let x = 1\nfor (x in 0..3) {\n print(|x)\n}'), 2);
    assert.strictEqual(renamed('let |x = 1\nx += 1\nprint("{x} \\{x}")', 'y'), 'let y = 1\ny += 1\nprint("{y} \\{x}")');
    const texts = (source) => he.tokenize(source).tokens.map((t) => t.text).slice(0, -1);
    assert.deepStrictEqual(texts('"a {b}{c} {}"'), ['"a {', 'b', '}{', 'c', '} {}"']);
    assert.deepStrictEqual(texts('"{" + "}"'), ['"{', '" + "', '}"']);
    assert.deepStrictEqual(texts('"{\n}"'), ['"{\n}"']);
});

test('newlines end statements', () => {
    // `(y)` on its own line is not a call.
    const { calls } = he.analyze('fn f() {}\nlet y = f\n(y)\n');
    assert.strictEqual(calls.length, 0);
});

test('offers the names in scope', () => {
    const source = 'let top = 1\nfn f(a: int) {\n let b = 1\n { let c = 1 }\n |\n}\n';
    assert.deepStrictEqual(names(source), ['a', 'b', 'f']);
    assert.deepStrictEqual(names('let top = 1\nfn f(a: int) {}\n|'), ['f', 'top']);
    assert.deepStrictEqual(names('fn f(a: int) -> int = |'), ['a', 'f']);
});

test('survives half-typed code', () => {
    assert.deepStrictEqual(names('fn f(a: int) {\n if (a > \n |\nfn g(b: int) {}'), ['a', 'f', 'g']);
    assert.strictEqual(definitionLine('fn f() {\n print("abc)\n}\nfn g() {}\n|g()'), 4);
    let whole = 'const N = 1\nfor (i, x in 0..N) { x += "a {i + "{x}"} b" }\nuse <std.io> { a, b }\nuse "a.he" as c\npub enum E { A(n: int), B }\nstruct S { a: int }\nfn f(x: func(int) -> *S) -> E {\n' +
        " match (x) { A(n) { -> n } else {} }\n let q = (new S { a: 1 }).a[1:2]?.x\n c.T { a: c.f }\n}\nlet y: list<int>= [1, '\\n']\ny.push(1)\n";
    whole += 'let f = fn (a, b: ?*int) -> float { -> 1.5e3 } x >>= ~1 << 2\ny.sort(fn (a) = a >> 1)\n';
    whole += 'fn S.get<T>(self: *S, x: list<T>) -> Maybe<T> = Maybe.Some(x[0])\nenum Maybe<T> { None, Some(x: T) }\nlet z: Maybe<Maybe<int>>= S { a: 1 }.get([Maybe.Some(1)])\n';
    for (let i = 0; i <= whole.length; i++) {
        he.analyze(whole.slice(0, i));
        he.analyze(whole.slice(i));
        he.analyze(whole.slice(0, i) + whole.slice(i + 1));
        format(whole.slice(0, i));
    }
});

test('finds the call around the cursor', () => {
    const argument = (source) => {
        const { analysis, offset } = at(source);
        const found = he.callAt(analysis, offset);
        return found && [found.call.callee && found.call.callee.name, found.argument];
    };
    const fns = 'fn f(a: int, b: int) -> int = a\nfn g(a: int) {}\n';
    assert.deepStrictEqual(argument(fns + 'g(f(1, |2))'), ['f', 1]);
    assert.deepStrictEqual(argument(fns + 'g(f(1, 2)|)'), ['g', 0]);
    assert.deepStrictEqual(argument(fns + 'f(1, |'), ['f', 1]);
    assert.deepStrictEqual(argument(fns + 'f(|\nlet x = 1'), ['f', 0]);
    assert.deepStrictEqual(argument('println(|)'), ['println', 0]);
    assert.strictEqual(argument(fns + 'f(1, 2)|'), null);
});

test('renames without changing meaning', () => {
    assert.strictEqual(renamed('let |x = 1\n{ let x = x }\nx = 2', 'y'), 'let y = 1\n{ let x = y }\ny = 2');
    assert.throws(() => renamed('let |x = 1\nlet y = 2', 'y'), /already used/);
    assert.throws(() => renamed('let |x = 1\n{ let y = 2\n print(x) }', 'y'), /already used/);
    assert.throws(() => renamed('fn f(|a: int) { let b = a }', 'b'), /already used/);
    assert.throws(() => renamed('let |x = 1', 'while'), /reserved/);
    assert.throws(() => renamed('let |x = 1', '1a'), /not a valid name/);
});

test('reads comments above a declaration', () => {
    const doc = (source) => he.analyze(source).symbols[0].doc;
    assert.strictEqual(doc('// Adds.\n// Really.\nfn f() {}'), 'Adds.\nReally.');
    assert.strictEqual(doc('/*\n * Adds.\n */\nextern fn f()'), 'Adds.');
    assert.strictEqual(doc('// Not this.\n\nfn f() {}'), '');
    assert.strictEqual(doc('//! out: 1\nfn f() {}'), '');
});

test('understands structs, enums, pointers and lists', () => {
    const types = 'enum Expr {\n Num(value: int)\n Add(left: *Expr, right: *Expr)\n Nil\n}\nstruct P { x: int, next: *P }\n';
    assert.strictEqual(typeOf(types + 'fn f(p: *P) { let v = p.next.x }', 'v'), 'int');
    assert.strictEqual(typeOf(types + 'let e = Expr.Num(1)', 'e'), 'Expr');
    assert.strictEqual(typeOf(types + 'let e = new Expr.Nil', 'e'), '*Expr');
    assert.strictEqual(typeOf(types + 'let p = P { x: 1, next: null }', 'p'), 'P');
    assert.strictEqual(typeOf(types + 'let p = *new P { x: 1, next: null }', 'p'), 'P');
    assert.strictEqual(typeOf(types + 'fn f(e: *Expr) { match (e) { Add(l, r) { print(1) } } }', 'r'), '*Expr');
    assert.strictEqual(typeOf('let l: list<string>= []\nlet c = l[0][1]', 'c'), 'byte');
    assert.strictEqual(typeOf('let l = [1, 2]\nlet c = l.pop() + l.len', 'c'), 'int');
    assert.strictEqual(typeOf('let s = "abc"\nlet c = s[:2] + string(1)', 'c'), 'string');
    assert.strictEqual(typeOf("let c = '\\n'", 'c'), 'byte');
    assert.strictEqual(typeOf("let c = 'a' + 'b'", 'c'), 'int');
    assert.strictEqual(typeOf('let s = "abc".ptr', 's'), '*byte');
    // Types and functions may share a name, and `list` is not reserved.
    assert.strictEqual(typeOf(types + 'fn P() -> int = 1\nlet x = P()', 'x'), 'int');
    assert.strictEqual(typeOf('let list = 1\nlet x = list < 2', 'x'), 'bool');
});

test('understands generics and methods', () => {
    const types = 'enum Maybe<T> { None, Some(value: T) }\nstruct Pair<A, B> { first: A, second: B }\n' +
        'struct Stack<T> { items: list<T> }\nfn Stack.top<T>(self: *Stack<T>) -> Maybe<T> = Maybe.None\n' +
        'fn Stack.map<T, U>(self: *Stack<T>, f: func(T) -> U) -> Stack<U> = Stack { items: [] }\n' +
        'fn first<T>(xs: list<T>) -> T = xs[0]\nfn map<T, U>(xs: list<T>, f: func(T) -> U) -> list<U> = []\n' +
        'fn id<T>(x: T) -> T = x\nfn length(x: string) -> int = 1\n';
    const type = (value) => typeOf(`${types}let s = Stack { items: ["a"] }\nlet x = ${value}`, 'x');
    assert.strictEqual(type('Maybe.Some(1)'), 'Maybe<int>');
    assert.strictEqual(type("Pair { second: [1], first: 'a' }"), 'Pair<byte, list<int>>');
    assert.strictEqual(type('Pair { first: 1, second: "" }.second'), 'string');
    assert.strictEqual(type('first([Maybe.None, Maybe.Some(true)])'), 'Maybe<bool>');
    assert.strictEqual(type('map(["a"], length)'), 'list<int>');
    assert.strictEqual(type('map(["a"], id)'), 'list<string>');
    assert.strictEqual(type('s.top()'), 'Maybe<string>');
    assert.strictEqual(type('(new s).map(length).top()'), 'Maybe<int>');
    assert.strictEqual(typeOf(types + 'match (first([Maybe.Some("")])) { Some(x) {} None {} }', 'x'), 'string');
    assert.strictEqual(typeOf(types + 'let x: Pair<int, list<Maybe<int>>>= 1', 'x'), 'Pair<int, list<Maybe<int>>>');
    assert.strictEqual(typeOf('fn f<T>(x: *T) { let y = *x }', 'y'), 'T');
});

test('understands floats and bit operators', () => {
    const texts = (source) => he.tokenize(source).tokens.map((t) => `${t.type} ${t.text}`).slice(0, -1);
    assert.deepStrictEqual(texts('1.5e-3 2e9 0..3'), ['float 1.5e-3', 'float 2e9', 'int 0', 'symbol ..', 'int 3']);
    assert.strictEqual(typeOf('let x = -1.5 * float(2)', 'x'), 'float');
    assert.strictEqual(typeOf('let x = int(1.5) + 1', 'x'), 'int');
    assert.strictEqual(typeOf('let x = 1.5 < 2.0', 'x'), 'bool');
    assert.strictEqual(typeOf('let x = ~1 >> 2 | 3 << 4 & 5', 'x'), 'int');
    assert.strictEqual(typeOf('let x = 6 & 3 == 2', 'x'), 'bool');
    assert.strictEqual(typeOf('let y: list<list<int>> = []\ny[0][0] >>= 1\nlet x = y[0]', 'x'), 'list<int>');
    assert.strictEqual(typeOf('extern fn sqrt(x: c_double) -> c_double\nlet x = sqrt(2.0)', 'x'), 'float');
});

test('understands pointers that may be null', () => {
    const node = 'struct Node { next: ?*Node }\n';
    assert.strictEqual(typeOf(node + 'fn f(n: *Node) -> ?*Node = n.next\nlet x = f(new Node { next: null })', 'x'), '?*Node');
    assert.strictEqual(typeOf(node + 'let x: list<?*Node>= []', 'x'), 'list<?*Node>');
    // It can't tell whether `n.next` was checked, so it shows no type.
    const { lets } = he.analyze(node + 'fn f(n: *Node) {\n if (n.next) { let x = n.next }\n}');
    assert.strictEqual(lets.length, 0);
});

test('understands functions that are values', () => {
    const map = 'fn map<A, B>(xs: list<A>, change: func(A) -> B) -> list<B> = []\n';
    assert.strictEqual(typeOf(map + 'let x = map(["a"], fn (s) = s.len)', 'x'), 'list<int>');
    assert.strictEqual(typeOf(map + 'let y = map(["a"], fn (s) = s.len)', 's'), 'string');
    assert.strictEqual(typeOf(map + 'let x = map([1], fn (n) {\n if (n > 1) { -> 1.5 }\n -> 2.0\n})', 'x'), 'list<float>');
    assert.strictEqual(typeOf('let x = fn (a: int, b: string) -> bool { -> a > b.len }', 'x'), 'func(int, string) -> bool');
    assert.strictEqual(typeOf('let x: func(int) -> int = fn (a) = a\nlet y = x(1)', 'a'), 'int');
    assert.strictEqual(typeOf('fn add(n: int) -> func(int) -> int = fn (m) = n + m\nlet x = add(1)(2)', 'm'), 'int');
    assert.strictEqual(definitionLine('let k = 1\nlet f = fn (x: int) = x + |k'), 1);
    assert.strictEqual(renamed('let |k = 1\nlet f = fn (x: int) = x + k', 'n'), 'let n = 1\nlet f = fn (x: int) = x + n');
    assert.throws(() => renamed('let |k = 1\nlet f = fn (x: int) = x + k', 'x'), /already used/);
    assert.strictEqual(typeOf('extern fn sort(compare: c_func(*int, *int) -> c_int)\nlet f = sort', 'f'), 'func(func(*int, *int) -> int) -> void');
});

test('renames methods and type parameters', () => {
    const source = 'struct P { x: int }\nfn P.|get(self: *P) -> int = self.x\nfn get() {}\nprint(P { x: 1 }.get())';
    assert.strictEqual(renamed(source, 'read'), source.replace('|get', 'read').replace('}.get', '}.read'));
    assert.throws(() => renamed(source, 'x'), /already used/);
    assert.strictEqual(renamed('fn f<|T>(x: T) -> T { let y: T = x }\nstruct T {}', 'U'), 'fn f<U>(x: U) -> U { let y: U = x }\nstruct T {}');
    assert.deepStrictEqual(renameIn('use "lib.he"\nlib.P {}.|get()', 'h', { '/lib.he': 'pub struct P {}\npub fn P.get(self: P) {}' }), {
        '/main.he': 'use "lib.he"\nlib.P {}.h()', '/lib.he': 'pub struct P {}\npub fn P.h(self: P) {}',
    });
});

test('knows which cases a match is missing', () => {
    const { matches: [match] } = he.analyze('enum E { A, B, C }\nlet e = E.A\nmatch (e) { B { } }');
    assert.deepStrictEqual([match.type.name, match.covered], ['E', ['B']]);
});

test('offers members after a dot', () => {
    const options = (source) => {
        const { analysis, offset } = at(source);
        const member = analysis.members.find((m) => m.dot < offset && offset <= m.end);
        return member.options.map((o) => o.name);
    };
    const types = 'enum E { A, B }\nstruct P { x: int, y: int }\n';
    assert.deepStrictEqual(options(types + 'let e = E.|\nlet z = 1'), ['A', 'B']);
    assert.deepStrictEqual(options(types + 'fn f(p: *P) {\n p.|\n}'), ['x', 'y']);
    assert.deepStrictEqual(options(types + 'fn P.length(self: P) {}\nlet p = P { x: 1, y: 1 }\np.|\n'), ['x', 'y', 'length']);
    assert.deepStrictEqual(options('let l = [1]\nl.pu|'), ['len', 'push', 'pop']);
    assert.deepStrictEqual(options('"a".|'), ['len', 'ptr']);
});

test('follows use between files', () => {
    const files = {
        '/main.he': 'use "lib/a.he"\nuse <std.io> { read }\nlet x = a.make().x\nlet y = read()',
        '/lib/a.he': 'use "b.he"\npub fn make() -> b.P = b.P { x: 1 }',
        '/lib/b.he': 'use "a.he"\npub struct P { x: int }',
        '/home/std/io.he': 'pub fn read() -> string = ""',
    };
    const project = projectOf(files);
    assert.deepStrictEqual(project.files('/main.he').sort(), Object.keys(files).sort());
    const { symbols, refs } = project.analyze('/main.he');
    assert.deepStrictEqual(symbols.filter((s) => s.kind === 'variable').map((s) => he.typeToString(s.type)), ['int', 'string']);
    const [field] = refs.filter((r) => r.symbol.kind === 'field');
    assert.strictEqual(field.symbol.file, '/lib/b.he');
    assert.strictEqual(project.references(field.symbol, Object.keys(files)).length, 3);
});

test('gives each file its own names', () => {
    const files = {
        '/a.he': 'pub const N = 1\npub struct P { x: int }\npub enum E { A(p: P) }\npub fn f() -> list<P> = []\nfn P.get(self: P) -> int = 1',
        '/b.he': 'pub struct P { x: string }',
        '/home/std/string.he': 'pub fn trim(text: string) -> string = text',
        '/home/std/result.he': 'pub enum Result<T, E> { Ok(value: T), Failed(error: E) }',
    };
    const type = (value) => {
        const source = `use "a.he"\nuse "b.he" as other\nuse "a.he" { E }\nuse <std.string>\nuse <std.result> { Result }\nfn load() -> Result<a.P, string> = 1\nlet x = ${value}`;
        const { symbols } = projectOf({ ...files, '/main.he': source }).analyze('/main.he');
        return he.typeToString(symbols.find((s) => s.name === 'x').type);
    };
    assert.strictEqual(type('a.N'), 'int');
    assert.strictEqual(type('a.f()[0].x'), 'int');
    assert.strictEqual(type('other.P { x: "" }.x'), 'string');
    assert.strictEqual(type('a.P { x: 1 }.x'), 'int');
    assert.strictEqual(type('a.f()[0].get()'), 'int');
    assert.strictEqual(type('a.E.A(1)'), 'E');
    assert.strictEqual(type('E.A(1)'), 'E');
    assert.strictEqual(type('string.trim("")'), 'string');
    assert.strictEqual(type('load()?.x'), 'int');
    assert.strictEqual(type('N'), '?');
    const project = projectOf({ ...files, '/main.he': 'use "a.he"\nlet x: a. = 1\na.' });
    assert.deepStrictEqual(project.analyze('/main.he').members.map((m) => m.options.map((o) => o.name)), [['P', 'E'], ['f', 'N', 'P', 'E'].sort((p, q) => 'NfPE'.indexOf(p) - 'NfPE'.indexOf(q))]);
});

test('renames across files', () => {
    const lib = 'pub fn f() {}\npub fn g() = f()';
    assert.deepStrictEqual(renameIn('use "lib.he"\nlib.|f()', 'h', { '/lib.he': lib, '/other.he': 'fn f() {}' }), {
        '/main.he': 'use "lib.he"\nlib.h()', '/lib.he': 'pub fn h() {}\npub fn g() = h()', '/other.he': 'fn f() {}',
    });
    assert.deepStrictEqual(renameIn('use "lib.he" { f }\n|f()', 'h', { '/lib.he': lib }), {
        '/main.he': 'use "lib.he" { h }\nh()', '/lib.he': 'pub fn h() {}\npub fn g() = h()',
    });
    // Other files can have the same names.
    assert.strictEqual(renameIn('use "lib.he"\nfn h() = lib.|f()', 'h', { '/lib.he': lib })['/main.he'], 'use "lib.he"\nfn h() = lib.h()');
    assert.throws(() => renameIn('use "lib.he"\nlib.|f()', 'g', { '/lib.he': lib }), /already used/);
    assert.throws(() => renameIn('use "lib.he" { f }\nlet h = 1\n|f()', 'h', { '/lib.he': lib }), /already used/);
    assert.throws(() => renameIn('use <std.io>\nio.|read()', 'h', { '/home/std/io.he': 'pub fn read() {}' }), /library/);
    assert.strictEqual(renameIn('use "lib.he" as a\n|a.f()', 'b', { '/lib.he': lib })['/main.he'], 'use "lib.he" as b\nb.f()');
    assert.throws(() => renameIn('use "lib.he"\n|lib.f()', 'b', { '/lib.he': lib }), /write `as`/);
});

test('formats', () => {
    assert.strictEqual(
        format('\n\nfn f() -> int {\nif (1) {\n-> 1  \n   }\n\n\n  elif (2)\n{ -> 2 }\n      -> g(\n1,\n2\n)\n}'),
        'fn f() -> int {\n    if (1) {\n        -> 1\n    }\n\n    elif (2)\n    { -> 2 }\n    -> g(\n        1,\n        2\n    )\n}\n');
    assert.strictEqual(format('let x = 1 +\n2 +\n3\nprint(x)'), 'let x = 1 +\n    2 +\n    3\nprint(x)\n');
    assert.strictEqual(format('{\nlet s = "a  \n  b  \n\n\n c"\n}'), '{\n    let s = "a  \n  b  \n\n\n c"\n}\n');
    assert.strictEqual(format('{\n/*\n * a\n */\n}'), '{\n    /*\n     * a\n     */\n}\n');
    assert.strictEqual(format('{\r\nx = 1\r\n}\r\n', '\t'), '{\r\n\tx = 1\r\n}\r\n');
    assert.strictEqual(format(''), '');
});

function examples(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return /^(\.|build|cmake-|node_modules)/.test(entry.name) ? [] : examples(file);
        return entry.name.endsWith('.he') ? [file] : [];
    });
}
const files = examples(root);

test(`formatting keeps the meaning of ${files.length} files`, () => {
    const meaning = (text) => JSON.stringify(he.tokenize(text).tokens.map((t) => [t.type, t.text, t.type === 'eof' || t.nl]));
    for (const file of files) {
        const text = fs.readFileSync(file, 'utf8');
        const formatted = format(text);
        // The first token has no line before it once leading blank lines are gone.
        assert.strictEqual(meaning(formatted.trimStart()), meaning(text.trimStart()), file);
        assert.strictEqual(format(formatted), formatted, `formatting ${file} twice`);
    }
});

test('columns are converted from bytes', () => {
    assert.strictEqual(compiler.columnToIndex('"é😀" x', 10), 6);
    assert.strictEqual(compiler.columnToIndex('abc', 1), 0);
});

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
if (helium) {
    test(`agrees with ${helium} on ${files.length} files`, async () => {
        const home = compiler.findHome(helium, [root]);
        const project = new Project(read, home);
        for (const file of files) {
            const scratch = compiler.makeScratch();
            const text = fs.readFileSync(file, 'utf8');
            const program = project.files(file).map((f) => [f, read(f)]);
            const input = compiler.mirror(scratch, file, program, project.home);
            try {
                const result = await compiler.compile(helium, input, { mode: 'ir' });
                const warnings = [...text.matchAll(/^\/\/! warning: (\d+):(\d+): /gm)];
                assert.deepStrictEqual(result.warnings.map((e) => [e.line, e.col]), warnings.map((e) => [+e[1], +e[2]]), file);
                // tests/run.py checks the messages.
                const expected = [...text.matchAll(/^\/\/! error: (?:[^:]+:)?(\d+):(\d+): /gm)];
                if (expected.length) {
                    assert.deepStrictEqual(result.errors.map((e) => [e.line, e.col]), expected.map((e) => [+e[1], +e[2]]), file);
                }
                assert.strictEqual(result.ok, result.errors.length === 0, `${file}: ${result.output}`);
                if (!result.ok) continue;

                // In a valid program, the analyzer must resolve every name and know every type.
                assert(fs.existsSync(result.irFile), file);
                const analysis = project.analyze(file);
                const resolved = new Set(analysis.refs.map((r) => r.start));
                // The names of a variant's values are only labels.
                analysis.symbols.filter((s) => s.kind === 'variant').forEach((v) => v.params.forEach((p) => resolved.add(p.name.start)));
                for (const [i, token] of analysis.tokens.entries()) {
                    if (token.text === '_' || (token.text === 'list' && analysis.tokens[i + 1].text === '<')) continue;
                    if (token.type === 'ident' && !analysis.uses.some((u) => u.start <= token.start && token.end <= u.end)) assert(resolved.has(token.start), `${file}: ${token.text} at ${token.start}`);
                }
                for (const symbol of analysis.symbols.filter((s) => s.kind !== 'module')) {
                    assert(!he.typeToString(symbol.type).replaceAll('?*', '*').includes('?'), `${file}: type of ${symbol.name}`);
                }
            } finally {
                compiler.removeScratch(scratch);
            }
        }
    });
} else {
    console.log('skipped: the compiler was not found, so its errors were not checked');
}

(async () => {
    let failed = 0;
    for (const { name, run } of tests) {
        try {
            await run();
            console.log(`ok    ${name}`);
        } catch (error) {
            failed++;
            console.log(`FAIL  ${name}\n${error.stack}`);
        }
    }
    console.log(`${tests.length - failed} of ${tests.length} passed`);
    process.exitCode = failed ? 1 : 0;
})();
