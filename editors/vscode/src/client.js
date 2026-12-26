// Talks to `helium lsp`, the language server in the compiler. It has no dependency on VS Code.

'use strict';

const { spawn } = require('child_process');

class Client {
    /**
     * Starts a server. `onNotify(method, params)` is called for what it sends on its own, and `onExit(message)` if it
     * ends before stop().
     */
    constructor(compiler, { onNotify = () => {}, onExit = () => {}, onError = () => {} } = {}) {
        this.next = 1;
        this.waiting = new Map(); // id -> { resolve, reject }
        this.buffer = Buffer.alloc(0);
        this.onNotify = onNotify;
        this.isStopping = false;
        this.hasEnded = false;
        this.process = spawn(compiler, ['lsp'], { stdio: 'pipe' });
        this.process.stdout.on('data', (data) => this.receive(data));
        this.process.stderr.on('data', (data) => onError(data.toString()));
        this.process.stdin.on('error', () => {}); // the end of the process says it all
        const end = (message) => {
            if (this.hasEnded) return;
            this.hasEnded = true;
            for (const { reject } of this.waiting.values()) reject(new Error(message));
            this.waiting.clear();
            if (!this.isStopping) onExit(message);
        };
        this.process.on('error', (error) => end(error.message));
        this.process.on('exit', (code, signal) => end(`The language server stopped (${signal || code}).`));
    }

    receive(data) {
        this.buffer = Buffer.concat([this.buffer, data]);
        for (;;) {
            const end = this.buffer.indexOf('\r\n\r\n');
            if (end === -1) return;
            const length = Number(/content-length: *(\d+)/i.exec(this.buffer.toString('latin1', 0, end))[1]);
            if (this.buffer.length < end + 4 + length) return;
            const message = JSON.parse(this.buffer.toString('utf8', end + 4, end + 4 + length));
            this.buffer = this.buffer.subarray(end + 4 + length);
            if (message.id === undefined) {
                this.onNotify(message.method, message.params);
                continue;
            }
            const request = this.waiting.get(message.id);
            this.waiting.delete(message.id);
            if (!request) continue;
            if (message.error) request.reject(new Error(message.error.message));
            else request.resolve(message.result);
        }
    }

    send(message) {
        if (this.hasEnded) return;
        const text = JSON.stringify({ jsonrpc: '2.0', ...message });
        this.process.stdin.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
    }

    notify(method, params) {
        this.send({ method, params });
    }

    request(method, params) {
        if (this.hasEnded) return Promise.reject(new Error('The language server isn\'t running.'));
        const id = this.next++;
        return new Promise((resolve, reject) => {
            this.waiting.set(id, { resolve, reject });
            this.send({ id, method, params });
        });
    }

    start(folders, check) {
        return this.request('initialize', {
            processId: process.pid,
            capabilities: {},
            workspaceFolders: folders.map((uri) => ({ uri, name: uri })),
            initializationOptions: { check },
        }).then((result) => {
            this.notify('initialized', {});
            return result.capabilities;
        });
    }

    async stop() {
        this.isStopping = true;
        if (this.hasEnded) return;
        await this.request('shutdown', null).catch(() => {});
        this.notify('exit');
    }
}

module.exports = { Client };
