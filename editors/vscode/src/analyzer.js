// Understands Helium source well enough to drive the editor. It has no dependency on VS Code.
//
// Unlike the compiler it never fails: it skips whatever it can't read and carries on, because the file is
// usually half-typed. It doesn't report errors either; those come from the compiler.
//
// It follows compiler/tokens/, parser/ and checker/; keep it in step with them.

'use strict';

const KEYWORDS = new Set(['let', 'if', 'else', 'elif', 'while', 'for', 'break', 'continue', 'fn', 'extern',
    'struct', 'enum', 'match', 'use', 'const', 'new', 'null', 'true', 'false']);
const TYPES = new Set(['int', 'byte', 'string', 'bool', 'void', 'func', 'c_int', 'auto']);
const CASTS = new Set(['int', 'byte', 'string']); // types that can be called to convert a value
const BUILTINS = new Set(['exit', 'print', 'println']);
const RESERVED = new Set([...KEYWORDS, ...TYPES, ...BUILTINS]);

const SYMBOLS = ['->', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '..'];
const PRECEDENCE = {
    '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
};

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
            let end = i + 1;
            while (end < text.length && /\w/.test(text[end])) end++;
            add('int', end);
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
// A type is { k, ... }, or null if it isn't known.

const simple = (k) => ({ k });
const INT = simple('int');
const BOOL = simple('bool');
const STRING = simple('string');
const VOID = simple('void');
const BYTE = simple('byte');
const pointerTo = (of) => ({ k: 'pointer', of });

function typeToString(type) {
    if (!type) return '?';
    switch (type.k) {
        case 'func': return `func(${type.params.map(typeToString).join(', ')}) -> ${typeToString(type.ret)}`;
        case 'pointer': return `*${typeToString(type.of)}`;
        case 'list': return `list<${typeToString(type.of)}>`;
        case 'named': return type.name;
        default: return type.k;
    }
}

const isKnown = (type) =>
    !!type && (type.k === 'func' ? type.params.every(isKnown) && isKnown(type.ret)
        : 'of' in type ? isKnown(type.of) : true);

// Inside the language, C's `c_int` is an `int`.
const visible = (type) => (type && type.k === 'c_int' ? INT : type);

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
 *   uses     { path, start, end, isLibrary }
 *
 * `imports` are the functions, constants, structs and enums from every other file in the program.
 */
