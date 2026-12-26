// Connects VS Code to `helium lsp`, which knows the language. This only passes on questions and answers.

'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('./client');
const { findCompiler, build } = require('./compiler');

const SELECTOR = { language: 'helium' };
const IR_SCHEME = 'helium-ir';

const config = (uri) => vscode.workspace.getConfiguration('helium', uri);
const isHelium = (document) => document.languageId === 'helium' && ['file', 'untitled'].includes(document.uri.scheme);

// --- Translating answers ---

const toPosition = ({ line, character }) => new vscode.Position(line, character);
const toRange = ({ start, end }) => new vscode.Range(toPosition(start), toPosition(end));
const toLocation = ({ uri, range }) => new vscode.Location(vscode.Uri.parse(uri), toRange(range));
const toMarkdown = (content) => content && new vscode.MarkdownString(content.value);

function toDiagnostic(found) {
    // The protocol counts severities and most kinds from 1, and VS Code from 0.
    const diagnostic = new vscode.Diagnostic(toRange(found.range), found.message, found.severity - 1);
    diagnostic.source = found.source;
    diagnostic.relatedInformation = (found.relatedInformation || [])
        .map((related) => new vscode.DiagnosticRelatedInformation(toLocation(related.location), related.message));
    return diagnostic;
}

function toSymbol(found) {
    const symbol = new vscode.DocumentSymbol(
        found.name, found.detail, found.kind - 1, toRange(found.range), toRange(found.selectionRange));
    symbol.children = found.children.map(toSymbol);
    return symbol;
}

function toCompletionItem(found) {
    const item = new vscode.CompletionItem(found.label, found.kind - 1);
    item.detail = found.detail;
    item.documentation = toMarkdown(found.documentation);
    if (found.insertText) item.insertText = new vscode.SnippetString(found.insertText);
    if (found.insertText && found.insertText.endsWith('($0)')) {
        item.command = { command: 'editor.action.triggerParameterHints', title: 'Show parameters' };
    }
    return item;
}

function toSignatureHelp(found) {
    if (!found) return null;
    const help = new vscode.SignatureHelp();
    help.signatures = found.signatures.map((signature) => {
        const information = new vscode.SignatureInformation(signature.label, toMarkdown(signature.documentation));
        information.parameters = signature.parameters.map(({ label }) => new vscode.ParameterInformation(label));
        return information;
    });
    help.activeSignature = found.activeSignature;
    help.activeParameter = found.activeParameter;
    return help;
}

function toEdit(found) {
    const edit = new vscode.WorkspaceEdit();
    for (const [uri, changes] of Object.entries(found.changes)) {
        for (const { range, newText } of changes) edit.replace(vscode.Uri.parse(uri), toRange(range), newText);
    }
    return edit;
}

function toCodeAction(found, diagnostics) {
    const action = new vscode.CodeAction(found.title, vscode.CodeActionKind.QuickFix);
    action.diagnostics = diagnostics.filter((d) => found.diagnostics.some((f) => f.message === d.message && toRange(f.range).isEqual(d.range)));
    action.isPreferred = found.isPreferred;
    action.edit = toEdit(found.edit);
    return action;
}

// --- The language server ---

class Server {
    constructor(context, output) {
        this.output = output;
        this.diagnostics = vscode.languages.createDiagnosticCollection('helium');
        this.client = null; // a promise of one that is ready, or of null
        this.running = null; // the same without waiting, to pass changes on in the right order
        this.crashes = 0;
        context.subscriptions.push(this.diagnostics, { dispose: () => this.stop() });
    }

    // Starts the server if it isn't running. Returns null if there is no compiler.
    get() {
        if (!this.client) this.client = this.start();
        return this.client;
    }

