'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const he = require('./analyzer');
const { format } = require('./formatter');
const { Project, isSame } = require('./project');
const toolchain = require('./compiler');

const SELECTOR = { language: 'helium' };
const IR_SCHEME = 'helium-ir';
const CHECK_DELAY = 300;

const config = (uri) => vscode.workspace.getConfiguration('helium', uri);

// --- Files ---

let project = null; // dropped whenever a file changes
const saved = new Map(); // the text of files that aren't open

// Untitled files have no path. Their URI can't be mistaken for one.
const fileOf = (document) => (document.uri.scheme === 'file' ? document.uri.fsPath : document.uri.toString());
const uriOf = (file) => (path.isAbsolute(file) ? vscode.Uri.file(file) : vscode.Uri.parse(file));

function readFile(file) {
    const open = vscode.workspace.textDocuments.find((d) => d.languageId === 'helium' && fileOf(d) === file);
    if (open) return open.getText();
    if (!saved.has(file)) {
        let text = null;
        try {
            if (path.isAbsolute(file) && fs.statSync(file).isFile()) text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        } catch {
            // It doesn't exist.
        }
        saved.set(file, text);
    }
    return saved.get(file);
}

const folderPaths = (uri) => {
    const own = uri && vscode.workspace.getWorkspaceFolder(uri);
    const folders = (vscode.workspace.workspaceFolders || []).filter((f) => f.uri.scheme === 'file');
    return folders.sort((a, b) => (b === own) - (a === own)).map((f) => f.uri.fsPath);
};
const findCompiler = (uri) => toolchain.findCompiler(config(uri).get('compilerPath').trim(), folderPaths(uri));

function currentProject() {
    if (!project) project = new Project(readFile, toolchain.findHome(findCompiler(), folderPaths()));
    return project;
}

const analysisOf = (document) => currentProject().analyze(fileOf(document));

async function workspaceFiles(token) {
    const uris = await vscode.workspace.findFiles('**/*.he', undefined, 1000, token);
    return uris.filter((uri) => uri.scheme === 'file').map((uri) => uri.fsPath);
}

// Positions in a file that might not be open.
function locate(file, start, end) {
    const text = readFile(file) || '';
    const position = (offset) => {
        const line = text.lastIndexOf('\n', offset - 1) + 1;
        return new vscode.Position(text.slice(0, line).split('\n').length - 1, offset - line);
    };
    return new vscode.Location(uriOf(file), new vscode.Range(position(start), position(end)));
}

const rangeOf = (document, start, end) => new vscode.Range(document.positionAt(start), document.positionAt(end));

// --- Reading code ---

const SYMBOL_KINDS = {
    function: vscode.SymbolKind.Function,
    method: vscode.SymbolKind.Method,
    variable: vscode.SymbolKind.Variable,
    constant: vscode.SymbolKind.Constant,
    struct: vscode.SymbolKind.Struct,
    enum: vscode.SymbolKind.Enum,
    field: vscode.SymbolKind.Field,
    variant: vscode.SymbolKind.EnumMember,
};

const isOutlined = (symbol) => symbol.topLevel || symbol.kind === 'field' || symbol.kind === 'variant';

function documentSymbols(document) {
    const { symbols } = analysisOf(document);
    const made = new Map();
    const roots = [];
    for (const symbol of symbols.filter(isOutlined)) {
        const detail = symbol.kind === 'function' || symbol.kind === 'method' ? he.typeToString(symbol.type).slice('func'.length)
            : symbol.type && ['variable', 'constant', 'field'].includes(symbol.kind) ? he.typeToString(symbol.type) : '';
        const item = new vscode.DocumentSymbol(symbol.name, detail, SYMBOL_KINDS[symbol.kind],
            rangeOf(document, symbol.declStart, Math.max(symbol.declEnd, symbol.end)),
            rangeOf(document, symbol.start, symbol.end));
        made.set(symbol, item);
        const parent = made.get(symbol.container);
        (parent ? parent.children : roots).push(item);
    }
    return roots;
}

