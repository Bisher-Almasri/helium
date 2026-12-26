// Understands Helium source well enough to drive the editor. It has no dependency on VS Code.
//
// Unlike the compiler it never fails: it skips whatever it can't read and carries on, because the file is
// usually half-typed. It doesn't report errors either; those come from the compiler.
//
// It follows compiler/tokens/, parser/ and checker/; keep it in step with them.

'use strict';

const KEYWORDS = new Set(['let', 'if', 'else', 'elif', 'while', 'for', 'break', 'continue', 'fn', 'extern',
    'struct', 'enum', 'match', 'use', 'pub', 'const', 'new', 'null', 'true', 'false']);
const TYPES = new Set(['int', 'byte', 'string', 'bool', 'void', 'func', 'float', 'c_int', 'c_double', 'c_func', 'auto']);
const CASTS = new Set(['int', 'float', 'byte', 'string']); // types that can be called to convert a value
const BUILTINS = new Set(['exit', 'print', 'println']);
const RESERVED = new Set([...KEYWORDS, ...TYPES, ...BUILTINS]);

// `>>` and `>>=` aren't here, since `list<list<int>>` ends with two `>`; see operator().
const SYMBOLS = ['<<=', '->', '==', '!=', '<=', '>=', '&&', '||', '<<', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '..'];
const PRECEDENCE = {
    '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '|': 5, '^': 6, '&': 7, '<<': 8, '>>': 8,
    '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
};
const ASSIGNMENTS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

// --- Tokens ---

// Offsets are UTF-16 code units, as in VS Code. `nl` says whether a newline came before the token.
//
// A string with expressions in it is split up: `"a {x} b"` is the string `"a {`, the tokens of `x`, and the
// string `} b"`. All but the last of its strings have `opens` set.
function tokenize(text) {
    const tokens = [];
    const comments = [];
    let i = 0;
    let nl = false;
    const depths = []; // for each string we are inside an expression of, how many `{` are open in that
    const add = (type, end, opens = false) => {
        tokens.push({ type, text: text.slice(i, end), start: i, end, nl, opens });
        i = end;
        nl = false;
    };

    // Reads a string, or the rest of one, up to the next expression in it.
    function addString() {
        const { end, opens } = stringPart(text, i);
        if (opens) depths.push(0);
        add('string', end, opens);
    }

    while (i < text.length) {
        const c = text[i];
        if (c === '\n') {
            nl = true;
            i++;
        } else if (/\s/.test(c)) {
            i++;
        } else if (text.startsWith('//', i)) {
            let end = text.indexOf('\n', i);
            if (end < 0) end = text.length;
            comments.push({ start: i, end, block: false });
            i = end;
        } else if (text.startsWith('/*', i)) {
            let end = text.indexOf('*/', i + 2);
            end = end < 0 ? text.length : end + 2;
            comments.push({ start: i, end, block: true });
            if (text.slice(i, end).includes('\n')) nl = true;
            i = end;
        } else if (/[A-Za-z_]/.test(c)) {
            let end = i + 1;
            while (end < text.length && /\w/.test(text[end])) end++;
            add(RESERVED.has(text.slice(i, end)) ? 'keyword' : 'ident', end);
        } else if (/[0-9]/.test(c)) {
            const [whole, fraction, exponent] = /^\d+(\.\d+)?([eE][-+]?\d+)?\w*/.exec(text.slice(i, i + 400));
            add(fraction || exponent ? 'float' : 'int', i + whole.length);
        } else if (c === '"') {
            addString();
        } else if (c === '}' && depths[depths.length - 1] === 0) {
            depths.pop();
            addString();
        } else if (c === "'") {
            const literal = /^'(?:\\.|[^'\\\n])'/u.exec(text.slice(i, i + 5));
            add('char', i + (literal ? literal[0].length : 1));
        } else {
            if (depths.length && (c === '{' || c === '}')) depths[depths.length - 1] += c === '{' ? 1 : -1;
            const symbol = SYMBOLS.find((s) => text.startsWith(s, i));
            add('symbol', i + (symbol ? symbol.length : 1));
        }
    }
    tokens.push({ type: 'eof', text: '', start: text.length, end: text.length, nl: true });
    return { tokens, comments };
}

// Strings may span lines. One that is never closed ends with its line, so that typing a `"`
// doesn't hide the rest of the file.
function stringPart(text, start) {
    let opened = 0; // after the first `{` of an expression
    for (let i = start + 1; i < text.length; i++) {
        if (text[i] === '\\') i++;
        else if (text[i] === '"') return opened ? { end: opened, opens: true } : { end: i + 1, opens: false };
        else if (text[i] === '{' && text[i + 1] !== '}') {
            const close = closingBrace(text, i + 1);
            if (close < 0) continue;
            opened = opened || i + 1;
            i = close;
        }
    }
    const newline = text.indexOf('\n', start);
    return { end: newline < 0 ? text.length : newline, opens: false };
}

// Where an expression in a string ends, or -1 if that isn't on the same line.
function closingBrace(text, start) {
    let depth = 0;
    for (let i = start; i < text.length && text[i] !== '\n'; i++) {
        if (text[i] === '}' && depth-- === 0) return i;
        if (text[i] === '{') depth++;
        if (text[i] === "'") i += text[i + 1] === '\\' ? 3 : 2;
        if (text[i] === '"') {
            i = closingQuote(text, i + 1);
            if (i < 0) return -1;
        }
    }
    return -1;
}

function closingQuote(text, start) {
    for (let i = start; i < text.length && text[i] !== '\n'; i++) {
        if (text[i] === '"') return i;
        if (text[i] === '\\') i++;
        if (text[i] === '{') {
            i = closingBrace(text, i + 1);
            if (i < 0) return -1;
        }
    }
    return -1;
}

// --- Types ---
// A type is { k, ... }, or null if it isn't known. A function that can still be used with different types has
// the symbols of its type parameters in `generic`. A struct or enum is { k: 'named', name, qualifier, scope, args }:
// its declaration is what `scope`, the names of the file that the type was written in, says that it is.

const simple = (k) => ({ k });
const INT = simple('int');
const FLOAT = simple('float');
const BOOL = simple('bool');
const STRING = simple('string');
const VOID = simple('void');
const BYTE = simple('byte');
const pointerTo = (of, nullable = false) => ({ k: 'pointer', of, nullable }); // `nullable` for a `?*T`