    async start() {
        const compiler = compilerFor();
        if (!compiler) {
            this.output.appendLine('The Helium compiler was not found, so there is only highlighting. Build it, or set helium.compilerPath.');
            return null;
        }
        const started = Date.now();
        const client = new Client(compiler, {
            onNotify: (method, params) => {
                if (method !== 'textDocument/publishDiagnostics') return;
                this.diagnostics.set(vscode.Uri.parse(params.uri), params.diagnostics.map(toDiagnostic));
            },
            onError: (text) => this.output.append(text),
            onExit: (message) => {
                this.output.appendLine(message);
                if (this.running !== client) return;
                this.forget();
                // If it can't even start, trying again won't help.
                if (Date.now() - started > 5000 && this.crashes++ < 5) this.get();
                else this.client = Promise.resolve(null);
            },
        });
        this.running = client;
        const folders = (vscode.workspace.workspaceFolders || []).filter((folder) => folder.uri.scheme === 'file');
        const ready = client.start(folders.map((folder) => folder.uri.toString()), config().get('check'));
        for (const document of vscode.workspace.textDocuments) this.open(document);
        try {
            await ready;
            return client;
        } catch (error) {
            this.output.appendLine(`${compiler} can't be used as a language server; it may be too old. ${error.message}`);
            return null;
        }
    }

    forget() {
        this.running = null;
        this.client = null;
        this.diagnostics.clear();
    }

    stop() {
        const { running } = this;
        this.forget();
        return running ? running.stop() : undefined;
    }

    async restart() {
        this.crashes = 0;
        await this.stop();
        return this.get();
    }

    notify(method, params) {
        if (this.running) this.running.notify(method, params);
    }

    open(document) {
        if (!isHelium(document)) return;
        const { languageId, version } = document;
        this.notify('textDocument/didOpen', { textDocument: { uri: document.uri.toString(), languageId, version, text: document.getText() } });
    }

    change(document) {
        if (!isHelium(document)) return;
        this.notify('textDocument/didChange', {
            textDocument: { uri: document.uri.toString(), version: document.version }, contentChanges: [{ text: document.getText() }],
        });
    }

    // Asks something about a document. Resolves to null if there is no server.
    async ask(method, document, params) {
        const client = await this.get();
        return client && client.request(`textDocument/${method}`, { textDocument: { uri: document.uri.toString() }, ...params });
    }
}

// An untrusted workspace could have a compiler of its own, so don't look there.
function compilerFor() {
    const folders = vscode.workspace.isTrusted ? (vscode.workspace.workspaceFolders || []) : [];
    return findCompiler(config().get('compilerPath').trim(), folders.filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath));
}

const list = (items, convert) => (items || []).map(convert);

