// node spec/run.js [repository root] [compiler]
//
// Checks the language server, `helium lsp`, through the same client as the extension. The .he files in the repository are
// used as examples too.

'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { Client } = require('../src/client');
const { findCompiler } = require('../src/compiler');

const root = path.resolve(process.argv[2] || path.join(__dirname, '../../..'));
const helium = process.argv[3] ? path.resolve(process.argv[3]) : findCompiler('', [root]);
if (!helium) throw new Error('The compiler was not found. Build it first.');
process.env.HELIUM_HOME = root;

const tests = [];
const test = (name, run) => tests.push({ name, run });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- A pretend editor ---

const uriOf = (file) => `file://${file}`;
const fileOf = (uri) => decodeURIComponent(uri.replace('file://', ''));
const positionAt = (text, offset) => {
    const lines = text.slice(0, offset).split('\n');
    return { line: lines.length - 1, character: lines.pop().length };
};
const offsetAt = (text, { line, character }) => text.split('\n').slice(0, line).reduce((sum, l) => sum + l.length + 1, 0) + character;

class Editor {
    // `files` has the text of each open file. They don't exist on disk.
    static async open(files, folders = []) {
        const editor = new Editor();
        editor.errors = new Map();
        editor.failure = null;
        editor.client = new Client(helium, {
            onNotify: (_, { uri, diagnostics }) => editor.errors.set(fileOf(uri), diagnostics),
            onExit: (message) => { editor.failure = (editor.failure || '') + message; },
            onError: (text) => { editor.failure = (editor.failure || '') + text; },
        });
        editor.files = files;
        await editor.client.start(folders.map(uriOf), 'onType');
        for (const [file, text] of Object.entries(files)) {
            editor.client.notify('textDocument/didOpen', { textDocument: { uri: uriOf(file), text } });
        }
        return editor;
    }

    change(file, text) {
        this.files[file] = text;
        this.client.notify('textDocument/didChange', { textDocument: { uri: uriOf(file) }, contentChanges: [{ text }] });
    }

    ask(method, params = {}, file = '/v/main.he') {
        return this.client.request(`textDocument/${method}`, { textDocument: { uri: uriOf(file) }, ...params });
    }

    at(method, offset, params = {}) {
        return this.ask(method, { position: positionAt(this.files['/v/main.he'], offset), ...params });
    }

    async diagnostics(file = '/v/main.he', seconds = 10) {
        for (let i = 0; i < seconds * 50 && !this.errors.has(file); i++) await wait(20);
        assert(this.errors.has(file), this.failure || `no diagnostics for ${file}`);
        return this.errors.get(file);
    }

    async close() {
        await this.client.stop();
        assert.strictEqual(this.failure, null);
    }
}

// Opens one file, with `|` as the cursor, and passes both to `run`.
async function withFile(source, run, others = {}) {
    const offset = source.indexOf('|');
    const text = offset < 0 ? source : source.slice(0, offset) + source.slice(offset + 1);
    const editor = await Editor.open({ '/v/main.he': text, ...others });
    try {
        return await run(editor, offset, text);
    } finally {
        await editor.close();
    }
}

const label = (hover) => hover && hover.contents.value.split('\n')[1];

// The type of the last variable or parameter with this name
const typeOf = (source, name) => withFile(source, async (editor, _, text) => {
    let type = null;
    for (const found of text.matchAll(new RegExp(`\\b${name}\\b`, 'g'))) {
        const match = new RegExp(`^(?:let )?${name}: (.*)$`).exec(label(await editor.at('hover', found.index)) || '');
        if (match) [, type] = match;
    }
    return type;
});
const names = async (source, others) => (await withFile(source, (editor, offset) => editor.at('completion', offset), others));
const labels = async (source, others) => (await names(source, others)).map((item) => item.label);
const definitionLine = (source) => withFile(source, async (editor, offset) => {
    const found = await editor.at('definition', offset);
    return found && found.range.start.line + 1;
});
function edited(text, edits) {
    for (const { range, newText } of [...edits].sort((a, b) => offsetAt(text, b.range.start) - offsetAt(text, a.range.start))) {
        text = text.slice(0, offsetAt(text, range.start)) + newText + text.slice(offsetAt(text, range.end));
    }
    return text;
}
// Renames the name at the cursor, and returns every file afterwards.
const renameIn = (source, newName, others = {}) => withFile(source, async (editor, offset) => {
    const { changes } = await editor.at('rename', offset, { newName });
    return Object.fromEntries(Object.entries(editor.files).map(([file, text]) => [file, edited(text, changes[uriOf(file)] || [])]));
}, others);
const renamed = async (source, name) => (await renameIn(source, name))['/v/main.he'];
const format = (source) => withFile(source.replace('|', ''), async (editor, _, text) => {
    const edits = await editor.ask('formatting');
    return edits && edited(text, edits);
});