function typeToString(type) {
    if (!type) return '?';
    switch (type.k) {
        case 'func': return `func(${type.params.map(typeToString).join(', ')}) -> ${typeToString(type.ret)}`;
        case 'pointer': return `${type.nullable ? '?' : ''}*${typeToString(type.of)}`;
        case 'list': return `list<${typeToString(type.of)}>`;
        case 'named': return type.args.length ? `${type.name}<${type.args.map(typeToString).join(', ')}>` : type.name;
        case 'param': return type.symbol.name;
        default: return type.k;
    }
}

const isKnown = (type) =>
    !!type && (type.k === 'func' ? type.params.every(isKnown) && isKnown(type.ret)
        : type.k === 'named' ? type.args.every(isKnown)
            : 'of' in type ? isKnown(type.of) : true);

// The names of a file: what it declares itself, and what it gets from the files that it uses.
class Scope {
    constructor(uses) {
        this.functions = new Map(); // and constants. Types and functions may share a name.
        this.types = new Map();
        this.methods = new Map(); // by the name of their type, a dot, and their own name
        this.uses = uses;
        this.link = () => null; // the Scope of the file that a use leads to; set by Project
    }

    // What `math` is in `math.max`
    module(name) {
        const use = this.uses.find((u) => u.module && u.module.name === name);
        return (use && this.link(use)) || null;
    }

    find(table, name, qualifier = null) {
        if (qualifier !== null) {
            const other = this.module(qualifier);
            return (other && other[table].get(name)) || null;
        }
        if (this[table].has(name)) return this[table].get(name);
        for (const use of this.uses.filter((u) => u.names.some((token) => token.text === name))) {
            const other = this.link(use);
            if (other && other[table].has(name)) return other[table].get(name);
        }
        return null;
    }

    // Everything in this file that others could name
    declared() {
        return [...this.functions.values(), ...this.types.values()];
    }

    // Everything that this file takes from others by name
    imported() {
        return this.uses.flatMap((use) => use.names.flatMap(({ text }) =>
            ['functions', 'types'].map((table) => this.find(table, text)).filter((symbol) => symbol)));
    }
}

const declaration = (type) => (type && type.k === 'named' ? type.scope.find('types', type.name, type.qualifier) : null);

const paramType = (symbol) => ({ k: 'param', symbol });

// `bindings` is a Map from the symbols of type parameters to types. One that is bound to null isn't known.
function substitute(type, bindings) {
    if (!type || !bindings.size) return type;
    switch (type.k) {
        case 'param': return bindings.has(type.symbol) ? bindings.get(type.symbol) : type;
        case 'func': return { k: 'func', params: type.params.map((t) => substitute(t, bindings)), ret: substitute(type.ret, bindings) };
        case 'named': return type.args.length ? { ...type, args: type.args.map((t) => substitute(t, bindings)) } : type;
        case 'pointer':
        case 'list': return { ...type, of: substitute(type.of, bindings) };
        default: return type;
    }
}

// Binds the type parameters in `pattern` to what they have to be for it to fit `actual`.
function unify(pattern, actual, bindings) {
    if (!pattern || !actual) return;
    if (pattern.k === 'param' && bindings.has(pattern.symbol)) {
        if (!isKnown(bindings.get(pattern.symbol))) bindings.set(pattern.symbol, actual);
    } else if (pattern.k === actual.k) {
        if (pattern.k === 'func') {
            pattern.params.forEach((t, i) => unify(t, actual.params[i], bindings));
            unify(pattern.ret, actual.ret, bindings);
        } else if (pattern.k === 'named' && pattern.name === actual.name) {
            pattern.args.forEach((t, i) => unify(t, actual.args[i], bindings));
        } else if ('of' in pattern) {
            unify(pattern.of, actual.of, bindings);
        }
    }
}

// The type parameters of something generic, before anything is known about them
const unbound = (typeParams) => new Map((typeParams || []).map((symbol) => [symbol, null]));

// Binds type parameters from the arguments of a call.
function infer(patterns, args, bindings) {
    patterns.forEach((pattern, i) => {
        if (args[i] && !args[i].generic) unify(pattern, args[i], bindings);
    });
    // What a generic function is used as depends on the other arguments.
    patterns.forEach((pattern, i) => {
        if (!args[i] || !args[i].generic) return;
        const own = unbound(args[i].generic);
        unify(args[i], substitute(pattern, bindings), own);
        unify(pattern, substitute(args[i], own), bindings);
    });
    return bindings;
}

// Inside the language, C's `c_int` is an `int`, and its `c_double` is a `float`.
const visible = (type) => (type && type.k === 'c_int' ? INT : type && type.k === 'c_double' ? FLOAT : type);

// --- Analysis ---

/**
 * Returns:
 *   symbols  every declaration: { name, kind, type, start, end, declStart, declEnd, scopeStart,
 *            scopeEnd, topLevel, container, detail, doc }
 *   refs     every use of a symbol, including its declaration: { start, end, symbol, write }
 *   calls    { open, close, commas, callee, type } for signature help
 *   lets     variables whose type was inferred
 *   members  { dot, end, options } for completion after a `.`
 *   matches  { start, end, bodyStart, bodyEnd, type, covered, patterns }
 *   uses     { path, start, end, isLibrary, module, names, open, close }: what the file calls the other one, the
 *            tokens of the names that it takes from it, and where the braces around those are
 *   scope    the names of the file
 *
 * `link` returns the Scope of the file that one of the `uses` leads to, or null.
 */