function providers(server, legend) {
    const { languages } = vscode;
    return [
        languages.registerDocumentSymbolProvider(SELECTOR, {
            provideDocumentSymbols: async (document) => list(await server.ask('documentSymbol', document), toSymbol),
        }),
        languages.registerWorkspaceSymbolProvider({
            async provideWorkspaceSymbols(query) {
                const client = await server.get();
                return list(client && await client.request('workspace/symbol', { query }), (s) =>
                    new vscode.SymbolInformation(s.name, s.kind - 1, s.containerName, toLocation(s.location)));
            },
        }),
        languages.registerHoverProvider(SELECTOR, {
            async provideHover(document, position) {
                const found = await server.ask('hover', document, { position });
                return found && new vscode.Hover(toMarkdown(found.contents), toRange(found.range));
            },
        }),
        languages.registerDefinitionProvider(SELECTOR, {
            async provideDefinition(document, position) {
                const found = await server.ask('definition', document, { position });
                return found && toLocation(found);
            },
        }),
        languages.registerDocumentLinkProvider(SELECTOR, {
            provideDocumentLinks: async (document) => list(await server.ask('documentLink', document), (link) =>
                new vscode.DocumentLink(toRange(link.range), vscode.Uri.parse(link.target))),
        }),
        languages.registerReferenceProvider(SELECTOR, {
            provideReferences: async (document, position, context) =>
                list(await server.ask('references', document, { position, context }), toLocation),
        }),
        languages.registerDocumentHighlightProvider(SELECTOR, {
            provideDocumentHighlights: async (document, position) =>
                list(await server.ask('documentHighlight', document, { position }), (h) =>
                    new vscode.DocumentHighlight(toRange(h.range), h.kind - 1)),
        }),
        languages.registerDocumentSemanticTokensProvider(SELECTOR, {
            async provideDocumentSemanticTokens(document) {
                const found = await server.ask('semanticTokens/full', document);
                return found && new vscode.SemanticTokens(new Uint32Array(found.data));
            },
        }, legend),
        languages.registerInlayHintsProvider(SELECTOR, {
            async provideInlayHints(document, range) {
                if (!config(document.uri).get('inlayHints.types')) return [];
                return list(await server.ask('inlayHint', document, { range: { start: range.start, end: range.end } }), (hint) =>
                    new vscode.InlayHint(toPosition(hint.position), hint.label, hint.kind));
            },
        }),
        languages.registerCompletionItemProvider(SELECTOR, {
            provideCompletionItems: async (document, position) =>
                list(await server.ask('completion', document, { position }), toCompletionItem),
        }, '.'),
        languages.registerSignatureHelpProvider(SELECTOR, {
            provideSignatureHelp: async (document, position) => toSignatureHelp(await server.ask('signatureHelp', document, { position })),
        }, '(', ','),
        languages.registerRenameProvider(SELECTOR, {
            async prepareRename(document, position) {
                const range = await server.ask('prepareRename', document, { position });
                if (!range) throw new Error('The language server isn\'t running.');
                return toRange(range);
            },
            async provideRenameEdits(document, position, newName) {
                const found = await server.ask('rename', document, { position, newName });
                return found && toEdit(found);
            },
        }),
        languages.registerDocumentFormattingEditProvider(SELECTOR, {
            provideDocumentFormattingEdits: async (document) => list(await server.ask('formatting', document, { options: {} }), (edit) =>
                vscode.TextEdit.replace(toRange(edit.range), edit.newText)),
        }),
        languages.registerCodeActionsProvider(SELECTOR, {
            async provideCodeActions(document, _, context) {
                const own = context.diagnostics.filter((d) => d.source === 'helium');
                if (!own.length) return [];
                const diagnostics = own.map((d) => ({ message: d.message, range: { start: d.range.start, end: d.range.end } }));
                return list(await server.ask('codeAction', document, { context: { diagnostics } }), (a) => toCodeAction(a, own));
            },
        }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    ];
}

// --- Commands ---

class Commands {
    constructor(context, output) {
        this.output = output;
        this.ir = new Map();
        this.irChanged = new vscode.EventEmitter();
        context.subscriptions.push(this.irChanged);
    }

    // Saves the active file. Returns { file, compiler }, or null after saying why not.
    async prepare(purpose) {
        const fail = (message) => {
            vscode.window.showErrorMessage(message);
            return null;
        };
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.languageId !== 'helium') return fail('Open a Helium file first.');
        const { document } = editor;
        if (!vscode.workspace.isTrusted) return fail(`Trust this workspace to ${purpose} files.`);
        if (document.uri.scheme !== 'file' || (document.isDirty && !(await document.save()))) return fail(`Save the file to ${purpose} it.`);
        const compiler = compilerFor();
        if (compiler) return { document, file: document.uri.fsPath, compiler };

        const choice = await vscode.window.showErrorMessage(
            'The Helium compiler was not found. Build it with ./bootstrap.sh, or set the path to it.', 'Open Settings');
        if (choice) vscode.commands.executeCommand('workbench.action.openSettings', 'helium.compilerPath');
        return null;
    }

    // `helium run` and `helium test` show everything in a terminal.
    async inTerminal(command) {
        const ready = await this.prepare(command);
        if (!ready) return undefined;
        const { document, file, compiler } = ready;
        const task = new vscode.Task({ type: 'process' },
            vscode.workspace.getWorkspaceFolder(document.uri) || vscode.TaskScope.Workspace,
            `${command} ${path.basename(file)}`, 'Helium',
            new vscode.ProcessExecution(compiler, [command, file], { cwd: path.dirname(file) }));
        task.presentationOptions = { clear: true, focus: true, panel: vscode.TaskPanelKind.Dedicated };
        return vscode.tasks.executeTask(task);
    }

    // Returns whether it worked.
    async compile({ file, compiler }, args) {
        const result = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Window, title: `Compiling ${path.basename(file)}` },
            () => build(compiler, [...args, file], path.dirname(file)));
        if (result.ok) return true;
        this.output.appendLine(result.output);
        const message = result.error || 'The Helium compiler failed. See the output for details.';
        vscode.window.showErrorMessage(message, 'Show Output').then((choice) => choice && this.output.show());
        return false;
    }

    async build() {
        const ready = await this.prepare('build');
        if (ready && await this.compile(ready, [])) {
            vscode.window.showInformationMessage(`Built ${path.basename(ready.file, path.extname(ready.file))}.`);
        }
    }

    async showIR() {
        const ready = await this.prepare('compile');
        if (!ready) return;
        const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'helium-'));
        try {
            const output = path.join(scratch, 'program');
            if (!await this.compile(ready, ['--emit-ir', '-o', output])) return;
            const uri = ready.document.uri.with({ scheme: IR_SCHEME, path: ready.document.uri.path + '.ll' });
            this.ir.set(uri.toString(), fs.readFileSync(output + '.ll', 'utf8'));
            this.irChanged.fire(uri);
            const document = await vscode.workspace.openTextDocument(uri);
            if ((await vscode.languages.getLanguages()).includes('llvm')) await vscode.languages.setTextDocumentLanguage(document, 'llvm');
            await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
        } finally {
            fs.rmSync(scratch, { recursive: true, force: true });
        }
    }
}