// --- Types and names ---

test('infers types', async () => {
    const source = 'fn f(a: int) -> bool = a > 1\nfn g() -> func(int) -> bool = f\n';
    assert.strictEqual(await typeOf(source + 'let x = f(1)', 'x'), 'bool');
    assert.strictEqual(await typeOf(source + 'let x = f', 'x'), 'func(int) -> bool');
    assert.strictEqual(await typeOf(source + 'let x = g()(2)', 'x'), 'bool');
    assert.strictEqual(await typeOf('extern fn abs(x: c_int) -> c_int\nlet x = -abs(1) * 2', 'x'), 'int');
    assert.strictEqual(await typeOf('for (i, s in ["a"]) { let v = s }', 'v'), 'string');
    assert.strictEqual(await typeOf('enum E { A(n: float) }\nmatch (E.A(1.5)) { A(m) { print(m) } }', 'm'), 'float');
    assert.strictEqual(await typeOf('fn map<A, B>(xs: list<A>, f: func(A) -> B) -> list<B> = []\nlet x = map(["a"], fn (s) = s.len)', 's'), 'string');
    assert.strictEqual(await typeOf('fn map<A, B>(xs: list<A>, f: func(A) -> B) -> list<B> = []\nlet x = map(["a"], fn (s) = s.len)', 'x'), 'list<int>');
    // The compiler knows what was checked.
    const node = 'struct Node { next: ?*Node }\n';
    assert.strictEqual(await typeOf(node + 'fn f(n: *Node) {\n if (n.next) { let x = n.next }\n}', 'x'), '*Node');
});

test('resolves names like the checker', async () => {
    assert.strictEqual(await definitionLine('let x = 1\n{\n let x = |x + 1\n}'), 1);
    assert.strictEqual(await definitionLine('let x = 1\n{\n let x = 2\n print(|x)\n}'), 3);
    assert.strictEqual(await definitionLine('let x = 1\n{\n let x = 2\n}\nprint(|x)'), 1);
    assert.strictEqual(await definitionLine('|f()\nfn f() {}'), 2);
    assert.strictEqual(await definitionLine('fn f(a: int)\n{\n print(|a)\n}'), 1);
    assert.strictEqual(await definitionLine('print(|nope)'), null);
    assert.strictEqual(await definitionLine('let x = 1\nprint("a {"b {|x}"} c")'), 1);
    assert.strictEqual(await definitionLine('const A = 1\nmatch (1) { |A {} else {} }'), 1);
    assert.strictEqual(await definitionLine('let k = 1\nlet f = fn (x: int) = x + |k'), 1);
    assert.strictEqual(await definitionLine('struct P { x: int }\nfn f<T>(\n x: |T) {}'), 2);
    assert.strictEqual(await definitionLine('enum E {\n A\n B(e: int)\n}\nlet e = E.|B(1)'), 3);
    assert.strictEqual(await definitionLine('struct P {\n x: int\n}\nlet p = P { |x: 1 }'), 2);
});

test('shows signatures and comments', async () => {
    const hover = (source) => withFile(source, async (editor, offset) => (await editor.at('hover', offset)).contents.value);
    assert.strictEqual(await hover('// Adds <1>.\n// Really.\npub fn |f(a: int) -> int = a + 1'),
        '```helium\nfn f(a: int) -> int\n```\n\nAdds \\<1>.\nReally.');
    assert.strictEqual(await hover('/*\n * Adds.\n */\nextern fn |f()'), '```helium\nextern fn f()\n```\n\nAdds.');
    assert.strictEqual(await hover('// Not this.\n\nfn |f() {}'), '```helium\nfn f()\n```');
    assert.strictEqual(await hover('//! out: 1\nfn |f() {}'), '```helium\nfn f()\n```');
    assert.strictEqual(await hover('struct P {\n    x: int // in meters\n}\nfn f(p: P) = print(p.|x)'), '```helium\nP.x: int\n```\n\nin meters');
    assert.strictEqual(await hover('const |N = 1 +\n    2'), '```helium\nconst N: int = 1 + 2\n```');
    assert.match(await hover('use <std.maybe>\nlet x = |maybe.Maybe.Some(1)'), /^```helium\nuse <std.maybe>\n```\n\nA value that may be missing/);
});