async function workspaceSymbols(query, token) {
    const wanted = query.toLowerCase();
    const found = [];
    for (const file of await workspaceFiles(token)) {
        const analysis = currentProject().analyzeAlone(file);
        for (const symbol of analysis ? analysis.symbols : []) {
            if (!isOutlined(symbol) || !symbol.name.toLowerCase().includes(wanted)) continue;
            found.push(new vscode.SymbolInformation(symbol.name, SYMBOL_KINDS[symbol.kind],
                symbol.container ? symbol.container.name : '', locate(file, symbol.start, symbol.end)));
        }
    }
    return found;
}

function describe(symbol) {
    const markdown = new vscode.MarkdownString().appendCodeblock(symbol.detail, 'helium');
    if (symbol.doc) markdown.appendMarkdown('\n').appendText(symbol.doc);
    return markdown;
}

function hover(document, position) {
    const ref = he.refAt(analysisOf(document), document.offsetAt(position));
    return ref && new vscode.Hover(describe(ref.symbol), rangeOf(document, ref.start, ref.end));
}

function definition(document, position) {
    const analysis = analysisOf(document);
    const offset = document.offsetAt(position);
    const use = analysis.uses.find((u) => u.start <= offset && offset <= u.end);
    if (use) {
        const target = useTarget(document, use);
        return target && new vscode.Location(target, new vscode.Position(0, 0));
    }
    const ref = he.refAt(analysis, offset);
    if (ref && ref.symbol.kind === 'module') {
        const target = useTarget(document, ref.symbol.use);
        if (target) return new vscode.Location(target, new vscode.Position(0, 0));
    }
    return ref && ref.symbol.file ? locate(ref.symbol.file, ref.symbol.start, ref.symbol.end) : null;
}

function useTarget(document, use) {
    const target = currentProject().resolve(fileOf(document), use);
    return target && readFile(target) !== null ? uriOf(target) : null;
}

function documentLinks(document) {
    return analysisOf(document).uses.flatMap((use) => {
        const target = useTarget(document, use);
        return target ? [new vscode.DocumentLink(rangeOf(document, use.start, use.end), target)] : [];
    });
}

async function references(document, position, context, token) {
    const ref = he.refAt(analysisOf(document), document.offsetAt(position));
    if (!ref) return [];
    const { symbol } = ref;
    const places = symbol.file
        ? currentProject().references(symbol, await workspaceFiles(token))
        : he.refsTo(analysisOf(document), symbol).map((r) => ({ ...r, file: fileOf(document) }));
    return places
        .filter((p) => context.includeDeclaration || p.file !== symbol.file || p.start !== symbol.start)
        .map((p) => locate(p.file, p.start, p.end));
}

function highlights(document, position) {
    const analysis = analysisOf(document);
    const ref = he.refAt(analysis, document.offsetAt(position));
    if (!ref) return null;
    return analysis.refs.filter((r) => isSame(r.symbol, ref.symbol)).map((r) => new vscode.DocumentHighlight(
        rangeOf(document, r.start, r.end), r.write ? vscode.DocumentHighlightKind.Write : vscode.DocumentHighlightKind.Read));
}

const TOKEN_TYPES = ['function', 'variable', 'parameter', 'struct', 'enum', 'enumMember', 'property', 'method',
    'typeParameter', 'namespace'];
const LEGEND = new vscode.SemanticTokensLegend(TOKEN_TYPES, ['declaration', 'defaultLibrary', 'readonly']);