function analyze(text, imports = []) {
    const { tokens, comments } = tokenize(text);
    const symbols = [];
    const refs = [];
    const calls = [];
    const lets = [];
    const members = [];
    const matches = [];
    const uses = [];

    // These can be used before they are declared. Types and functions may share a name.
    const functions = new Map(); // and constants
    const types = new Map();
    const tableOf = (symbol) => (symbol.kind === 'function' || symbol.kind === 'constant' ? functions : types);
    let scopes = [];
    let outer = null; // the top-level scope, while inside a function
    let pos = 0;
    let parens = 0;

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
        return functions.get(name) || (outer && outer.names.get(name)) || null;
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

            if (is('fn') && peek(1).type === 'ident') {
                const isExtern = pos > 0 && tokens[pos - 1].text === 'extern';
                next();
                const name = next();
                const symbol = addSymbol('function', name, isExtern ? tokens[pos - 3].start : start, null, {
                    topLevel: true, params: [], isExtern,
                });
                symbol.doc = docAbove(symbol.declStart);
                if (!functions.has(symbol.name)) functions.set(symbol.name, symbol);
                symbol.token = name;
            } else if (depth === 0 && is('const') && peek(1).type === 'ident') {
                next();
                const name = next();
                const symbol = addSymbol('constant', name, start, null, { topLevel: true, doc: docAbove(start) });
                if (!functions.has(symbol.name)) functions.set(symbol.name, symbol);
                symbol.token = name;
            } else if (depth === 0 && isTypeDeclaration()) {
                const kind = next().text;
                const name = next();
                const symbol = addSymbol(kind, name, start, { k: 'named', name: name.text }, {
                    topLevel: true, detail: `${kind} ${name.text}`, doc: docAbove(start), members: [],
                });
                symbol.token = name;
                if (!types.has(symbol.name)) types.set(symbol.name, symbol);
            } else {
                next();
            }
        }
        for (const symbol of imports) {
            if (!tableOf(symbol).has(symbol.name)) tableOf(symbol).set(symbol.name, symbol);
        }
        const byToken = new Map(symbols.map((s) => [s.token, s]));

        // Now that every type name is known, read signatures and members.
        for (pos = 0; !atEnd();) {
            const symbol = byToken.get(next());
            if (!symbol) continue;
            if (symbol.kind === 'function') readSignature(symbol);
            else if (symbol.kind === 'constant') symbol.valueAt = pos;
            else readMembers(symbol);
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
        const value = accept('=') ? parseExpression() : null;
        symbol.type = annotated || value;
        symbol.detail = `const ${symbol.name}: ${typeToString(symbol.type)}`;
        // The value is read again later, in its own place.
        lists.forEach((list, i) => { list.length = lengths[i]; });
        [pos, parens, scopes] = saved;
        return symbol.type;
    }

    function parseConst(byToken) {
        next();
        const symbol = byToken.get(next());
        if (accept(':')) parseType();
        if (accept('=')) parseExpression();
        if (symbol) symbol.declEnd = lastEnd();
    }

    const isTypeDeclaration = () =>
        (is('struct') || is('enum')) && peek(1).type === 'ident' && is('{', 2);

    function readSignature(symbol) {
        const params = [];
        const start = symbol.declStart;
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
        symbol.detail = text.slice(start, lastEnd()).replace(/\s+/g, ' ');
    }

    function readMembers(symbol) {
        accept('{');
        while (!atEnd() && !is('}') && !is('fn') && !is('extern')) {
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
    }

    function parseType() {
        const token = peek();
        if (accept('*')) return pointerTo(parseType());
        if (is('func')) {
            next();
            const params = [];
            if (accept('(')) {
                while (!atEnd() && !is(')')) {
                    const before = pos;
                    params.push(parseType());
                    if (!accept(',') || pos === before) break;
                }
                accept(')');
            }
            return { k: 'func', params, ret: accept('->') ? parseType() : VOID };
        }
        if (token.type === 'keyword' && TYPES.has(token.text)) {
            next();
            return token.text === 'auto' ? null : simple(token.text);
        }
        if (token.type !== 'ident') return null;

        next();
        if (token.text === 'list' && accept('<')) {
            const of = parseType();
            if (is('>=')) {
                // In `let x: list<int>= y`, leave the `=` for the caller.
                const rest = peek();
                tokens[pos] = { ...rest, text: '=', start: rest.start + 1 };
            } else {
                accept('>');
            }
            return { k: 'list', of };
        }
        addRef(token, types.get(token.text));
        return { k: 'named', name: token.text };
    }

    function parseFn(byToken) {
        accept('extern');
        next();
        const symbol = byToken.get(peek());
        if (!symbol) return;

        const saved = scopes;
        const savedOuter = outer;
        const savedParens = parens;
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
        if (isExpression) parseExpression();
        else if (!symbol.isExtern && accept('{')) parseBlock();
        symbol.declEnd = lastEnd();
        symbol.bodyEnd = scopeLimit(isExpression);
        popScope(symbol.bodyEnd);
        scopes = saved;
        outer = savedOuter;
        parens = savedParens;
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

    const atFn = () => is('fn') || (is('extern') && is('fn', 1));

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
            if (!peek().nl && !is('}')) parseExpression();
        } else if (is('match')) {
            parseMatch();
        } else if (is('use')) {
            parseUse();
        } else {
            const lhs = refs.length;
            parseExpression();
            if (/^[-+*/%]?=$/.test(peek().text) && !peek().nl) {
                // `x = 1` writes x. In `a.b = 1`, only the last name is written.
                const target = refs.slice(lhs).reverse().find((r) => r.end === tokens[pos - 1].end);
                if (target) target.write = true;
                next();
                parseExpression();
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
        const literal = is('=') && (['int', 'string', 'char'].includes(peek(1).type) || is('true', 1) || is('false', 1));
        let value = null;
        if (accept('=')) value = parseExpression();
        if (inferred) type = value;

        const symbol = declare('variable', name, start, type, {
            topLevel: outer === null && scopes.length === 1, scopeStart: lastEnd(), declEnd: lastEnd(),
            detail: `let ${name.text}: ${typeToString(type)}`, doc: docAbove(start),
        });
        if (inferred && isKnown(type)) lets.push({ symbol, literal, annotated: text.slice(name.end, lastEnd()).trimStart().startsWith(':') });
    }

    function parseUse() {
        next();
        if (peek().nl) return;
        const start = peek().start;
        if (peek().type === 'string') {
            const token = next();
            uses.push({ path: token.text.replace(/^"|"$/g, ''), start: token.start + 1, end: token.end - 1, isLibrary: false });
            return;
        }
        const isLibrary = !!accept('<');
        const from = peek().start;
        while (!atEnd() && !peek().nl && !is('>') && !is('{')) next();
        if (pos > 0 && lastEnd() > start) uses.push({ path: text.slice(from, lastEnd()).trim(), start: from, end: lastEnd(), isLibrary });
        accept('>');
    }

    // match (value) { Variant(a, b) { ... } else { ... } }
    function parseMatch() {
        const start = next().start;
        let type = is('(') ? parseTerm().type : null;
        if (type && type.k === 'pointer') type = type.of;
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
                    const bound = field ? field.type : null;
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
        const symbol = type && type.k === 'named' ? types.get(type.name) : null;
        return symbol && symbol.kind === kind ? symbol : null;
    };

    const memberOf = (owner, name) => (owner && owner.members.find((m) => m.name === name)) || null;

    // --- Expressions ---
    // These return the expression's type, or null if it isn't known.

    // A newline ends an expression, unless it is inside parentheses.
    const exprEnded = () => peek().nl && parens === 0;

    function parseExpression(minPrec = 0) {
        let lhs = parseUnary();
        while (!exprEnded() && peek().type === 'symbol') {
            const op = peek().text;
            const prec = PRECEDENCE[op];
            if (!prec || prec < minPrec) break;
            next();
            const rhs = parseExpression(prec + 1);
            const known = lhs || rhs;
            if (prec <= PRECEDENCE['<']) lhs = BOOL;
            else if (op === '+') lhs = known && (known.k === 'string' ? STRING : INT);
            else lhs = INT;
        }
        return lhs;
    }

    function parseUnary() {
        if (accept('new')) {
            const type = parseUnary();
            return type && pointerTo(type);
        }
        if (accept('!')) {
            parseUnary();
            return BOOL;
        }
        if (accept('-')) {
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
                parseArgs(callee, type);
                // Calling a variant gives the enum, which is already its type.
                if (!callee || callee.kind !== 'variant') type = type && type.k === 'func' ? type.ret : null;
                callee = null;
            } else if (is('[')) {
                type = parseIndex(type);
                callee = null;
            } else if (is('.')) {
                callee = parseMember(type, callee);
                type = callee ? callee.type : null;
            } else {
                break;
            }
        }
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
        const options = base && base.kind === 'enum' ? base.members : membersOf(type);
        const named = peek().type === 'ident' && !exprEnded();
        members.push({ dot: dot.start, end: named ? peek().end : dot.end, options });
        if (!named) return null;
        const name = next();
        const member = options.find((m) => m.name === name.text) || null;
        addRef(name, member);
        return member;
    }

    function membersOf(type) {
        if (!type) return [];
        if (type.k === 'string') return STRING_MEMBERS;
        if (type.k === 'list') return listMembers(type);
        const struct = declarationOf(type.k === 'pointer' ? type.of : type, 'struct');
        return struct ? struct.members : [];
    }

    function parseArgs(callee, type) {
        const call = { open: next().start, close: 0, commas: [], callee, type };
        calls.push(call);
        parens++;
        while (!atEnd() && !is(')')) {
            const start = pos;
            // Stop at a new statement: the `)` hasn't been typed yet.
            if (peek().type === 'keyword' && !startsExpression(peek().text)) break;
            parseExpression();
            if (is(',')) call.commas.push(next().start);
            else if (pos === start || !is(')')) break;
        }
        parens--;
        call.close = is(')') ? next().start : peek().start;
    }

    const startsExpression = (word) => ['true', 'false', 'null', 'new'].includes(word) || BUILTINS.has(word) || CASTS.has(word);

    function parseTerm() {
        const token = peek();
        const result = (type, callee = null) => ({ type, callee });
        switch (token.type) {
            case 'int': next(); return result(INT);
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
                return result(null);
            case 'ident': {
                next();
                if (atStructBody()) return result(parseStructLiteral(token));
                const symbol = find(token.text) || (is('.') || is('{') ? types.get(token.text) : null) || null;
                addRef(token, symbol);
                if (symbol && symbol.kind === 'constant') return result(typeOfConstant(symbol), symbol);
                return symbol && symbol.kind !== 'enum' && symbol.kind !== 'struct' ? result(symbol.type, symbol) : result(null, symbol);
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
                of = of || item;
                if (!accept(',') || pos === start) break;
            }
            parens--;
            accept(']');
            return result({ k: 'list', of });
        }
        return result(null);
    }

    // Whether a `{` after a name starts a struct literal, rather than a new scope.
    const atStructBody = () => is('{') && !exprEnded() && (is('}', 1) || (peek(1).type === 'ident' && is(':', 2)));

    function parseStructLiteral(name) {
        const struct = types.get(name.text);
        addRef(name, struct);
        next();
        // Newlines count again in here, even if the literal itself is inside parentheses.
        const savedParens = parens;
        parens = 0;
        while (peek().type === 'ident') {
            const field = next();
            addRef(field, memberOf(struct, field.text));
            if (accept(':')) parseExpression();
            accept(',');
        }
        accept('}');
        parens = savedParens;
        return { k: 'named', name: name.text };
    }

    // --- Run ---

    const byToken = collect();
    pos = 0;
    pushScope();
    while (!atEnd()) {
        if (atFn() && peek(is('extern') ? 2 : 1).type === 'ident') {
            parseFn(byToken);
        } else if (is('const') && peek(1).type === 'ident') {
            parseConst(byToken);
        } else if (isTypeDeclaration()) {
            next();
            const symbol = byToken.get(next());
            while (!atEnd() && peek().start < (symbol ? symbol.declEnd : 0)) next();
        } else {
            parseStatement();
        }
    }
    popScope(text.length);

    refs.sort((a, b) => a.start - b.start);
    return { text, tokens, comments, symbols, refs, calls, lets, members, matches, uses };
}