function analyze(text, link = () => null) {
    const { tokens, comments } = tokenize(text);
    const symbols = [];
    const refs = [];
    const calls = [];
    const lets = [];
    const members = [];
    const matches = [];
    const uses = [];

    // These can be used before they are declared.
    const scope = new Scope(uses);
    scope.link = link;
    const { functions, types, methods } = scope;
    const keyOf = (symbol) => (symbol.kind === 'method' ? `${symbol.receiver}.${symbol.name}` : symbol.name);
    const tableOf = (symbol) => (symbol.kind === 'method' ? methods
        : symbol.kind === 'function' || symbol.kind === 'constant' ? functions : types);
    let typeParams = []; // of the declaration that we are in
    let scopes = [];
    let outer = null; // the top-level scope, while inside a function
    let pos = 0;
    let parens = 0;
    let expected = null; // the type that the expression to read next should have, if that is known
    let ret = null; // what the function that we are in returns: { type }

    const peek = (n = 0) => tokens[Math.min(pos + n, tokens.length - 1)];
    const next = () => tokens[pos < tokens.length - 1 ? pos++ : pos];
    const is = (value, n = 0) => peek(n).text === value && peek(n).type !== 'string';
    const accept = (value) => (is(value) ? next() : null);
    const atEnd = () => peek().type === 'eof';
    const lastEnd = () => (pos > 0 ? tokens[pos - 1].end : 0);

    // The `//` or `/* */` comments directly above a declaration.
    function docAbove(offset) {
        let lineStart = text.lastIndexOf('\n', offset - 1) + 1;
        const lines = [];
        for (let i = comments.length - 1; i >= 0; i--) {
            const comment = comments[i];
            if (comment.start >= lineStart) continue;
            const commentLine = text.lastIndexOf('\n', comment.start - 1) + 1;
            const alone = text.slice(commentLine, comment.start).trim() === '';
            const adjacent = /^[ \t\r]*\n$/.test(text.slice(comment.end, lineStart));
            if (!alone || !adjacent) break;
            const raw = text.slice(comment.start, comment.end);
            if (raw.startsWith('//!')) break; // for tests/run.py
            lines.unshift(comment.block
                ? raw.replace(/^\/\*+|\*+\/$/g, '').replace(/^[ \t]*\*(?!\*) ?/gm, '').trim()
                : raw.replace(/^\/+ ?/, '').trimEnd());
            lineStart = commentLine;
        }
        return lines.join('\n');
    }

    function addSymbol(kind, name, declStart, type, extra = {}) {
        const symbol = {
            name: name.text, kind, type, start: name.start, end: name.end, declStart, declEnd: name.end,
            scopeStart: name.end, scopeEnd: text.length, topLevel: false, container: null, detail: '', doc: '', ...extra,
        };
        symbols.push(symbol);
        refs.push({ start: name.start, end: name.end, symbol, write: true });
        return symbol;
    }

    function addRef(token, symbol, write = false) {
        if (symbol) refs.push({ start: token.start, end: token.end, symbol, write });
    }

    function declare(kind, name, declStart, type, extra) {
        const symbol = addSymbol(kind, name, declStart, type, extra);
        const scope = scopes[scopes.length - 1];
        scope.names.set(symbol.name, symbol);
        scope.symbols.push(symbol);
        return symbol;
    }

    function find(name) {
        for (let i = scopes.length - 1; i >= 0; i--) {
            if (scopes[i].names.has(name)) return scopes[i].names.get(name);
        }
        // The compiler rejects a function that uses a top-level variable, but going to it still helps.
        return scope.find('functions', name) || (outer && outer.names.get(name)) || null;
    }

    function pushScope() {
        scopes.push({ names: new Map(), symbols: [] });
    }

    function popScope(end) {
        for (const symbol of scopes.pop().symbols) symbol.scopeEnd = end;
    }

    // Where names stop being visible. If the closing `}` is missing, or a function is a single
    // expression, that includes the space where more could be typed.
    function scopeLimit(isExpression = false) {
        if (!isExpression && pos > 0 && tokens[pos - 1].text === '}') return lastEnd();
        const newline = text.indexOf('\n', lastEnd());
        return isExpression && newline >= 0 ? Math.min(newline, peek().start) : peek().start;
    }

    // --- Declarations ---

    // Runs first, so that functions and types can be used before they are declared.
    function collect() {
        let depth = 0;
        for (pos = 0; !atEnd();) {
            const start = peek().start;
            if (is('{')) depth++;
            else if (is('}')) depth = Math.max(0, depth - 1);

            const before = (n) => (pos >= n ? tokens[pos - n] : tokens[tokens.length - 1]);
            if (is('fn') && peek(1).type === 'ident') {
                const isExtern = before(1).text === 'extern';
                const detailStart = isExtern ? before(1).start : start;
                const isPub = before(isExtern ? 2 : 1).text === 'pub';
                const declStart = isPub ? before(isExtern ? 2 : 1).start : detailStart;
                next();
                let name = next();
                let receiver = null;
                if (is('.') && peek(1).type === 'ident') {
                    receiver = name;
                    next();
                    name = next();
                }
                const symbol = addSymbol(receiver ? 'method' : 'function', name, declStart, null, {
                    topLevel: true, isPub, detailStart, params: [], isExtern, receiver: receiver && receiver.text, receiverToken: receiver,
                });
                symbol.doc = docAbove(symbol.declStart);
                if (!tableOf(symbol).has(keyOf(symbol))) tableOf(symbol).set(keyOf(symbol), symbol);
                symbol.token = name;
            } else if (depth === 0 && is('const') && peek(1).type === 'ident') {
                next();
                const name = next();
                const isPub = before(2).text === 'pub';
                const symbol = addSymbol('constant', name, isPub ? before(2).start : start, null, { topLevel: true, isPub, doc: docAbove(start) });
                if (!functions.has(symbol.name)) functions.set(symbol.name, symbol);
                symbol.token = name;
            } else if (depth === 0 && isTypeDeclaration()) {
                const kind = next().text;
                const name = next();
                const isPub = before(2).text === 'pub';
                const type = { k: 'named', name: name.text, qualifier: null, scope, args: [] };
                const symbol = addSymbol(kind, name, isPub ? before(2).start : start, type, {
                    topLevel: true, isPub, scope, detail: `${kind} ${name.text}`, doc: docAbove(start), members: [],
                });
                symbol.token = name;
                if (!types.has(symbol.name)) types.set(symbol.name, symbol);
            } else if (depth === 0 && is('use')) {
                parseUse();
            } else {
                next();
            }
        }
        for (const name of uses.flatMap((use) => use.names)) {
            addRef(name, scope.find('functions', name.text) || scope.find('types', name.text));
        }
        for (const symbol of symbols.filter((s) => s.receiverToken)) {
            symbol.container = types.get(symbol.receiver) || null;
            addRef(symbol.receiverToken, symbol.container);
        }
        const byToken = new Map(symbols.map((s) => [s.token, s]));

        // Now that every type name is known, read signatures and members.
        for (pos = 0; !atEnd();) {
            const symbol = byToken.get(next());
            if (!symbol) continue;
            if (symbol.kind === 'constant') {
                symbol.valueAt = pos;
                continue;
            }
            typeParams = symbol.typeParams = readTypeParams(symbol);
            if (symbol.kind === 'function' || symbol.kind === 'method') readSignature(symbol);
            else readMembers(symbol);
            typeParams = [];
        }
        for (const symbol of byToken.values()) {
            if (symbol.kind === 'constant') typeOfConstant(symbol);
        }
        return byToken;
    }

    // Constants can use ones that are declared later, so this may be called while it is working on another one.
    function typeOfConstant(symbol) {
        if (symbol.valueAt === undefined) return symbol.type;
        const saved = [pos, parens, scopes];
        const lists = [refs, calls, lets, members];
        const lengths = lists.map((list) => list.length);
        pos = symbol.valueAt;
        parens = 0;
        scopes = [];
        symbol.valueAt = undefined;
        const annotated = accept(':') ? parseType() : null;
        const value = accept('=') ? parseExpecting(annotated) : null;
        symbol.type = annotated || value;
        symbol.detail = `const ${symbol.name}: ${typeToString(symbol.type)}`;
        // The value is read again later, in its own place.
        lists.forEach((list, i) => { list.length = lengths[i]; });
        [pos, parens, scopes] = saved;
        return symbol.type;
    }

    function parseConst(byToken) {
        accept('pub');
        next();
        const symbol = byToken.get(next());
        if (accept(':')) parseType();
        if (accept('=')) parseExpression();
        if (symbol) symbol.declEnd = lastEnd();
    }

    const isTypeDeclaration = (n = 0) =>
        (is('struct', n) || is('enum', n)) && peek(n + 1).type === 'ident' && (is('{', n + 2) || is('<', n + 2));

    // The `<A, B>` in a declaration
    function readTypeParams(container) {
        const params = [];
        if (!accept('<')) return params;
        while (peek().type === 'ident') {
            const name = next();
            const symbol = addSymbol('typeParameter', name, name.start, null, { container, detail: `type ${name.text}` });
            symbol.type = paramType(symbol);
            params.push(symbol);
            if (!accept(',')) break;
        }
        accept('>');
        return params;
    }

    function readSignature(symbol) {
        const params = [];
        const start = symbol.detailStart;
        if (accept('(')) {
            while (peek().type === 'ident') {
                const name = next();
                const type = accept(':') ? parseType() : null;
                params.push({ name, type, text: text.slice(name.start, lastEnd()) });
                if (!accept(',')) break;
            }
            accept(')');
        }
        const ret = accept('->') ? parseType() : VOID;
        symbol.params = params;
        symbol.type = { k: 'func', params: params.map((p) => visible(p.type)), ret: visible(ret) };
        symbol.signatureEnd = lastEnd();
        symbol.typeParams.forEach((t) => { t.scopeEnd = symbol.signatureEnd; });
        symbol.detail = text.slice(start, lastEnd()).replace(/\s+/g, ' ');
    }

    function readMembers(symbol) {
        symbol.type.args = symbol.typeParams.map(paramType);
        symbol.detail = `${symbol.kind} ${typeToString(symbol.type)}`;
        accept('{');
        while (!atEnd() && !is('}') && !is('fn') && !is('extern') && !is('pub')) {
            const name = next();
            if (name.type !== 'ident') continue;
            if (symbol.kind === 'struct') {
                const type = accept(':') ? parseType() : null;
                symbol.members.push(addSymbol('field', name, name.start, type, {
                    container: symbol, declEnd: lastEnd(), detail: `${symbol.name}.${name.text}: ${typeToString(type)}`,
                    doc: docAbove(name.start),
                }));
            } else {
                const params = [];
                if (accept('(')) {
                    while (peek().type === 'ident') {
                        const field = next();
                        const type = accept(':') ? parseType() : null;
                        params.push({ name: field, type, text: text.slice(field.start, lastEnd()) });
                        accept(',');
                    }
                    accept(')');
                }
                const payload = params.length ? `(${params.map((p) => p.text).join(', ')})` : '';
                const variant = addSymbol('variant', name, name.start, symbol.type, {
                    container: symbol, declEnd: lastEnd(), detail: `${symbol.name}.${name.text}${payload}`, params,
                    doc: docAbove(name.start),
                });
                symbol.members.push(variant);
            }
        }
        symbol.declEnd = is('}') ? next().end : lastEnd();
        symbol.typeParams.forEach((t) => { t.scopeEnd = symbol.declEnd; });
    }

    function parseType() {
        const token = peek();
        if (accept('*')) return pointerTo(parseType());
        if (is('?') && is('*', 1)) {
            pos += 2;
            return pointerTo(parseType(), true);
        }
        if (is('func') || is('c_func')) {
            // A `c_func` takes the name of a function, whose type doesn't mention C's types.
            const isC = next().text === 'c_func';
            const params = [];
            if (accept('(')) {
                while (!atEnd() && !is(')')) {
                    const before = pos;
                    params.push(parseType());
                    if (!accept(',') || pos === before) break;
                }
                accept(')');
            }
            const type = { k: 'func', params, ret: accept('->') ? parseType() : VOID };
            return isC ? { k: 'func', params: params.map(visible), ret: visible(type.ret) } : type;
        }
        // <std.string> has the name of a type.
        if (token.type === 'keyword' && TYPES.has(token.text) && !(token.text === 'string' && is('.', 1))) {
            next();
            return token.text === 'auto' ? null : simple(token.text);
        }
        if (token.type !== 'ident' && token.text !== 'string') return null;

        next();
        let name = token;
        let qualifier = null;
        if (is('.') && !peek().nl) {
            qualifier = token.text;
            addRef(token, moduleNamed(qualifier));
            const dot = next();
            const named = peek().type === 'ident' && !peek().nl;
            const other = scope.module(qualifier);
            members.push({ dot: dot.start, end: named ? peek().end : dot.end, options: other ? [...other.types.values()] : [] });
            if (!named) return null;
            name = next();
        } else if (token.text === 'list' && accept('<')) {
            const of = parseType();
            closeTypeArgs();
            return { k: 'list', of };
        }
        const param = qualifier === null && typeParams.find((s) => s.name === token.text);
        if (param) {
            addRef(token, param);
            return param.type;
        }
        addRef(name, scope.find('types', name.text, qualifier));
        const args = [];
        if (accept('<')) {
            while (!atEnd() && !is('>') && !is('>=')) {
                const before = pos;
                args.push(parseType());
                if (!accept(',') || pos === before) break;
            }
            closeTypeArgs();
        }
        return { k: 'named', name: name.text, qualifier, scope, args };
    }

    function closeTypeArgs() {
        if (is('>=')) {
            // In `let x: list<int>= y`, leave the `=` for the caller.
            const rest = peek();
            tokens[pos] = { ...rest, text: '=', start: rest.start + 1 };
        } else {
            accept('>');
        }
    }

    // The symbol of the `use` that a name like `math` comes from
    const moduleNamed = (name) => (uses.find((u) => u.module && u.module.name === name) || {}).module || null;

    function parseFn(byToken) {
        accept('pub');
        accept('extern');
        next();
        if (is('.', 1) && byToken.has(peek(2))) pos += 2;
        const symbol = byToken.get(peek());
        if (!symbol) return;
        typeParams = symbol.typeParams;

        const saved = scopes;
        const savedOuter = outer;
        const savedParens = parens;
        const savedRet = ret;
        ret = { type: symbol.type.ret };
        outer = outer || scopes[0];
        scopes = [];
        parens = 0;
        pushScope();

        // The signature was read by collect(), which also recorded the types in it.
        next();
        while (!atEnd() && peek().start < symbol.signatureEnd) next();
        for (const param of symbol.params) {
            const type = visible(param.type);
            declare('parameter', param.name, param.name.start, type, {
                container: symbol, detail: `${param.name.text}: ${typeToString(type)}`,
            });
        }

        const isExpression = !symbol.isExtern && !!accept('=');
        if (isExpression) parseExpecting(ret.type);
        else if (!symbol.isExtern && accept('{')) parseBlock();
        symbol.declEnd = lastEnd();
        symbol.bodyEnd = scopeLimit(isExpression);
        popScope(symbol.bodyEnd);
        symbol.typeParams.forEach((t) => { t.scopeEnd = symbol.bodyEnd; });
        typeParams = [];
        scopes = saved;
        outer = savedOuter;
        parens = savedParens;
        ret = savedRet;
    }

    // --- Statements ---

    // Reads up to and including the `}`. Stops at a function: those are only allowed at the top
    // level, so a `}` is missing.
    function parseBlock() {
        const savedParens = parens;
        parens = 0;
        while (!atEnd() && !is('}') && !atFn()) parseStatement();
        accept('}');
        parens = savedParens;
    }

    const afterPub = () => (is('pub') ? 1 : 0);
    const atFn = () => (is('fn', afterPub()) && !is('(', afterPub() + 1)) || (is('extern', afterPub()) && is('fn', afterPub() + 1));

    function parseScope() {
        if (!accept('{')) return;
        pushScope();
        parseBlock();
        popScope(scopeLimit());
    }

    function parseCondition() {
        if (!is('(')) return;
        parseTerm();
    }

    function parseStatement() {
        const start = pos;
        if (is('let')) {
            parseLet();
        } else if (is('if') || is('elif') || is('while')) {
            next();
            parseCondition();
            parseScope();
        } else if (is('for')) {
            parseFor();
        } else if (accept('else')) {
            parseScope();
        } else if (is('{')) {
            parseScope();
        } else if (accept('->')) {
            if (!peek().nl && !is('}')) {
                const type = parseExpecting(ret && ret.type);
                if (ret && !isKnown(ret.type)) ret.type = type;
            }
        } else if (is('match')) {
            parseMatch();
        } else if (is('use')) {
            // collect() read it.
            const use = uses.find((u) => u.tokenAt === pos);
            pos = use ? use.endAt : pos + 1;
        } else {
            const lhs = refs.length;
            const type = parseExpression();
            if (ASSIGNMENTS.has(operator()) && !peek().nl) {
                // `x = 1` writes x. In `a.b = 1`, only the last name is written.
                const target = refs.slice(lhs).reverse().find((r) => r.end === tokens[pos - 1].end);
                if (target) target.write = true;
                nextOperator();
                parseExpecting(type);
            }
        }
        if (pos === start) next();
    }

    // for (x in xs), for (i, x in xs) or for (i in 0..n)
    function parseFor() {
        next();
        const names = [];
        let type = null;
        if (accept('(')) {
            parens++;
            while (peek().type === 'ident') {
                names.push(next());
                if (!accept(',')) break;
            }
            if (is('in')) {
                next().type = 'keyword'; // only here
                type = itemOf(parseExpression());
                if (accept('..')) {
                    parseExpression();
                    type = INT;
                }
            }
            parens--;
            accept(')');
        }
        // The body shares a scope with the names.
        pushScope();
        names.forEach((name, i) => {
            const own = names.length > 1 && i === 0 ? INT : type;
            if (name.text !== '_') declare('variable', name, name.start, own, { detail: `${name.text}: ${typeToString(own)}` });
        });
        if (accept('{')) parseBlock();
        popScope(scopeLimit());
    }

    // What a loop over a value of this type goes through
    const itemOf = (type) => (!type ? null : type.k === 'list' ? type.of : type.k === 'string' ? BYTE : null);

    function parseLet() {
        const start = next().start;
        if (peek().type !== 'ident' || peek().nl) return;
        const name = next();
        let type = null;
        let inferred = true;
        if (accept(':')) {
            inferred = is('auto');
            type = parseType();
        }
        const literal = is('=') && (['int', 'float', 'string', 'char'].includes(peek(1).type) || is('true', 1) || is('false', 1));
        let value = null;
        if (accept('=')) value = parseExpecting(type);
        if (inferred) type = value;

        const symbol = declare('variable', name, start, type, {
            topLevel: outer === null && scopes.length === 1, scopeStart: lastEnd(), declEnd: lastEnd(),
            detail: `let ${name.text}: ${typeToString(type)}`, doc: docAbove(start),
        });
        // For the compiler, a variable or field that was checked is a `*T`. This doesn't follow those checks, so it can't tell.
        const isUnsure = type && type.nullable && tokens[pos - 1].type === 'ident';
        if (inferred && isKnown(type) && !isUnsure) lets.push({ symbol, literal, annotated: text.slice(name.end, lastEnd()).trimStart().startsWith(':') });
    }

    // use <std.math>, use "file.he" as name, or use <std.math> { max, min }
    function parseUse() {
        const tokenAt = pos;
        next();
        if (peek().nl) return;
        const use = { path: '', start: peek().start, end: 0, isLibrary: false, module: null, names: [], open: 0, close: 0, tokenAt };
        if (peek().type === 'string') {
            const token = next();
            Object.assign(use, { path: token.text.replace(/^"|"$/g, ''), start: token.start + 1, end: token.end - 1 });
        } else {
            use.isLibrary = !!accept('<');
            use.start = peek().start;
            while (!atEnd() && !peek().nl && !is('>') && !is('{')) next();
            use.end = Math.max(use.start, lastEnd());
            use.path = text.slice(use.start, use.end).trim();
            accept('>');
        }
        const pathEnd = lastEnd();

        if (is('{') && !peek().nl) {
            use.open = next().end;
            while (!atEnd() && !is('}') && (peek().type === 'ident' || is(','))) {
                if (!is(',')) use.names.push(peek());
                next();
            }
            use.close = peek().start;
            accept('}');
        } else if (is('as') && !peek().nl && peek(1).type === 'ident') {
            next().type = 'keyword'; // only here
            addModule(use, next(), true);
        } else {
            // The last part of the path, without `.he`
            const [name] = /[^/.]*$/.exec(use.isLibrary ? use.path : use.path.replace(/\.he$/, ''));
            const start = use.start + text.slice(use.start, use.end).lastIndexOf(name);
            if (name) addModule(use, { text: name, start, end: start + name.length }, false);
        }
        use.endAt = pos;
        if (pathEnd > use.start && use.path) uses.push(use);
    }

    function addModule(use, name, hasAlias) {
        use.module = addSymbol('module', name, name.start, null, {
            use, hasAlias, scopeStart: 0, detail: text.slice(tokens[use.tokenAt].start, lastEnd()),
        });
    }

    // match (value) { Variant(a, b) { ... } else { ... } }
    function parseMatch() {
        const start = next().start;
        let type = is('(') ? parseTerm().type : null;
        type = pointee(type);
        const enumeration = declarationOf(type, 'enum');
        const match = { start, end: 0, bodyStart: peek().end, bodyEnd: 0, type: enumeration, covered: [], patterns: [] };
        if (!accept('{')) return;
        matches.push(match);

        const savedParens = parens;
        parens = 0;
        while (!atEnd() && !is('}') && !atFn()) {
            const from = lastEnd();
            const name = next();
            match.patterns.push({ start: from, end: name.end });
            if (name.text === 'else') {
                parseScope();
                continue;
            }
            if (name.type !== 'ident') {
                // A value to compare with
                pos--;
                const before = pos;
                parseUnary();
                if (pos === before) next();
                parseScope();
                continue;
            }
            const variant = memberOf(enumeration, name.text);
            addRef(name, variant || (enumeration ? null : find(name.text)));
            if (variant) match.covered.push(variant.name);

            // The body shares a scope with the bindings.
            pushScope();
            if (accept('(')) {
                for (let i = 0; peek().type === 'ident'; i++) {
                    const binding = next();
                    const field = variant && variant.params[i];
                    const bound = field ? substitute(field.type, bindingsOf(type)) : null;
                    if (binding.text !== '_') {
                        declare('variable', binding, binding.start, bound, { detail: `${binding.text}: ${typeToString(bound)}` });
                    }
                    if (!accept(',')) break;
                }
                accept(')');
            }
            if (accept('{')) parseBlock();
            popScope(scopeLimit());
        }
        match.bodyEnd = peek().start;
        match.patterns.push({ start: lastEnd(), end: match.bodyEnd });
        accept('}');
        match.end = lastEnd();
        parens = savedParens;
    }

    const declarationOf = (type, kind) => {
        const symbol = declaration(type);
        return symbol && symbol.kind === kind ? symbol : null;
    };

    const pointee = (type) => (type && type.k === 'pointer' ? type.of : type);

    // What the type parameters of a struct or enum stand for in a type
    function bindingsOf(type) {
        const symbol = declaration(type);
        return new Map(((symbol && symbol.typeParams) || []).map((param, i) => [param, type.args[i] || null]));
    }

    const memberOf = (owner, name) => (owner && owner.members.find((m) => m.name === name)) || null;

    // --- Expressions ---
    // These return the expression's type, or null if it isn't known.

    // A newline ends an expression, unless it is inside parentheses.
    const exprEnded = () => peek().nl && parens === 0;

    // The operator that comes next. Two `>` without a space between them are one, unless they end a type.
    const adjacent = (text) => is('>') && is(text, 1) && peek(1).start === peek().end;
    const operator = () => (adjacent('>') ? '>>' : adjacent('>=') ? '>>=' : peek().type === 'symbol' ? peek().text : '');
    const nextOperator = () => { pos += operator().startsWith('>>') ? 2 : 1; };

    // What is left out of the signature of a function in here comes from `type`.
    function parseExpecting(type) {
        expected = type;
        const found = parseExpression();
        expected = null;
        return found;
    }

    function parseExpression(minPrec = 0) {
        let lhs = parseUnary();
        while (!exprEnded() && peek().type === 'symbol') {
            const op = operator();
            const prec = PRECEDENCE[op];
            if (!prec || prec < minPrec) break;
            nextOperator();
            const rhs = parseExpression(prec + 1);
            const known = lhs || rhs;
            if (prec <= PRECEDENCE['<']) lhs = BOOL;
            else if (prec < PRECEDENCE['+']) lhs = INT;
            else if (known && known.k === 'float') lhs = FLOAT;
            else if (op === '+') lhs = known && (known.k === 'string' ? STRING : INT);
            else lhs = INT;
        }
        return lhs;
    }

    function parseUnary() {
        const hint = expected;
        expected = null;
        if (is('fn') && is('(', 1)) return parseClosure(hint);
        if (accept('new')) {
            const type = parseUnary();
            return type && pointerTo(type);
        }
        if (accept('!')) {
            parseUnary();
            return BOOL;
        }
        if (accept('-')) {
            const type = parseUnary();
            return type && type.k === 'float' ? FLOAT : INT;
        }
        if (accept('~')) {
            parseUnary();
            return INT;
        }
        if (accept('*')) {
            const type = parseUnary();
            return type && type.k === 'pointer' ? type.of : null;
        }

        let { type, callee } = parseTerm();
        while (!exprEnded()) {
            if (is('(')) {
                const args = parseArgs(callee, type);
                if (type && type.k === 'func') type = substitute(type.ret, infer(type.params, args, unbound(type.generic)));
                else type = null;
                callee = null;
            } else if (is('[')) {
                type = parseIndex(type);
                callee = null;
            } else if (is('.')) {
                const base = type;
                callee = parseMember(base, callee);
                type = callee ? typeOfMember(callee, pointee(base)) : null;
            } else if (accept('?')) {
                // A Result<T, E> becomes a T.
                const [ok] = type && type.name === 'Result' && declaration(type) ? declaration(type).members : [];
                type = ok && ok.params && ok.params.length ? substitute(ok.params[0].type, bindingsOf(type)) : null;
                callee = null;
            } else {
                break;
            }
        }
        return type;
    }

    // fn (x) = x + 1, or fn (x: int) -> int { ... }
    function parseClosure(hint) {
        next();
        next();
        const known = hint && hint.k === 'func' ? hint : { params: [], ret: null };
        const params = [];
        pushScope();
        while (peek().type === 'ident') {
            const name = next();
            const written = accept(':') ? parseType() : null;
            const type = written || known.params[params.length] || null;
            params.push(type);
            if (name.text !== '_') {
                const symbol = declare('parameter', name, name.start, type, { detail: `${name.text}: ${typeToString(type)}`, declEnd: lastEnd() });
                if (!written && isKnown(type)) lets.push({ symbol, literal: false, annotated: false });
            }
            if (!accept(',')) break;
        }
        accept(')');

        const saved = [ret, parens];
        ret = { type: accept('->') ? parseType() : known.ret };
        const isExpression = !!accept('=');
        if (isExpression) {
            const type = parseExpecting(ret.type);
            if (!isKnown(ret.type)) ret.type = type;
        } else if (accept('{')) {
            parens = 0;
            parseBlock();
        }
        const type = { k: 'func', params, ret: ret.type || VOID };
        [ret, parens] = saved;
        popScope(scopeLimit(isExpression));
        return type;
    }

    // base[index] or base[from:to]
    function parseIndex(base) {
        next();
        parens++;
        if (!is(':')) parseExpression();
        const isSlice = !!accept(':');
        if (isSlice && !is(']')) parseExpression();
        parens--;
        accept(']');
        if (!base) return null;
        if (base.k === 'string') return isSlice ? STRING : BYTE;
        return base.k === 'list' && !isSlice ? base.of : null;
    }

    // Returns the member, or null if there is no such member.
    function parseMember(type, base) {
        const dot = next();
        const other = base && base.kind === 'module' ? scope.module(base.name) : null;
        const options = other ? other.declared() : base && base.kind === 'enum' ? base.members : membersOf(type);
        const named = peek().type === 'ident' && !exprEnded();
        members.push({ dot: dot.start, end: named ? peek().end : dot.end, options });
        if (!named) return null;
        const name = next();
        const sameName = options.filter((m) => m.name === name.text);
        // A type and a function in the same file can have the same name.
        const isEnum = is('.') && !exprEnded();
        const member = sameName.find((m) => (m.kind === 'enum') === isEnum) || sameName[0] || null;
        addRef(name, member);
        return member;
    }

    // The type of a member of a value of type `base`
    function typeOfMember(member, base) {
        if (member.kind === 'function') return member.type && { ...member.type, generic: member.typeParams };
        if (member.kind === 'enum' || member.kind === 'struct') return null;
        if (member.kind === 'variant') {
            const generic = member.container.typeParams || [];
            if (!member.params.length) return substitute(member.type, unbound(generic));
            return { k: 'func', params: member.params.map((p) => p.type), ret: member.type, generic };
        }
        if (member.kind === 'method') {
            // The value before the dot is the first argument.
            const bindings = unbound(member.typeParams);
            const [self, ...params] = member.type.params;
            unify(pointee(self), base, bindings);
            const generic = [...bindings.keys()].filter((symbol) => !bindings.get(symbol));
            generic.forEach((symbol) => bindings.delete(symbol));
            return { ...substitute({ k: 'func', params, ret: member.type.ret }, bindings), generic };
        }
        return substitute(member.type, bindingsOf(base));
    }

    function membersOf(type) {
        if (!type) return [];
        if (type.k === 'string') return STRING_MEMBERS;
        if (type.k === 'list') return listMembers(type);
        const target = pointee(type);
        if (!target || target.k !== 'named') return [];
        const symbol = declaration(target);
        if (!symbol) return [];
        const own = [...symbol.scope.methods.values()].filter((m) => m.receiver === symbol.name);
        return symbol.kind === 'struct' ? [...symbol.members, ...own] : own;
    }

    function parseArgs(callee, type) {
        const call = { open: next().start, close: 0, commas: [], callee, type };
        calls.push(call);
        const args = [];
        parens++;
        while (!atEnd() && !is(')')) {
            const start = pos;
            // Stop at a new statement: the `)` hasn't been typed yet.
            if (peek().type === 'keyword' && !startsExpression(peek().text)) break;
            // The arguments before this one may say what the type parameters are.
            const param = type && type.k === 'func' && type.params[args.length];
            args.push(parseExpecting(param && substitute(param, infer(type.params.slice(0, args.length), args, unbound(type.generic)))));
            if (is(',')) call.commas.push(next().start);
            else if (pos === start || !is(')')) break;
        }
        parens--;
        call.close = is(')') ? next().start : peek().start;
        return args;
    }

    const startsExpression = (word) => ['true', 'false', 'null', 'new', 'fn'].includes(word) || BUILTINS.has(word) || CASTS.has(word);

    function parseTerm() {
        const token = peek();
        const result = (type, callee = null) => ({ type, callee });
        switch (token.type) {
            case 'int': next(); return result(INT);
            case 'float': next(); return result(FLOAT);
            case 'string': {
                parens++;
                while (next().opens) {
                    parseExpression();
                    if (peek().type !== 'string') break;
                }
                parens--;
                return result(STRING);
            }
            case 'char': next(); return result(BYTE);
            case 'keyword':
                if (token.text === 'true' || token.text === 'false') {
                    next();
                    return result(BOOL);
                }
                if (token.text === 'null') next();
                if (BUILTINS.has(token.text) || (CASTS.has(token.text) && is('(', 1))) {
                    next();
                    const builtin = BUILTIN_SYMBOLS[token.text];
                    addRef(token, builtin);
                    return result(builtin.type, builtin);
                }
                if (token.text === 'string' && is('.', 1)) {
                    // <std.string> has the name of a type.
                    next();
                    addRef(token, moduleNamed(token.text));
                    return result(null, moduleNamed(token.text));
                }
                return result(null);
            case 'ident': {
                next();
                if (atStructBody()) return result(parseStructLiteral(null, token));
                if (is('.') && peek(1).type === 'ident' && !exprEnded() && atStructBody(2)) {
                    addRef(token, moduleNamed(token.text));
                    next();
                    return result(parseStructLiteral(token.text, next()));
                }
                let symbol = find(token.text) || (is('.') || is('{') ? scope.find('types', token.text) : null) || null;
                // Only a variable, constant or enum hides a file.
                if (is('.') && (!symbol || ['function', 'struct'].includes(symbol.kind))) symbol = moduleNamed(token.text) || symbol;
                if (symbol && symbol.kind === 'module') {
                    addRef(token, symbol);
                    return result(null, symbol);
                }
                addRef(token, symbol);
                if (symbol && symbol.kind === 'constant') return result(typeOfConstant(symbol), symbol);
                if (!symbol || symbol.kind === 'enum' || symbol.kind === 'struct') return result(null, symbol);
                if (symbol.kind !== 'function' || !symbol.type) return result(symbol.type, symbol);
                return result({ ...symbol.type, generic: symbol.typeParams }, symbol);
            }
            default: break;
        }
        if (accept('(')) {
            parens++;
            const type = is(')') ? null : parseExpression();
            parens--;
            accept(')');
            return result(type);
        }
        if (accept('[')) {
            parens++;
            let of = null;
            while (!atEnd() && !is(']')) {
                const start = pos;
                const item = parseExpression();
                if (!isKnown(of)) of = item || of;
                if (!accept(',') || pos === start) break;
            }
            parens--;
            accept(']');
            return result({ k: 'list', of });
        }
        return result(null);
    }

    // Whether a `{` after a name starts a struct literal, rather than a new scope.
    const atStructBody = (n = 0) => is('{', n) && !(peek(n).nl && parens === 0) &&
        (is('}', n + 1) || (peek(n + 1).type === 'ident' && is(':', n + 2)));

    // module.Name { ... }, or just Name { ... } if `qualifier` is null
    function parseStructLiteral(qualifier, name) {
        const struct = scope.find('types', name.text, qualifier);
        const bindings = unbound(struct && struct.typeParams);
        addRef(name, struct);
        next();
        // Newlines count again in here, even if the literal itself is inside parentheses.
        const savedParens = parens;
        parens = 0;
        while (peek().type === 'ident') {
            const field = next();
            const member = memberOf(struct, field.text);
            addRef(field, member);
            if (accept(':')) infer([member && member.type], [parseExpecting(member && substitute(member.type, bindings))], bindings);
            accept(',');
        }
        accept('}');
        parens = savedParens;
        return { k: 'named', name: name.text, qualifier, scope, args: [...bindings.values()] };
    }

    // --- Run ---

    const byToken = collect();
    pos = 0;
    pushScope();
    while (!atEnd()) {
        const skip = afterPub();
        if (atFn() && peek(skip + (is('extern', skip) ? 2 : 1)).type === 'ident') {
            parseFn(byToken);
        } else if (is('const', skip) && peek(skip + 1).type === 'ident') {
            parseConst(byToken);
        } else if (isTypeDeclaration(skip)) {
            accept('pub');
            next();
            const symbol = byToken.get(next());
            while (!atEnd() && peek().start < (symbol ? symbol.declEnd : 0)) next();
        } else {
            parseStatement();
        }
    }
    popScope(text.length);

    refs.sort((a, b) => a.start - b.start);
    return { text, tokens, comments, symbols, refs, calls, lets, members, matches, uses, scope };
}