test('finds every use, and which ones write', async () => {
    const source = 'let |x = 1\nx += 1\nprint("{x} \\{x}")\nfn f(x: int) = print(x)';
    const [references, highlights] = await withFile(source, async (editor, offset) => [
        await editor.at('references', offset, { context: { includeDeclaration: false } }), await editor.at('documentHighlight', offset),
    ]);
    assert.deepStrictEqual(references.map((r) => r.range.start), [{ line: 1, character: 0 }, { line: 2, character: 8 }]);
    assert.deepStrictEqual(highlights.map((h) => h.kind), [2, 3, 2]);
});

test('lists what a file declares', async () => {
    const source = 'struct P { x: int }\nfn P.get(self: P) -> int = self.x\nenum E { A, B(n: int) }\nconst N = 1\nlet v = "a"\n{ let w = 1 }\ntest "adds" {}\nfn f() {}';
    const symbols = await withFile(source, (editor) => editor.ask('documentSymbol'));
    const show = (s) => s.name + (s.detail && ` ${s.detail}`) + (s.children.length ? ` [${s.children.map(show).join(', ')}]` : '');
    assert.deepStrictEqual(symbols.map(show),
        ['P [x int, get (P) -> int]', 'E [A, B]', 'N int', 'v string', 'test "adds"', 'f ()']);
});

test('shows the types that are left out', async () => {
    const source = 'let a = 1\nlet b = a + 1\nlet c: int = b\nlet f = fn (x) = x\nlet g: func(int) -> int = fn (y) = y\nlet d = print(1)';
    const hints = await withFile(source, (editor) => editor.ask('inlayHint', {
        range: { start: { line: 0, character: 0 }, end: { line: 99, character: 0 } },
    }));
    assert.deepStrictEqual(hints.map((h) => [h.position.line, h.label]), [[1, ': int'], [4, ': int']]);
});

// --- Writing code ---

test('offers the names in scope', async () => {
    const own = async (source) => (await labels(source)).filter((name) => /^(\w|top)$/.test(name)).sort();
    assert.deepStrictEqual(await own('let top = 1\nfn f(a: int) {\n let b = 1\n { let c = 1 }\n |\n}\n'), ['a', 'b', 'f']);
    assert.deepStrictEqual(await own('let top = 1\nfn f(a: int) {}\n|'), ['f', 'top']);
    assert.deepStrictEqual(await own('fn f(a: int) -> int = |'), ['a', 'f']);
    assert.deepStrictEqual(await own('fn f(a: int) {\n if (a > \n |\nfn g(b: int) {}'), ['a', 'f', 'g']);
    for (const source of ['let |', 'fn |', 'struct P|', 'for (|', 'for (i, |', '// |', 'print("|")', 'use <std.io> as |', 'print("a {1} |")']) {
        assert.deepStrictEqual(await labels(source), [], source);
    }
    assert((await labels('print("{|}")')).includes('println'));
});

test('offers `test` where a test can start', async () => {
    for (const [source, expected] of [['|', true], ['fn f() {}\nte|', true], ['fn f() {}\n    te|', true],
        ['let s = "{1}"\n\tte|\nfn f() {}', true], ['fn f() {\n    te|\n}', false], ['f(\n    te|\n)', false], ['let x = te|', false]]) {
        assert.strictEqual((await labels(source)).includes('test'), expected, source);
    }
    assert.strictEqual((await labels('fn f() {\nte|\n}')).includes('test'), false);
    assert.strictEqual((await labels('fn f() {} te|')).includes('test'), false);
});

