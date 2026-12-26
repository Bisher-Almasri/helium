// Finds and runs the Helium compiler. It has no dependency on VS Code.

'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXE = process.platform === 'win32' ? '.exe' : '';

const isFile = (file) => {
    try {
        return fs.statSync(file).isFile();
    } catch {
        return false;
    }
};

// Where the compiler is, or null.
function findCompiler(configured, folders) {
    if (configured) {
        const expanded = configured.replace(/^~(?=[\\/])/, os.homedir());
        if (path.isAbsolute(expanded)) return isFile(expanded) ? expanded : null;
        return folders.map((folder) => path.resolve(folder, expanded)).find(isFile) || null;
    }
    for (const folder of folders) {
        const built = path.join(folder, 'build', 'helium' + EXE);
        if (isFile(built)) return built;
    }
    return (process.env.PATH || '').split(path.delimiter)
        .filter((dir) => path.isAbsolute(dir))
        .map((dir) => path.join(dir, 'helium' + EXE))
        .find(isFile) || null;
}

// Runs `helium build` with some options. Resolves to { ok, output, error }, where `error` is the first line that says
// what is wrong with the program.
function build(compiler, args, cwd) {
    return new Promise((resolve) => {
        execFile(compiler, ['build', ...args], { cwd, timeout: 60000, maxBuffer: 16 << 20 }, (failure, stdout, stderr) => {
            let output = stdout + stderr;
            if (failure && (failure.signal || typeof failure.code === 'string')) {
                output += `The compiler didn't finish: ${failure.signal || failure.message}\n`;
            }
            const error = output.split(/\r?\n/).find((line) => /^\S.*: error: |^Error: /.test(line)) || '';
            resolve({ ok: !failure, output, error });
        });
    });
}

module.exports = { findCompiler, build };