function semanticTokens(document) {
    const builder = new vscode.SemanticTokensBuilder(LEGEND);
    const kinds = { constant: 'variable', field: 'property', variant: 'enumMember', builtin: 'function', builtinField: 'property', module: 'namespace' };
    for (const ref of analysisOf(document).refs) {
        const { symbol } = ref;
        if (he.CASTS.has(symbol.name) && !symbol.file) continue; // looks better as a type
        const modifiers = [
            ...(symbol.start === ref.start && symbol.file === fileOf(document) ? ['declaration'] : []),
            ...(symbol.file ? [] : ['defaultLibrary']),
            ...(symbol.kind === 'constant' ? ['readonly'] : []),
        ];
        builder.push(rangeOf(document, ref.start, ref.end), kinds[symbol.kind] || symbol.kind, modifiers);
    }
    return builder.build();
}

function inlayHints(document, range) {
    if (!config(document.uri).get('inlayHints.types')) return [];
    return analysisOf(document).lets
        .filter((l) => !l.literal && !l.annotated && l.symbol.type.k !== 'void')
        .map((l) => ({ position: document.positionAt(l.symbol.end), type: l.symbol.type }))
        .filter(({ position }) => range.contains(position))
        .map(({ position, type }) => new vscode.InlayHint(position, `: ${he.typeToString(type)}`, vscode.InlayHintKind.Type));
}

// --- Writing code ---

const COMPLETION_KINDS = {
    function: vscode.CompletionItemKind.Function,
    method: vscode.CompletionItemKind.Method,
    builtin: vscode.CompletionItemKind.Function,
    variable: vscode.CompletionItemKind.Variable,
    constant: vscode.CompletionItemKind.Constant,
    parameter: vscode.CompletionItemKind.Variable,
    struct: vscode.CompletionItemKind.Struct,
    enum: vscode.CompletionItemKind.Enum,
    typeParameter: vscode.CompletionItemKind.TypeParameter,
    module: vscode.CompletionItemKind.Module,
    field: vscode.CompletionItemKind.Field,
    variant: vscode.CompletionItemKind.EnumMember,
    builtinField: vscode.CompletionItemKind.Field,
};