test('offers members after a dot', async () => {
    const types = 'enum E { A, B(n: int) }\nstruct P { x: int, y: int }\n';
    assert.deepStrictEqual(await labels(types + 'let e = E.|\nlet z = 1'), ['A', 'B']);
    assert.deepStrictEqual(await labels(types + 'fn f(p: *P) {\n p.|\n}'), ['x', 'y']);
    assert.deepStrictEqual(await labels(types + 'fn P.length(self: P) {}\nlet p = P { x: 1, y: 1 }\np.le|\n'), ['x', 'y', 'length']);
    assert.deepStrictEqual(await labels('let l = [1]\nl.pu|'), ['len', 'push', 'pop']);
    assert.deepStrictEqual(await labels('"a".|'), ['len', 'ptr']);
    assert.deepStrictEqual(await labels(types + 'if (E.|) {}'), ['A', 'B']);
    const [, variant] = await names(types + 'let e = E.|');
    assert.deepStrictEqual([variant.insertText, variant.detail], ['B($0)', 'E.B(n: int)']);
    const others = { '/v/a.he': 'pub const N = 1\nconst M = 2\npub struct P { x: int }\npub enum E { A }\npub fn f() {}\nfn P.get(self: P) {}' };
    assert.deepStrictEqual(await labels('use "a.he"\na.|', others), ['P', 'E', 'N', 'f']);
    assert.deepStrictEqual(await labels('use "a.he"\nlet x: a.| = 1', others), ['P', 'E']);
    assert.deepStrictEqual(await labels('use "a.he"\nfn f(p: a.P) = p.|', others), ['x']);
    assert.deepStrictEqual(await labels('use "a.he" { P, |}', others), ['E', 'N', 'f']);
});

test('offers types and cases where they fit', async () => {
    const types = await labels('struct P {}\nfn f<T>(x: |) {}');
    assert(['int', 'list', 'P', 'T'].every((name) => types.includes(name)) && !types.includes('print') && !types.includes('c_int'), types);
    assert((await labels('extern fn f(x: |)')).includes('c_int'));
    const e = 'enum E { A, B(n: int), C }\nfn f(e: E) {\n match (e) {\n  A {}\n  ';
    assert.deepStrictEqual((await names(e + '|\n }\n}')).map((i) => i.insertText || i.label), ['B(n) {\n\t$0\n}', 'C {\n\t$0\n}', 'else']);
    assert.deepStrictEqual(await labels(e + 'B|\n }\n}'), ['B', 'C', 'else']);
});

test('finds the call around the cursor', async () => {
    const argument = (source) => withFile(source, async (editor, offset) => {
        const found = await editor.at('signatureHelp', offset);
        if (!found) return null;
        const [{ label: text, parameters }] = found.signatures;
        const parameter = parameters[found.activeParameter];
        return [text, parameter && text.slice(...parameter.label)];
    });
    const fns = 'fn f(a: int, b: list<int>) -> int = a\nfn g(a: int) {}\n';
    assert.deepStrictEqual(await argument(fns + 'g(f(1, |2))'), ['f(a: int, b: list<int>) -> int', 'b: list<int>']);
    assert.deepStrictEqual(await argument(fns + 'g(f(1, [2])|)'), ['g(a: int)', 'a: int']);
    assert.deepStrictEqual(await argument(fns + 'f(1, |'), ['f(a: int, b: list<int>) -> int', 'b: list<int>']);
    assert.deepStrictEqual(await argument(fns + 'f(|\nlet x = 1'), ['f(a: int, b: list<int>) -> int', 'a: int']);
    assert.deepStrictEqual(await argument('println(|)'), ['println(value)', 'value']);
    assert.deepStrictEqual(await argument('struct P {}\nfn P.at(self: P, i: int) {}\nP {}.at(|)'), ['P.at(self: P, i: int)', 'i: int']);
    assert.deepStrictEqual(await argument('enum E { A(x: func(int, int) -> int, y: int) }\nlet e = E.A(1, |)'),
        ['E.A(x: func(int, int) -> int, y: int)', 'y: int']);
    assert.deepStrictEqual(await argument('let h = fn (x: int) = x\nh(|)'), ['func(int) -> int', 'int']);
    assert.strictEqual(await argument(fns + 'g(2)|'), null);
});

test('renames without changing meaning', async () => {
    assert.strictEqual(await renamed('let |x = 1\n{ let x = x }\nx = 2', 'y'), 'let y = 1\n{ let x = y }\ny = 2');
    assert.strictEqual(await renamed('let |x = 1\nx += 1\nprint("{x} \\{x}")', 'long'), 'let long = 1\nlong += 1\nprint("{long} \\{x}")');
    await assert.rejects(renamed('let |x = 1\nlet y = 2', 'y'), /already used/);
    await assert.rejects(renamed('let |x = 1\n{ let y = 2\n print(x) }', 'y'), /already used/);
    await assert.rejects(renamed('fn f(|a: int) { let b = a }', 'b'), /already used/);
    await assert.rejects(renamed('let |k = 1\nlet f = fn (x: int) = x + k', 'x'), /already used/);
    await assert.rejects(renamed('let |x = 1', 'while'), /reserved/);
    await assert.rejects(renamed('let |x = 1', '1a'), /not a valid name/);
    const source = 'struct P { x: int }\nfn P.|get(self: *P) -> int = self.x\nfn get() {}\nprint(P { x: 1 }.get())';
    assert.strictEqual(await renamed(source, 'read'), source.replace('|get', 'read').replace('}.get', '}.read'));
    await assert.rejects(renamed(source, 'x'), /already used/);
    assert.strictEqual(await renamed('fn f<|T>(x: T) -> T { let y: T = x }\nstruct T {}', 'U'), 'fn f<U>(x: U) -> U { let y: U = x }\nstruct T {}');
});

