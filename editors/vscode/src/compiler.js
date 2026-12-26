// Finds and runs hlc. It has no dependency on VS Code.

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

// Where hlc is, or null.
function findCompiler(configured, folders) {
    if (configured) {
        const expanded = configured.replace(/^~(?=[\\/])/, os.homedir());
        if (path.isAbsolute(expanded)) return isFile(expanded) ? expanded : null;
        return folders.map((folder) => path.resolve(folder, expanded)).find(isFile) || null;
    }
    for (const folder of folders) {
        let builds = [];
        try {
            builds = fs.readdirSync(folder).filter((name) => name.startsWith('cmake-build-')).sort();
        } catch {
            // The folder is gone or can't be read.
        }
        const found = ['build', ...builds].map((dir) => path.join(folder, dir, 'hlc' + EXE)).find(isFile);
        if (found) return found;
    }
    return (process.env.PATH || '').split(path.delimiter)
        .filter((dir) => path.isAbsolute(dir))
        .map((dir) => path.join(dir, 'hlc' + EXE))
        .find(isFile) || null;
}

// Where `use <...>` looks for files, or null. hlc has the directory it was built from compiled in,
// so look for a `std` directory above hlc.
function findHome(hlc, folders) {
    if (process.env.HELIUM_HOME) return path.resolve(process.env.HELIUM_HOME);
    const isHome = (dir) => fs.existsSync(path.join(dir, 'std'));
    if (hlc) {
        let dir = path.dirname(fs.realpathSync(hlc));
        for (let i = 0; i < 4; i++, dir = path.dirname(dir)) {
            if (isHome(dir)) return dir;
        }
    }
    return folders.find(isHome) || null;
}

// Copies files into `dir`, keeping their places relative to each other, so that hlc sees unsaved
// changes. `texts` maps each file to its contents. Returns the arguments for compile().
function mirror(dir, main, texts, home) {
    const copyOf = (file) => path.join(dir, path.isAbsolute(file) ? file.replace(/:/g, '') : 'untitled/' + path.basename(file));
    const sources = new Map();
    for (const [file, text] of texts) {
        let copy = copyOf(file);
        if (file === main && !(isSafeName(copy) && copy.endsWith('.he'))) copy = path.join(path.dirname(copy), 'program.he');
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.writeFileSync(copy, text);
        sources.set(copy, file);
    }
    const file = [...sources].find(([, source]) => source === main)[0];
    return { file, cwd: dir, sources, home: home && copyOf(home) };
}

const scratch = new Set();

function makeScratch() {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'helium-')));
    scratch.add(dir);
    return dir;
}

function removeScratch(dir) {
    fs.rmSync(dir, { recursive: true, force: true });
    scratch.delete(dir);
}

const removeAllScratch = () => [...scratch].forEach(removeScratch);

// hlc pastes the file's name into a shell command without quoting it, so only plain names are safe.
const isSafeName = (file) => /^\w[\w.-]*$/.test(path.basename(file));

/**
 * Runs hlc on a file. hlc writes the program and its .ll file to `cwd`. If the file came from
 * mirror(), errors are reported in the original files.
 *
 * With `link: false`, hlc can't find clang, so it stops after writing the .ll file. That makes
 * checking a file fast. (On Windows, hlc may need the PATH to start, so it always links there.)
 *
 * Returns { errors: [{ file, line, col, message }], ok, output, irFile, program }, where `line` and
 * `col` start at 1 and `col` counts bytes. Returns null if `signal` aborted it.
 */
function compile(hlc, { file, cwd, sources = new Map(), home = null }, { link = true, signal, timeout = 60000 }) {
    const env = { ...process.env };
    if (!link && process.platform !== 'win32') env.PATH = path.join(cwd, 'no-clang');

    if (home) env.HELIUM_HOME = home;

    const stem = path.basename(file, path.extname(file));
    const irFile = path.join(cwd, stem + '.ll');
    return new Promise((resolve) => {
        execFile(hlc, [file], { cwd, env, signal, timeout, maxBuffer: 16 << 20 }, (error, stdout, stderr) => {
            if (error && error.name === 'AbortError') {
                resolve(null);
                return;
            }
            const errors = parseErrors(stderr).map((e) => ({
                ...e, file: sources.get(e.file) || e.file, message: sources.size ? e.message.replaceAll(cwd, '') : e.message,
            }));
            let output = stdout + stderr;
            const crashed = error && (error.signal || typeof error.code === 'string');
            if (crashed) output += `hlc didn't finish: ${error.signal || error.message}\n`;
            // Without clang, hlc always fails in the end. What counts is whether it got that far.
            const ok = link || process.platform === 'win32' ? !error : !crashed && stdout.includes('Executing: ');
            resolve({ errors, ok, output, irFile, program: path.join(cwd, stem + EXE) });
        });
    });
}

function parseErrors(stderr) {
    const errors = [];
    for (const line of stderr.split(/\r?\n/)) {
        const located = /^(.+?):(\d+):(\d+): error: (.*)$/.exec(line);
        if (located) errors.push({ file: located[1], line: +located[2], col: +located[3], message: located[4] });
        else if (line.startsWith('Internal compiler error: ')) errors.push({ file: null, line: 1, col: 1, message: line });
    }
    return errors;
}

// Converts a column counted in UTF-8 bytes from 1 to an index into the line.
const columnToIndex = (line, col) => Buffer.from(line, 'utf8').subarray(0, col - 1).toString('utf8').length;

module.exports = {
    findCompiler, findHome, mirror, compile, parseErrors, columnToIndex, isSafeName, makeScratch, removeScratch, removeAllScratch,
};