function activate(context) {
    const { workspace, commands } = vscode;
    const output = vscode.window.createOutputChannel('Helium');
    const server = new Server(context, output);
    const command = new Commands(context, output);
    // The same names and order as in compiler/server/reading.he
    const legend = new vscode.SemanticTokensLegend(
        ['function', 'method', 'variable', 'parameter', 'struct', 'enum', 'enumMember', 'property', 'typeParameter', 'namespace'],
        ['declaration', 'readonly']);
    const filesChanged = () => server.notify('workspace/didChangeWatchedFiles', { changes: [] });
    const watcher = workspace.createFileSystemWatcher('**/*.he');

    context.subscriptions.push(
        output,
        ...providers(server, legend),
        commands.registerCommand('helium.run', () => command.inTerminal('run')),
        commands.registerCommand('helium.test', () => command.inTerminal('test')),
        commands.registerCommand('helium.build', () => command.build()),
        commands.registerCommand('helium.showIR', () => command.showIR()),
        commands.registerCommand('helium.restart', () => server.restart()),
        workspace.registerTextDocumentContentProvider(IR_SCHEME, {
            onDidChange: command.irChanged.event,
            provideTextDocumentContent: (uri) => command.ir.get(uri.toString()) || '',
        }),
        watcher,
        watcher.onDidCreate(filesChanged),
        watcher.onDidChange(filesChanged),
        watcher.onDidDelete(filesChanged),
        workspace.onDidOpenTextDocument((document) => server.open(document)),
        workspace.onDidChangeTextDocument(({ document, contentChanges }) => contentChanges.length && server.change(document)),
        workspace.onDidSaveTextDocument((document) => {
            if (isHelium(document)) server.notify('textDocument/didSave', { textDocument: { uri: document.uri.toString() } });
        }),
        workspace.onDidCloseTextDocument((document) => {
            if (isHelium(document)) server.notify('textDocument/didClose', { textDocument: { uri: document.uri.toString() } });
            command.ir.delete(document.uri.toString());
        }),
        workspace.onDidChangeWorkspaceFolders(() => server.restart()),
        workspace.onDidGrantWorkspaceTrust(() => server.restart()),
        workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('helium.compilerPath')) server.restart();
            else if (event.affectsConfiguration('helium')) {
                server.notify('workspace/didChangeConfiguration', { settings: { helium: { check: config().get('check') } } });
            }
        }),
    );
    server.get();
}

module.exports = { activate };