test('renames across files', async () => {
    const lib = 'pub fn f() {}\npub fn g() = f()';
    assert.deepStrictEqual(await renameIn('use "lib.he"\nlib.|f()', 'h', { '/v/lib.he': lib, '/v/other.he': 'fn f() {}' }), {
        '/v/main.he': 'use "lib.he"\nlib.h()', '/v/lib.he': 'pub fn h() {}\npub fn g() = h()', '/v/other.he': 'fn f() {}',
    });
    assert.deepStrictEqual(await renameIn('use "lib.he" { f }\n|f()', 'h', { '/v/lib.he': lib }), {
        '/v/main.he': 'use "lib.he" { h }\nh()', '/v/lib.he': 'pub fn h() {}\npub fn g() = h()',
    });
    // Other files can have the same names.
    assert.strictEqual((await renameIn('use "lib.he"\nfn h() = lib.|f()', 'h', { '/v/lib.he': lib }))['/v/main.he'], 'use "lib.he"\nfn h() = lib.h()');
    await assert.rejects(renameIn('use "lib.he"\nlib.|f()', 'g', { '/v/lib.he': lib }), /already used/);
    await assert.rejects(renameIn('use "lib.he" { f }\nlet h = 1\nfn h() {}\n|f()', 'h', { '/v/lib.he': lib }), /already used/);
    await assert.rejects(renameIn('use <std.io>\nio.|flush()', 'h'), /library/);
    assert.strictEqual((await renameIn('use "lib.he" as a\n|a.f()', 'b', { '/v/lib.he': lib }))['/v/main.he'], 'use "lib.he" as b\nb.f()');
    await assert.rejects(renameIn('use "lib.he"\n|lib.f()', 'b', { '/v/lib.he': lib }), /write `as`/);
});

// --- Errors ---

test('shows errors, also from other files', async () => {
    const errors = await withFile('use "lib.he"\nprint("😀" + nope)', (editor) => editor.diagnostics(), { '/v/lib.he': 'pub fn f() = 1 + ""' });
    assert.deepStrictEqual(errors.map((e) => [e.range.start.line, e.range.start.character, e.range.end.character, e.message]), [
        [1, 13, 17, '`nope` is not declared'],
        [0, 5, 11, 'lib.he:1:16: `+` doesn\'t work on int and string'],
    ].sort((a, b) => errors.findIndex((e) => e.message === a[3]) - errors.findIndex((e) => e.message === b[3])));
    const other = errors.find((e) => e.relatedInformation);
    assert.strictEqual(fileOf(other.relatedInformation[0].location.uri), '/v/lib.he');
});

test('follows changes to other files', async () => {
    const editor = await Editor.open({ '/v/main.he': 'use "lib.he"\nlib.f(1)', '/v/lib.he': 'pub fn f() {}' });
    assert.strictEqual((await editor.diagnostics()).length, 1);
    editor.errors.clear();
    editor.change('/v/lib.he', 'pub fn f(x: int) {}');
    assert.strictEqual((await editor.diagnostics()).length, 0);
    await editor.close();
});

test('fixes errors', async () => {
    const fix = (source) => withFile(source, async (editor, _, text) => {
        const diagnostics = await editor.diagnostics();
        const actions = await editor.ask('codeAction', { context: { diagnostics } });
        return actions.map((a) => [a.title, edited(text, a.edit.changes[uriOf('/v/main.he')])]);
    }, { '/v/m.he': 'pub fn top() {}' });
    const e = 'enum E { A, B(n: int), C }\nfn f(e: E) {\n';
    assert.deepStrictEqual(await fix(e + '    match (e) {\n        A {}\n    }\n}'), [['Add the missing cases',
        e + '    match (e) {\n        A {}\n        B(n) {\n        }\n        C {\n        }\n    }\n}']]);
    assert.deepStrictEqual(await fix('use "m.he"\ntop()'), [['Write `m.top`', 'use "m.he"\nm.top()']]);
    assert.deepStrictEqual(await fix('fn f() = 1'), [['Add `-> int`', 'fn f() -> int = 1']]);
    assert.deepStrictEqual(await fix('fn f() -> void = 1'), []);
});