const builtin = (name, params, ret, doc, detail) => ({
    name, kind: 'builtin', type: { k: 'func', params: params.map((p) => p.type), ret },
    detail: detail || `fn ${name}(${params.map((p) => p.text).join(', ')})${ret === VOID ? '' : ` -> ${typeToString(ret)}`}`,
    doc, params,
});
const param = (text, type = null) => ({ text, type });

const BUILTIN_SYMBOLS = {
    print: builtin('print', [param('x: int | float | byte | bool | string')], VOID, 'Prints a value.'),
    println: builtin('println', [param('x: int | float | byte | bool | string')], VOID, 'Prints a value, then a newline.'),
    exit: builtin('exit', [param('code: int', INT)], VOID, 'Ends the program with this exit code.'),
    int: builtin('int', [param('x: int | float | byte | bool')], INT, 'Converts a value to an int. A float is rounded towards zero.'),
    float: builtin('float', [param('x: int | byte')], FLOAT, 'Converts a number to a float.'),
    byte: builtin('byte', [param('x: int | byte')], BYTE, 'Converts a number to a byte.'),
    string: builtin('string', [param('x: int | float | byte | bool | list<byte>')], STRING,
        'Converts a value to a string. `string(pointer, length)` makes one from a `*byte` and an `int`.'),
};

