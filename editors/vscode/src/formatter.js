// Fixes indentation and stray whitespace. It never joins, splits or reorders anything inside a
// line, so it can't change what a program means (newlines end statements in Helium).

'use strict';

const { tokenize } = require('./analyzer');

const CLOSE = { '{': '}', '(': ')', '[': ']' };

function format(text, unit = '    ') {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const source = text.replace(/\r\n/g, '\n');
    const { tokens, comments } = tokenize(source);

    const lines = source.split('\n');
    const starts = [0];
    for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);

    // Lines that begin, or end, inside a multi-line string or comment.
    const insideString = new Set();
    const insideComment = new Map();
    const endsInside = new Set();
    let line = 0;
    const lineOf = (offset) => {
        while (line > 0 && starts[line] > offset) line--;
        while (line + 1 < lines.length && starts[line + 1] <= offset) line++;
        return line;
    };
    for (const token of tokens.filter((t) => t.type === 'string')) {
        const last = lineOf(token.end - 1);
        for (let l = lineOf(token.start); l < last; l++) {
            endsInside.add(l);
            insideString.add(l + 1);
        }
    }
    for (const comment of comments.filter((c) => c.block)) {
        const last = lineOf(comment.end - 1);
        const first = lineOf(comment.start);
        for (let l = first; l < last; l++) insideComment.set(l + 1, first);
    }

    const out = [];
    const shifts = new Map(); // how far each line's indentation moved
    const open = []; // one { close, indent } per open bracket
    let depth = 0;
    let next = 0; // index into tokens
    let continues = false; // whether the previous line ended with an operator

    for (let l = 0; l < lines.length; l++) {
        const raw = lines[l];
        const lineTokens = [];
        while (tokens[next].type !== 'eof' && tokens[next].start < starts[l + 1]) lineTokens.push(tokens[next++]);

        // Closing brackets at the start of a line belong to the line that opened them.
        let leading = 0;
        while (leading < lineTokens.length && open.length > leading &&
            lineTokens[leading].text === open[open.length - 1 - leading].close) leading++;
        const base = leading ? open[open.length - leading].indent : depth;
        const extra = !leading && continues && lineTokens.length && lineTokens[0].text !== '{' ? 1 : 0;
        const indent = base + extra;

        let body;
        if (insideString.has(l)) {
            body = endsInside.has(l) ? raw : raw.trimEnd();
        } else if (insideComment.has(l)) {
            // Move with the comment's first line, to keep its layout.
            const shift = shifts.get(insideComment.get(l));
            const width = raw.length - raw.trimStart().length;
            body = (shift >= 0 ? unitOf(unit, shift) + raw : raw.slice(Math.min(width, -shift))).trimEnd();
        } else {
            const width = raw.length - raw.trimStart().length;
            const prefix = unit.repeat(indent);
            shifts.set(l, prefix.length - width);
            body = raw.trim() === '' ? '' : prefix + (endsInside.has(l) ? raw.trimStart() : raw.trim());
        }

        for (const token of lineTokens) {
            if (token.type !== 'symbol') continue;
            if (CLOSE[token.text]) {
                // Several brackets opened on one line indent only once.
                const sameLine = open.length && open[open.length - 1].line === l;
                const at = sameLine ? open[open.length - 1].indent : indent;
                open.push({ close: CLOSE[token.text], indent: at, line: l });
            } else if (open.length && token.text === open[open.length - 1].close) {
                open.pop();
            }
        }
        depth = open.length ? open[open.length - 1].indent + 1 : 0;

        if (lineTokens.length) {
            const last = lineTokens[lineTokens.length - 1];
            // A bare `->` returns nothing, so it doesn't continue.
            continues = !open.some((o) => o.close !== '}') && last.type === 'symbol' &&
                /^(?:[-+*/%=<>&|^]|[-+*/%=!<>&|^]=|&&|\|\||<<=?)$/.test(last.text);
        }

        const isBlank = body === '';
        const protectedLine = insideString.has(l) || endsInside.has(l) || insideComment.has(l);
        // At most one blank line in a row, and none at the start of the file.
        if (isBlank && !protectedLine && (out.length === 0 || out[out.length - 1] === '')) continue;
        out.push(body);
    }

    while (out.length && out[out.length - 1] === '') out.pop();
    return out.length ? out.join(eol) + eol : '';
}

const unitOf = (unit, width) => (unit === '\t' ? '\t' : ' ').repeat(width);

module.exports = { format };