// --- Formatting ---

test('formats', async () => {
    assert.strictEqual(
        await format('\n\nfn f() -> int {\nif (1) {\n-> 1  \n   }\n\n\n  elif (2)\n{ -> 2 }\n      -> g(\n1,\n2\n)\n}'),
        'fn f() -> int {\n    if (1) {\n        -> 1\n    }\n\n    elif (2)\n    { -> 2 }\n    -> g(\n        1,\n        2\n    )\n}\n');
    assert.strictEqual(await format('let x=1+\n2 +\n3\nprint( x )'), 'let x = 1 +\n    2 +\n    3\nprint(x)\n');
    assert.strictEqual(await format('{\nlet s = "a  \n  b  \n\n\n c"\n}'), '{\n    let s = "a  \n  b  \n\n\n c"\n}\n');
    assert.strictEqual(await format('{\n/*\n * a\n */\n}'), '{\n    /*\n     * a\n     */\n}\n');
    assert.strictEqual(await format('{\r\nx = 1\r\n}\r\n'), '{\r\n    x = 1\r\n}\r\n');
    assert.strictEqual(await format(''), '');
    assert.strictEqual(await format('let x = ('), null);
});

// --- The extension ---

test('connects to VS Code', async () => {
    const text = 'enum E { A, B(n: int) }\nlet x = 1\nlet y = x + 1\nprint(nope)\nlet e = E.\n';
    const { vscode, providers, commands, diagnostics, output } = pretendVSCode(text);
    const Module = require('module');
    const { _load: load } = Module;
    Module._load = (name, ...rest) => (name === 'vscode' ? vscode : load(name, ...rest));
    const { activate } = require('../src/extension');
    Module._load = load;
    const context = { subscriptions: [] };
    activate(context);

    const [document] = vscode.workspace.textDocuments;
    const position = new vscode.Position(2, 8);
    const ask = (kind, method, ...rest) => providers[kind][method](document, ...rest);
    assert.match((await ask('Hover', 'provideHover', position)).contents.value, /let x: int/, output.join(''));
    assert.strictEqual((await ask('Definition', 'provideDefinition', position)).range.start.line, 1);
    assert.strictEqual((await ask('Reference', 'provideReferences', position, { includeDeclaration: true })).length, 2);
    assert.strictEqual((await ask('DocumentSymbol', 'provideDocumentSymbols')).length, 4);
    assert.strictEqual((await ask('DocumentHighlight', 'provideDocumentHighlights', position)).length, 2);
    assert.strictEqual((await ask('InlayHints', 'provideInlayHints', { start: new vscode.Position(0, 0), end: new vscode.Position(9, 0) })).length, 1);
    assert((await ask('DocumentSemanticTokens', 'provideDocumentSemanticTokens')).data.length > 0);
    assert.strictEqual(await ask('SignatureHelp', 'provideSignatureHelp', position), null);
    assert.deepStrictEqual(await ask('DocumentLink', 'provideDocumentLinks'), []);
    assert.deepStrictEqual(await ask('DocumentFormattingEdit', 'provideDocumentFormattingEdits'), []);
    const items = await ask('CompletionItem', 'provideCompletionItems', new vscode.Position(4, 10));
    assert.deepStrictEqual(items.map((item) => [item.label, Boolean(item.command)]), [['A', false], ['B', true]]);
    assert.strictEqual((await providers.WorkspaceSymbol.provideWorkspaceSymbols('E')).some((symbol) => symbol.name === 'E'), true);
    const errors = () => diagnostics.get(document.uri.toString()) || [];
    for (let i = 0; i < 200 && !errors().length; i++) await wait(20);
    assert.strictEqual(errors().length, 1); // the syntax error

    await commands['helium.restart']();
    assert(await ask('Hover', 'provideHover', position));
    for (const command of vscode.package.contributes.commands) assert(commands[command.command], command.command);
    for (const subscription of context.subscriptions) subscription.dispose();
});