const builtin = (name, params, ret, doc, detail) => ({
    name, kind: 'builtin', type: { k: 'func', params: params.map((p) => p.type), ret },
    detail: detail || `fn ${name}(${params.map((p) => p.text).join(', ')})${ret === VOID ? '' : ` -> ${typeToString(ret)}`}`,
    doc, params,
});
const param = (text, type = null) => ({ text, type });

const BUILTIN_SYMBOLS = {
    print: builtin('print', [param('x: int | byte | bool | string')], VOID, 'Prints a value.'),
    println: builtin('println', [param('x: int | byte | bool | string')], VOID, 'Prints a value, then a newline.'),
    exit: builtin('exit', [param('code: int', INT)], VOID, 'Ends the program with this exit code.'),
    int: builtin('int', [param('x: int | byte | bool')], INT, 'Converts a value to an int.'),
    byte: builtin('byte', [param('x: int | byte')], BYTE, 'Converts a number to a byte.'),
    string: builtin('string', [param('x: int | byte | bool | list<byte>')], STRING,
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
function visibleAt(analysis, offset, imports = []) {
    const inFn = analysis.symbols.some((s) => s.kind === 'function' && s.end < offset && offset <= s.bodyEnd);
    const found = new Map();
    for (const symbol of analysis.symbols) {
        if (symbol.kind === 'field' || symbol.kind === 'variant') continue;
        const isLocal = symbol.kind === 'variable' || symbol.kind === 'parameter';
        if (isLocal) {
            if (offset < symbol.scopeStart || offset > symbol.scopeEnd) continue;
            if (symbol.topLevel && inFn) continue; // functions can't use these
        }
        const previous = found.get(symbol.name);
        const wins = !previous || (isLocal && (previous.topLevel || symbol.start > previous.start));
        if (wins) found.set(symbol.name, symbol);
    }
    for (const symbol of imports) {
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