const builtinField = (name, type, doc) => ({ name, kind: 'builtinField', type, detail: `${name}: ${typeToString(type)}`, doc });
const STRING_MEMBERS = [
    builtinField('len', INT, 'The length in bytes.'),
    builtinField('ptr', pointerTo(BYTE), 'The address of the first byte.'),
];
const LIST_LENGTH = builtinField('len', INT, 'The number of items.');
const listMembers = ({ of }) => [
    LIST_LENGTH,
    builtin('push', [param(`x: ${typeToString(of)}`, of)], VOID, 'Adds an item to the end.'),
    builtin('pop', [], of, 'Removes the last item and returns it.'),
];

// --- Queries ---

const refAt = (analysis, offset) => analysis.refs.find((r) => r.start <= offset && offset <= r.end) || null;

const refsTo = (analysis, symbol) => analysis.refs.filter((r) => r.symbol === symbol);

// Everything that can be named at an offset, with inner declarations hiding outer ones.
function visibleAt(analysis, offset) {
    const inFn = analysis.symbols.some((s) => (s.kind === 'function' || s.kind === 'method') && s.end < offset && offset <= s.bodyEnd);
    const found = new Map();
    for (const symbol of analysis.symbols) {
        if (['field', 'variant', 'method'].includes(symbol.kind)) continue;
        const isLocal = ['variable', 'parameter', 'typeParameter'].includes(symbol.kind);
        if (isLocal) {
            if (offset < symbol.scopeStart || offset > symbol.scopeEnd) continue;
            if (symbol.topLevel && inFn) continue; // functions can't use these
        }
        const previous = found.get(symbol.name);
        const wins = !previous || (isLocal && (previous.topLevel || symbol.start > previous.start));
        if (wins) found.set(symbol.name, symbol);
    }
    for (const symbol of analysis.scope.imported()) {
        if (!found.has(symbol.name)) found.set(symbol.name, symbol);
    }
    return [...found.values()];
}

// The innermost call whose parentheses contain the offset, and which argument it is in.
function callAt(analysis, offset) {
    let best = null;
    for (const call of analysis.calls) {
        if (call.open < offset && offset <= call.close && (!best || call.open > best.open)) best = call;
    }
    return best && { call: best, argument: best.commas.filter((c) => c < offset).length };
}

const inCommentOrString = (analysis, offset) =>
    analysis.comments.some((c) => c.start < offset && (offset < c.end || (!c.block && offset === c.end))) ||
    analysis.tokens.some((t) => (t.type === 'string' || t.type === 'char') && t.start < offset && offset < t.end);

// Why a name can't be used, or null if it can.
function invalidName(name) {
    if (!/^[A-Za-z_]\w*$/.test(name)) return `\`${name}\` is not a valid name`;
    if (RESERVED.has(name)) return `\`${name}\` is a reserved word`;
    return null;
}

module.exports = {
    CASTS,
    KEYWORDS, TYPES, BUILTINS, BUILTIN_SYMBOLS,
    tokenize, analyze, typeToString, refAt, refsTo, visibleAt, callAt, inCommentOrString, invalidName,
};
