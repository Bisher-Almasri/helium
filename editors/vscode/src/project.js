// Follows `use` between files. It has no dependency on VS Code.
//
// A program is a file and everything it uses, directly or not. Each file has its own names, as in the compiler.

'use strict';

const path = require('path');
const he = require('./analyzer');

const isMember = (symbol) => ['field', 'variant', 'method'].includes(symbol.kind);
const isLocal = (symbol) => ['variable', 'parameter', 'typeParameter', 'module'].includes(symbol.kind);

// Lives as long as no file changes. `read(file)` returns a file's text, or null. `home` is the
// directory that `use <...>` starts from, or null if it isn't known.
class Project {
    constructor(read, home) {
        this.read = read;
        this.home = home;
        this.alone = new Map(); // file -> its analysis without the names from other files, or null
        this.full = new Map(); // file -> its analysis with them
    }

    analyzeAlone(file) {
        if (!this.alone.has(file)) {
            const text = this.read(file);
            const analysis = text === null ? null : he.analyze(text);
            if (analysis) {
                analysis.symbols.forEach((s) => { s.file = file; });
                // Types in it can now find their declarations in other files.
                analysis.scope.link = (use) => this.link(file, use);
            }
            this.alone.set(file, analysis);
        }
        return this.alone.get(file);
    }

    // Where a `use` leads. The file might not exist.
    resolve(file, use) {
        if (!use.path) return null;
        if (!use.isLibrary) return path.isAbsolute(file) ? path.resolve(path.dirname(file), use.path) : null;
        return this.home && path.join(this.home, use.path.replace(/\s/g, '').replace(/\./g, '/') + '.he');
    }

    // The names in the file that a `use` leads to, or null
    link(file, use) {
        const target = this.resolve(file, use);
        const analysis = target && this.analyzeAlone(target);
        return analysis ? analysis.scope : null;
    }

    // The file and everything it uses, directly or not.
    files(file) {
        const found = new Set([file]);
        for (const from of found) {
            const analysis = this.analyzeAlone(from);
            for (const use of analysis ? analysis.uses : []) {
                const target = this.resolve(from, use);
                if (target && this.analyzeAlone(target)) found.add(target);
            }
        }
        return [...found];
    }

    analyze(file) {
        if (!this.full.has(file)) {
            const alone = this.analyzeAlone(file);
            const analysis = alone && alone.uses.length ? he.analyze(alone.text, (use) => this.link(file, use)) : alone;
            if (analysis) analysis.symbols.forEach((s) => { s.file = file; });
            this.full.set(file, analysis);
        }
        return this.full.get(file);
    }

    // Every use of a symbol: [{ file, start, end, write }]. `candidates` are the files to look in.
    references(symbol, candidates) {
        const files = isLocal(symbol) ? [symbol.file] : new Set([symbol.file, ...candidates]);
        return [...files].flatMap((file) => {
            const analysis = this.analyze(file);
            return (analysis ? analysis.refs : []).filter((r) => isSame(r.symbol, symbol)).map((r) => ({ ...r, file }));
        });
    }

    // The places to replace to rename a symbol. Throws if any name would then mean something else.
    rename(symbol, name, candidates) {
        const problem = he.invalidName(name);
        if (problem) throw new Error(problem);
        if (symbol.kind === 'module' && !symbol.hasAlias) throw new Error('To call a file something else, write `as` and a name after its `use`');
        if (this.isInLibrary(symbol.file)) throw new Error('The standard library can\'t be renamed from here');

        const places = this.references(symbol, candidates);
        const files = new Set([symbol.file, ...(isLocal(symbol) ? [] : candidates)]);
        const texts = new Map();
        for (const file of new Set(places.map((p) => p.file))) {
            const { text } = this.analyzeAlone(file);
            let result = '';
            let from = 0;
            for (const { start, end } of places.filter((p) => p.file === file)) {
                result += text.slice(from, start) + name;
                from = end;
            }
            texts.set(file, result + text.slice(from));
        }
        const renamed = new Project((file) => (texts.has(file) ? texts.get(file) : this.read(file)), this.home);

        // Renaming keeps the order of the names, so each one must still have the same declaration.
        for (const file of files) {
            const before = this.analyze(file);
            if (!before) continue;
            const clash = this.clashes(before, symbol, name);
            if (clash || this.meanings(file) !== renamed.meanings(file)) throw new Error(`\`${name}\` is already used here`);
        }
        return places;
    }

    isInLibrary(file) {
        return !!this.home && file.startsWith(path.join(this.home, 'std') + path.sep);
    }

    // Whether the same scope already has something with this name.
    clashes(analysis, symbol, name) {
        const isType = (s) => s.kind === 'struct' || s.kind === 'enum';
        const imported = analysis.scope.imported();
        const isHere = [...analysis.symbols, ...imported].some((s) => isSame(s, symbol));
        return isHere && [...analysis.symbols, ...imported].some((s) => {
            // What a file is called only clashes with other files.
            if ((s.kind === 'module') !== (symbol.kind === 'module')) return false;
            if (s.name !== name || isSame(s, symbol) || isMember(s) !== isMember(symbol) || isType(s) !== isType(symbol)) return false;
            if (isMember(s)) return !!s.container && !!symbol.container && isSame(s.container, symbol.container);
            return s.scopeEnd === symbol.scopeEnd || (!isLocal(s) && !isLocal(symbol));
        });
    }

    // Which declaration each name in a file refers to.
    meanings(file) {
        return this.analyze(file).refs.map(({ symbol }) => {
            if (!symbol.file) return symbol.name;
            return `${symbol.file}#${this.analyzeAlone(symbol.file).symbols.findIndex((s) => s.start === symbol.start)}`;
        }).join('\n');
    }
}

// The same declaration has a different object in each analysis.
const isSame = (a, b) => a === b || (!!a.file && a.file === b.file && a.start === b.start);

module.exports = { Project, isSame };