// Only as much of VS Code as the extension uses, with one open document.
function pretendVSCode(text) {
    const make = (...names) => class {
        constructor(...values) { names.forEach((name, i) => { this[name] = values[i]; }); }
    };
    const uri = (value) => ({ toString: () => value, scheme: value.split(':')[0], path: value.slice(7), fsPath: value.slice(7) });
    const document = { languageId: 'helium', uri: uri('file:///v/main.he'), version: 1, getText: () => text };
    const [providers, commands, diagnostics, output] = [{}, {}, new Map(), []];
    const nothing = () => ({ dispose() {} });
    const languages = new Proxy({
        createDiagnosticCollection: () => ({
            set: (at, found) => diagnostics.set(at.toString(), found), clear: () => diagnostics.clear(), dispose() {},
        }),
        registerWorkspaceSymbolProvider: (provider) => { providers.WorkspaceSymbol = provider; return nothing(); },
    }, {
        get: (own, name) => own[name] || ((_, provider) => {
            providers[/^register(.*)Provider$/.exec(name)[1]] = provider;
            return nothing();
        }),
    });
    const settings = { compilerPath: helium, check: 'onType', 'inlayHints.types': true };
    const vscode = {
        package: require('../package.json'),
        languages,
        commands: { registerCommand: (name, run) => { commands[name] = run; return nothing(); } },
        window: { createOutputChannel: () => ({ append: (t) => output.push(t), appendLine: (t) => output.push(`${t}\n`), dispose() {} }) },
        workspace: new Proxy({
            isTrusted: true, workspaceFolders: undefined, textDocuments: [document],
            getConfiguration: () => ({ get: (name) => settings[name] }),
            createFileSystemWatcher: () => ({ onDidCreate: nothing, onDidChange: nothing, onDidDelete: nothing, dispose() {} }),
            registerTextDocumentContentProvider: nothing,
        }, { get: (own, name) => (name in own ? own[name] : nothing) }),
        Uri: { parse: uri },
        EventEmitter: class { constructor() { this.event = nothing; } dispose() {} },
        CodeActionKind: { QuickFix: 'quickfix' },
        Position: make('line', 'character'), Range: make('start', 'end'), Location: make('uri', 'range'), Hover: make('contents', 'range'),
        MarkdownString: make('value'), SnippetString: make('value'), Diagnostic: make('range', 'message', 'severity'),
        DiagnosticRelatedInformation: make('location', 'message'), DocumentSymbol: make('name', 'detail', 'kind', 'range', 'selectionRange'),
        SymbolInformation: make('name', 'kind', 'containerName', 'location'), CompletionItem: make('label', 'kind'),
        DocumentHighlight: make('range', 'kind'), DocumentLink: make('range', 'target'), InlayHint: make('position', 'label', 'kind'),
        SemanticTokens: make('data'), SemanticTokensLegend: make('types', 'modifiers'), SignatureHelp: make(),
        SignatureInformation: make('label', 'documentation'), ParameterInformation: make('label'),
    };
    return { vscode, providers, commands, diagnostics, output };
}

// --- Everything at once ---

test('survives half-typed code', async () => {
    let whole = 'const N = 1\nfor (i, x in 0..N) { x += "a {i + "{x}"} b" }\nuse <std.maybe> { Maybe }\nuse "a.he" as c\npub enum E { A(n: int), B }\nstruct S { a: int }\nfn f(x: func(int) -> *S) -> E {\n' +
        " match (x) { A(n) { -> n } else {} }\n let q = (new S { a: 1 }).a[1:2]?.x\n c.T { a: c.f }\n}\nlet y: list<int>= [1, '\\n']\ny.push(1)\n";
    whole += 'let f = fn (a, b: ?*int) -> float { -> 1.5e3 } x >>= ~1 << 2\ny.sort(fn (a) = a >> 1)\ntest "t" { f(1) }\n';
    whole += 'fn S.get<T>(self: *S, x: list<T>) -> Maybe<T> = Maybe.Some(x[0])\nlet z: Maybe<Maybe<int>>= S { a: 1 }.get([Maybe.Some(1)])\n';
    const editor = await Editor.open({ '/v/main.he': '', '/v/a.he': 'pub struct T { a: int }\npub fn f() -> int = 1' });
    const everything = [];
    const range = { start: { line: 0, character: 0 }, end: { line: 99, character: 0 } };
    for (let i = 0; i <= whole.length; i++) {
        for (const [text, offset] of [[whole.slice(0, i), i], [whole.slice(i), 0], [whole.slice(0, i) + whole.slice(i + 1), i]]) {
            editor.change('/v/main.he', text);
            for (const method of ['completion', 'signatureHelp', 'hover']) everything.push(editor.at(method, offset));
            for (const method of ['documentSymbol', 'semanticTokens/full', 'formatting', 'documentLink']) everything.push(editor.ask(method));
            everything.push(editor.ask('inlayHint', { range }));
        }
        if (i % 50 === 0) await Promise.all(everything.splice(0));
    }
    await Promise.all(everything);
    await editor.close();
});