const TYPE_POSITION = [
    /:\s*[*\w]*$/, // let x: |
    /\bfn\s+[\w.]+\s*(?:<[^()]*>)?\s*\(.*\)\s*->\s*[*\w]*$/, // fn f() -> |
    /\bfunc\([^()]*$/, // func(|
    /\bfunc\([^()]*\)\s*->\s*[*\w]*$/, // func(int) -> |
    /\blist<[*\w]*$/, // list<|
    /[:*<(,]\s*[A-Z]\w*<(?:[^()=]*,\s*)?[*\w]*$/, // x: Map<string, |
];

const matchPattern = (variant) =>
    variant.name + (variant.params.length ? `(${variant.params.map((p) => p.name.text).join(', ')})` : '');

function completion(document, position) {
    const analysis = analysisOf(document);
    const offset = document.offsetAt(position);
    if (he.inCommentOrString(analysis, offset)) return [];

    const before = document.lineAt(position).text.slice(0, position.character);
    if (/\b(let|const|fn|struct|enum)\s+\w*$|\bfn\s+\w+\.\w*$|\bfor\s*\((?:\w+\s*,\s*)?\w*$/.test(before)) return []; // a new name

    if (/\.\s*\w*$/.test(before)) {
        const member = analysis.members.find((m) => m.dot < offset && offset <= m.end);
        return member ? member.options.filter(canUse).map(completionItem) : [];
    }

    const use = analysis.uses.find((u) => u.open && u.open <= offset && offset <= u.close);
    if (use) {
        const other = currentProject().link(fileOf(document), use);
        const taken = use.names.filter((n) => offset < n.start || n.end < offset).map((n) => n.text);
        return (other ? other.declared() : []).filter((s) => canUse(s) && !taken.includes(s.name))
            .map((s) => Object.assign(new vscode.CompletionItem(s.name, COMPLETION_KINDS[s.kind]), { detail: s.detail, documentation: s.doc }));
    }

    const match = analysis.matches.find((m) => m.type && m.patterns.some((p) => p.start < offset && offset <= p.end));
    if (match) {
        const typed = /\w*$/.exec(before)[0];
        const left = match.type.members.filter((v) => v.name === typed || !match.covered.includes(v.name));
        return [
            ...left.map((variant) => {
                const item = new vscode.CompletionItem(variant.name, vscode.CompletionItemKind.EnumMember);
                item.detail = variant.detail;
                item.documentation = variant.doc;
                item.insertText = new vscode.SnippetString(`${matchPattern(variant)} {\n\t$0\n}`);
                return item;
            }),
            new vscode.CompletionItem('else', vscode.CompletionItemKind.Keyword),
        ];
    }

    const visible = he.visibleAt(analysis, offset);
    if (TYPE_POSITION.some((pattern) => pattern.test(before))) {
        const types = [...he.TYPES, 'list'].filter((t) => !t.startsWith('c_') || /\bextern\b/.test(before));
        return [
            ...types.map((t) => new vscode.CompletionItem(t, vscode.CompletionItemKind.Keyword)),
            ...visible.filter((s) => ['struct', 'enum', 'typeParameter', 'module'].includes(s.kind)).map(completionItem),
        ];
    }
    return [
        ...[...he.KEYWORDS].map((k) => new vscode.CompletionItem(k, vscode.CompletionItemKind.Keyword)),
        ...Object.values(he.BUILTIN_SYMBOLS).map(completionItem),
        ...visible.map(completionItem),
    ];

    // Other files only offer what is `pub`.
    function canUse(symbol) {
        const canBePub = ['function', 'method', 'constant', 'struct', 'enum'].includes(symbol.kind);
        return !canBePub || symbol.isPub || symbol.file === fileOf(document);
    }

    function completionItem(symbol) {
        const item = new vscode.CompletionItem(symbol.name, COMPLETION_KINDS[symbol.kind]);
        item.detail = symbol.detail;
        item.documentation = symbol.doc;
        const next = document.lineAt(position).text.slice(position.character);
        // The value before the dot is the first argument of a method.
        const count = (symbol.params || []).length - (symbol.kind === 'method' ? 1 : 0);
        const callable = ['function', 'method', 'builtin'].includes(symbol.kind) || (symbol.kind === 'variant' && count > 0);
        // Passing a function as a value is rarer than calling it; undoing the `()` is easy.
        if (callable && !/^\w*\s*\(/.test(next)) {
            item.insertText = new vscode.SnippetString(count > 0 ? `${symbol.name}($0)` : `${symbol.name}()$0`);
            if (count > 0) item.command = { command: 'editor.action.triggerParameterHints', title: 'Show parameters' };
        }
        return item;
    }
}

function signatureHelp(document, position) {
    const found = he.callAt(analysisOf(document), document.offsetAt(position));
    if (!found) return null;
    const { callee, type } = found.call;

    let label;
    let params;
    if (callee && callee.params) {
        label = callee.detail;
        params = callee.params.map((p) => p.text);
    } else if (type && type.k === 'func') {
        label = he.typeToString(type);
        params = type.params.map(he.typeToString);
    } else {
        return null;
    }

    const signature = new vscode.SignatureInformation(label, callee ? callee.doc : '');
    // Point at each parameter by its place in the label: two may have the same text.
    let from = label.indexOf('(') + 1;
    signature.parameters = params.map((param) => {
        const text = param.replace(/\s+/g, ' ');
        const start = label.indexOf(text, from);
        from = start + text.length;
        return new vscode.ParameterInformation(start < 0 ? text : [start, from]);
    });
    const help = new vscode.SignatureHelp();
    help.signatures = [signature];
    help.activeSignature = 0;
    // The value before the dot is the first argument of a method.
    help.activeParameter = found.argument + (callee && callee.kind === 'method' ? 1 : 0);
    return help;
}

function renameTarget(document, position) {
    const ref = he.refAt(analysisOf(document), document.offsetAt(position));
    if (!ref) throw new Error('Only declared names can be renamed.');
    if (['builtin', 'builtinField'].includes(ref.symbol.kind)) throw new Error('Built-in functions can\'t be renamed.');
    return ref;
}

function prepareRename(document, position) {
    const ref = renameTarget(document, position);
    return rangeOf(document, ref.start, ref.end);
}

async function rename(document, position, name, token) {
    const files = await workspaceFiles(token);
    const { symbol } = renameTarget(document, position);
    const edit = new vscode.WorkspaceEdit();
    for (const { file, start, end } of currentProject().rename(symbol, name, files)) {
        const { uri, range } = locate(file, start, end);
        edit.replace(uri, range, name);
    }
    return edit;
}

// Fixes for errors that the compiler reports
function codeActions(document, range, context) {
    const actions = [];
    const analysis = analysisOf(document);
    const add = (diagnostic, title, offset, text) => {
        const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
        action.diagnostics = [diagnostic];
        action.isPreferred = true;
        action.edit = new vscode.WorkspaceEdit();
        action.edit.insert(document.uri, document.positionAt(offset), text);
        actions.push(action);
    };
    for (const diagnostic of context.diagnostics.filter((d) => d.source === 'helium')) {
        const offset = document.offsetAt(diagnostic.range.start);

        const match = analysis.matches.find((m) => m.start === offset);
        if (diagnostic.message.startsWith("this match doesn't handle") && match && match.type) {
            const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
            const indent = /^\s*/.exec(document.lineAt(diagnostic.range.start).text)[0];
            const arms = match.type.members.filter((v) => !match.covered.includes(v.name))
                .map((v) => `${indent}    ${matchPattern(v)} {${eol}${indent}    }${eol}`).join('');
            // Insert at the start of the `}` line if it is on its own, and before the `}` if not.
            const close = document.lineAt(document.positionAt(match.bodyEnd));
            const alone = close.text.slice(0, document.positionAt(match.bodyEnd).character).trim() === '';
            if (alone) add(diagnostic, 'Add the missing cases', document.offsetAt(close.range.start), arms);
            else add(diagnostic, 'Add the missing cases', match.bodyEnd, eol + arms + indent);
        }

        const meant = /^(?:`(\w+)` is not declared|there is no type named `(\w+)`); did you mean `([\w.]+)`\?$/.exec(diagnostic.message);
        if (meant) add(diagnostic, `Write \`${meant[3]}\``, offset, meant[3].slice(0, -(meant[1] || meant[2]).length));

        const returned = /^`(\w+)` has no return type.*; add `(-> .+)` to its signature$/.exec(diagnostic.message);
        const fn = returned && analysis.symbols.find((s) => ['function', 'method'].includes(s.kind) && s.start < offset && offset <= s.declEnd && s.name === returned[1]);
        // With an explicit `-> void`, there is already a type to change.
        if (fn && !/->\s*void$/.test(fn.detail)) add(diagnostic, `Add \`${returned[2]}\``, fn.signatureEnd, ` ${returned[2]}`);
    }
    return actions;
}

function formatDocument(document, options) {
    const text = document.getText();
    const formatted = format(text, options.insertSpaces ? ' '.repeat(options.tabSize) : '\t');
    if (formatted === text) return [];

    // Replace only the lines that changed, so the cursor and folds stay put.
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const before = text.split(eol);
    const after = formatted.split(eol);
    let start = 0;
    while (start < before.length && start < after.length && before[start] === after[start]) start++;
    let end = 0;
    while (end < before.length - start && end < after.length - start &&
        before[before.length - 1 - end] === after[after.length - 1 - end]) end++;

    // With the same number of lines, edit each one separately.
    if (before.length === after.length) {
        const edits = [];
        for (let l = start; l < before.length - end; l++) {
            if (before[l] !== after[l]) edits.push(vscode.TextEdit.replace(document.lineAt(l).range, after[l]));
        }
        return edits;
    }
    return [vscode.TextEdit.replace(rangeOf(document, 0, text.length), formatted)];
}

// --- The compiler ---

class Compiler {
    constructor(context) {
        this.output = vscode.window.createOutputChannel('Helium');
        this.diagnostics = vscode.languages.createDiagnosticCollection('helium');
        this.checks = new Map(); // uri -> { timer, abort }
        this.ir = new Map();
        this.irChanged = new vscode.EventEmitter();
        this.reported = null;
        context.subscriptions.push(this.output, this.diagnostics, this.irChanged);
    }

    schedule(document, delay) {
        if (document.languageId !== 'helium' || !['file', 'untitled'].includes(document.uri.scheme)) return;
        this.cancel(document);
        const check = { abort: new AbortController() };
        check.timer = setTimeout(() => this.check(document, check.abort.signal), delay);
        this.checks.set(document.uri.toString(), check);
    }

    cancel(document) {
        const key = document.uri.toString();
        const check = this.checks.get(key);
        if (!check) return;
        clearTimeout(check.timer);
        check.abort.abort();
        this.checks.delete(key);
    }

    async check(document, signal) {
        if (!vscode.workspace.isTrusted || document.isClosed) return;
        const compiler = findCompiler(document.uri);
        if (!compiler) {
            if (this.reported !== 'missing') this.output.appendLine('The Helium compiler was not found, so files are not checked for errors. Build it, or set helium.compilerPath.');
            this.reported = 'missing';
            return;
        }
        this.reported = null;

        const scratch = toolchain.makeScratch();
        try {
            const { version } = document;
            const input = this.mirror(document, scratch);
            const result = await toolchain.compile(compiler, input, { mode: 'check', signal, timeout: 10000 });
            if (!result || document.isClosed || document.version !== version) return;
            this.report(document, result);
            if (!result.ok && !result.errors.length) this.output.appendLine(`${document.uri.fsPath}:\n${result.output}`);
        } catch (error) {
            this.output.appendLine(`Checking failed: ${error.message}`);
        } finally {
            toolchain.removeScratch(scratch);
        }
    }

    // Copies the file and everything it uses, so that the compiler sees unsaved changes.
    mirror(document, scratch) {
        const main = fileOf(document);
        const files = currentProject().files(main);
        return toolchain.mirror(scratch, main, files.map((file) => [file, readFile(file)]), currentProject().home);
    }

    // An error or warning in a file that this one uses is shown at the `use`.
    report(document, result) {
        const main = fileOf(document);
        const { uses } = analysisOf(document);
        this.diagnostics.set(document.uri, [...result.errors, ...result.warnings].map((error) => {
            const severity = error.isWarning ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
            if (error.file === null || error.file === main) {
                return this.diagnostic(this.errorRange(document, error), error.message, severity);
            }
            const use = uses.find((u) => {
                const target = currentProject().resolve(main, u);
                return target && currentProject().files(target).includes(error.file);
            });
            const diagnostic = this.diagnostic(
                use ? rangeOf(document, use.start, use.end) : new vscode.Range(0, 0, 0, 0),
                `${path.basename(error.file)}:${error.line}:${error.col}: ${error.message}`, severity);
            const position = new vscode.Position(error.line - 1, error.col - 1);
            diagnostic.relatedInformation = [
                new vscode.DiagnosticRelatedInformation(new vscode.Location(uriOf(error.file), position), error.message),
            ];
            return diagnostic;
        }));
    }

    diagnostic(range, message, severity) {
        const diagnostic = new vscode.Diagnostic(range, message, severity);
        diagnostic.source = 'helium';
        return diagnostic;
    }

    // The compiler says where an error starts. Underline the token there.
    errorRange(document, { line, col }) {
        const { text } = document.lineAt(Math.min(line, document.lineCount) - 1);
        const start = document.offsetAt(new vscode.Position(Math.min(line, document.lineCount) - 1, toolchain.columnToIndex(text, col)));
        const { tokens } = analysisOf(document);
        const token = tokens.find((t) => t.start <= start && start < t.end);
        if (token) return rangeOf(document, start, token.end);
        // At the end of the file, or in a comment: underline one character if there is one.
        const position = document.positionAt(start);
        return new vscode.Range(position, position.translate(0, 1));
    }

    // Saves and compiles the active file. Returns { document, result }, or null after saying why not.
    async compileActive(purpose, where) {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.languageId !== 'helium') {
            vscode.window.showErrorMessage('Open a Helium file first.');
            return null;
        }
        const { document } = editor;
        if (!vscode.workspace.isTrusted) {
            vscode.window.showErrorMessage(`Trust this workspace to ${purpose} files.`);
            return null;
        }
        if (document.uri.scheme !== 'file' || (document.isDirty && !(await document.save()))) {
            vscode.window.showErrorMessage(`Save the file to ${purpose} it.`);
            return null;
        }
        const compiler = findCompiler(document.uri);
        if (!compiler) {
            const choice = await vscode.window.showErrorMessage(
                'The Helium compiler was not found. Build it with ./bootstrap.sh, or set the path to it.', 'Open Settings');
            if (choice) vscode.commands.executeCommand('workbench.action.openSettings', 'helium.compilerPath');
            return null;
        }

        const { input, mode } = where(document);
        const result = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Window, title: `Compiling ${path.basename(document.uri.fsPath)}` },
            () => toolchain.compile(compiler, input, { mode }));
        this.report(document, result);
        if (result.ok) return { document, result };

        this.output.appendLine(result.output);
        const [error] = result.errors;
        const message = error ? `${path.basename(error.file || '')}:${error.line}:${error.col}: ${error.message}` : 'The Helium compiler failed. See the output for details.';
        vscode.window.showErrorMessage(message, 'Show Output').then((choice) => choice && this.output.show());
        return null;
    }

    async run() {
        const built = await this.compileActive('run', (document) => ({ input: this.mirror(document, toolchain.makeScratch()), mode: 'build' }));
        if (!built) return undefined;
        const file = built.document.uri.fsPath;
        const task = new vscode.Task({ type: 'process' },
            vscode.workspace.getWorkspaceFolder(built.document.uri) || vscode.TaskScope.Workspace,
            path.basename(file), 'Helium', new vscode.ProcessExecution(built.result.program, { cwd: path.dirname(file) }));
        task.presentationOptions = { clear: true, focus: true, panel: vscode.TaskPanelKind.Dedicated };
        return vscode.tasks.executeTask(task);
    }

    async build() {
        const { activeTextEditor: editor } = vscode.window;
        if (editor && !toolchain.isSafeName(editor.document.uri.fsPath)) {
            vscode.window.showErrorMessage('Helium can only build files whose names use letters, digits, `_`, `-` and `.`.');
            return;
        }
        const built = await this.compileActive('build', ({ uri }) => ({ input: { file: uri.fsPath, cwd: path.dirname(uri.fsPath) }, mode: 'build' }));
        if (built) vscode.window.showInformationMessage(`Built ${path.basename(built.result.program)}.`);
    }

    async showIR() {
        const scratch = toolchain.makeScratch();
        try {
            const built = await this.compileActive('compile', (document) => ({ input: this.mirror(document, scratch), mode: 'ir' }));
            if (!built) return;
            const uri = built.document.uri.with({ scheme: IR_SCHEME, path: built.document.uri.path + '.ll' });
            this.ir.set(uri.toString(), fs.readFileSync(built.result.irFile, 'utf8'));
            this.irChanged.fire(uri);
            const document = await vscode.workspace.openTextDocument(uri);
            if ((await vscode.languages.getLanguages()).includes('llvm')) await vscode.languages.setTextDocumentLanguage(document, 'llvm');
            await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
        } finally {
            toolchain.removeScratch(scratch);
        }
    }
}

function activate(context) {
    const compiler = new Compiler(context);
    const { languages, workspace, commands } = vscode;

    context.subscriptions.push(
        languages.registerDocumentSymbolProvider(SELECTOR, { provideDocumentSymbols: documentSymbols }),
        languages.registerWorkspaceSymbolProvider({ provideWorkspaceSymbols: workspaceSymbols }),
        languages.registerHoverProvider(SELECTOR, { provideHover: hover }),
        languages.registerDefinitionProvider(SELECTOR, { provideDefinition: definition }),
        languages.registerDocumentLinkProvider(SELECTOR, { provideDocumentLinks: documentLinks }),
        languages.registerReferenceProvider(SELECTOR, { provideReferences: references }),
        languages.registerDocumentHighlightProvider(SELECTOR, { provideDocumentHighlights: highlights }),
        languages.registerDocumentSemanticTokensProvider(SELECTOR, { provideDocumentSemanticTokens: semanticTokens }, LEGEND),
        languages.registerInlayHintsProvider(SELECTOR, { provideInlayHints: inlayHints }),
        languages.registerCompletionItemProvider(SELECTOR, { provideCompletionItems: completion }, '.'),
        languages.registerSignatureHelpProvider(SELECTOR, { provideSignatureHelp: signatureHelp }, '(', ','),
        languages.registerRenameProvider(SELECTOR, { provideRenameEdits: rename, prepareRename }),
        languages.registerDocumentFormattingEditProvider(SELECTOR, { provideDocumentFormattingEdits: formatDocument }),

        languages.registerCodeActionsProvider(SELECTOR, { provideCodeActions: codeActions },
            { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),

        commands.registerCommand('helium.run', () => compiler.run()),
        commands.registerCommand('helium.build', () => compiler.build()),
        commands.registerCommand('helium.showIR', () => compiler.showIR()),
        workspace.registerTextDocumentContentProvider(IR_SCHEME, {
            onDidChange: compiler.irChanged.event,
            provideTextDocumentContent: (uri) => compiler.ir.get(uri.toString()) || '',
        }),
    );

    const mode = (document) => config(document.uri).get('check');
    const checkNow = (document) => mode(document) !== 'off' && compiler.schedule(document, 0);
    const checkAll = () => workspace.textDocuments.forEach(checkNow);
    // Another file may use the one that changed.
    const checkOthers = (changed) => workspace.textDocuments
        .filter((d) => d.languageId === 'helium' && d !== changed && currentProject().files(fileOf(d)).includes(fileOf(changed)))
        .forEach(checkNow);
    const forget = (uri) => {
        saved.delete(uri.fsPath);
        project = null;
    };
    const watcher = workspace.createFileSystemWatcher('**/*.he');
    context.subscriptions.push(
        watcher,
        watcher.onDidCreate(forget),
        watcher.onDidChange(forget),
        watcher.onDidDelete(forget),
        workspace.onDidOpenTextDocument((document) => {
            if (document.languageId !== 'helium') return;
            project = null;
            checkNow(document);
        }),
        workspace.onDidSaveTextDocument((document) => {
            if (document.languageId !== 'helium') return;
            forget(document.uri);
            checkNow(document);
            checkOthers(document);
        }),
        workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
            if (document.languageId !== 'helium') return;
            project = null;
            if (contentChanges.length && mode(document) === 'onType') compiler.schedule(document, CHECK_DELAY);
        }),
        workspace.onDidCloseTextDocument((document) => {
            compiler.cancel(document);
            forget(document.uri);
            compiler.diagnostics.delete(document.uri);
            compiler.ir.delete(document.uri.toString());
        }),
        workspace.onDidGrantWorkspaceTrust(checkAll),
        workspace.onDidChangeConfiguration((event) => {
            if (!event.affectsConfiguration('helium')) return;
            project = null;
            compiler.diagnostics.clear();
            checkAll();
        }),
    );
    checkAll();
}

function deactivate() {
    toolchain.removeAllScratch();
}

module.exports = { activate, deactivate };