function examples(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return /^(\.|build|cmake-|node_modules)/.test(entry.name) ? [] : examples(file);
        return entry.name.endsWith('.he') ? [file] : [];
    });
}
const files = examples(root);

test(`agrees with the command line on ${files.length} files`, async () => {
    const texts = Object.fromEntries(files.map((file) => [file, fs.readFileSync(file, 'utf8')]));
    const editor = await Editor.open(texts);
    await editor.diagnostics(files[files.length - 1], 60); // for all of them
    for (const file of files) {
        const text = texts[file];
        const found = await editor.diagnostics(file);
        // tests/run.py checks that the compiler finds these. The ones in other files are at the `use`.
        const expected = [...text.matchAll(/^\/\/! (error|warning): (\d+):(\d+): (.*)$/gm)].map((e) => [+e[2] - 1, e[4]]);
        const own = found.filter((e) => !e.relatedInformation).map((e) => [e.range.start.line, e.message.replaceAll(file, 'program.he').replaceAll(path.dirname(file) + '/', '')]);
        const sorted = (errors) => errors.map((e) => JSON.stringify(e)).sort();
        if (!file.includes('/lib/')) assert.deepStrictEqual(sorted(own), sorted(expected), file);
        if (found.some((e) => e.severity === 1)) continue;

        // In a valid program, it must know what every name is.
        const { data } = await editor.ask('semanticTokens/full', {}, file);
        const known = new Set();
        let [line, character] = [0, 0];
        for (let i = 0; i < data.length; i += 5) {
            character = data[i] ? data[i + 1] : character + data[i + 1];
            line += data[i];
            known.add(`${line}:${character}`);
        }
        const lines = text.split('\n');
        const dump = execFileSync(helium, ['--dump', 'tokens', file], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
        for (const token of dump) {
            const name = /:(\d+):(\d+) identifier "(\w+)"/.exec(token);
            if (!name || ['_', 'in', 'as'].includes(name[3])) continue;
            const at = lines[name[1] - 1];
            const start = Buffer.from(at).subarray(0, name[2] - 1).toString().length;
            if (/\.$/.test(at.slice(0, start)) && ['len', 'ptr', 'push', 'pop'].includes(name[3])) continue;
            const isLabel = /^\s*use\b/.test(at) || (name[3] === 'list' && at[start + 4] === '<') ||
                (name[3] === 'test' && start === 0) || /^\s*\w+: /.test(at.slice(start)) && !known.has(`${name[1] - 1}:${start}`) && isVariantField(texts[file], name[1] - 1);
            assert(isLabel || known.has(`${name[1] - 1}:${start}`), `${file}:${name[1]}:${name[2]}: ${name[3]}`);
        }
        // Formatting works for everything that has no syntax errors, and doing it twice changes nothing.
        const formatted = edited(text, await editor.ask('formatting', {}, file));
        editor.change(file, formatted);
        assert.deepStrictEqual(await editor.ask('formatting', {}, file), [], file);
        editor.change(file, text);
    }
    await editor.close();
});

// The names of a variant's values are only labels.
function isVariantField(text, line) {
    const before = text.split('\n').slice(0, line + 1).join('\n');
    return before.lastIndexOf('enum ') > Math.max(before.lastIndexOf('struct '), before.lastIndexOf('\nfn '), before.lastIndexOf('\npub fn '));
}

(async () => {
    let failed = 0;
    for (const { name, run } of tests) {
        const start = Date.now();
        try {
            await run();
            console.log(`ok    ${name}${Date.now() - start > 5000 ? ` (${Math.round((Date.now() - start) / 1000)} s)` : ''}`);
        } catch (error) {
            failed++;
            console.log(`FAIL  ${name}\n${error.stack}`);
        }
    }
    console.log(`${tests.length - failed} of ${tests.length} passed`);
    process.exit(failed ? 1 : 0);
})();
