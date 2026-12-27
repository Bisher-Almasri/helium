// Compiles and runs the tests in tests/ like the playground does, with the compiler as WebAssembly.
//     node spec/playground.js [filter]

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { build } from '../src/lib/playground/build.js';
import { Files, run } from '../src/lib/playground/system.js';

const root = fileURLToPath(new URL('../..', import.meta.url));

const SKIPPED = [
	// These run other programs, which there are none of in a browser.
	'tests/functions/extern.he', 'tests/modules/os.he', 'tests/modules/same_extern.he', 'tests/std/error_kinds.he', 'tests/std/fs.he', 'tests/std/os.he',
	// This has 50,000 calls inside of each other, and browsers stop long before that.
	'tests/memory/pointers.he'
];

const heliumFiles = (directory) =>
	readdirSync(join(root, directory), { recursive: true }).filter((file) => file.endsWith('.he')).map((file) => join(directory, file));

function readTest(source) {
	const test = { source, out: '', err: '', code: 0, args: [], input: '', errors: [], warnings: [] };
	for (const [, key, value] of source.matchAll(/^\/\/! (\w+): ?(.*)$/gm)) {
		if (key === 'out' || key === 'err') test[key] += value + '\n';
		else if (key === 'exit') test.code = Number(value);
		else if (key === 'args') test.args = value.split(/\s+/).filter(Boolean);
		else if (key === 'in') test.input += value + '\n';
		else if (key === 'error' || key === 'warning') {
			const full = /^\S+\.he:/.test(value) ? value : `program.he:${value}`;
			test[key + 's'].push(full.replace(/^(.+?:\d+:\d+): /, `$1: ${key}: `));
		}
	}
	return test;
}

function check(compiler, library, test, lib) {
	const files = new Files({ ...library, ...lib, '/home/program.he': test.source }, '/home');
	const collect = () => {
		const parts = [[], []];
		return { write: (to, bytes) => parts[to - 1].push(bytes), text: (to) => Buffer.concat(parts[to - 1]).toString() };
	};
	const compiled = collect();
	const wasm = build({ compiler, files, path: 'program.he', write: compiled.write });
	const messages = compiled.text(2).split('\n').filter((line) => line !== '' && !line.startsWith('  '));
	const wanted = test.errors.length > 0 ? test.errors : test.warnings;
	if ((wasm === null) !== test.errors.length > 0 || messages.join('\n') !== wanted.join('\n')) return `the compiler said:\n${compiled.text(2)}`;
	if (wasm === null) return null;

	const ran = collect();
	let input = Buffer.from(test.input);
	const read = () => {
		const some = input;
		input = null;
		return some;
	};
	const code = run({ module: new WebAssembly.Module(wasm), args: ['./program', ...test.args], files, write: ran.write, read });
	if (ran.text(1) !== test.out) return `expected output:\n${test.out}got:\n${ran.text(1)}${ran.text(2)}`;
	if (ran.text(2) !== test.err) return `expected on stderr:\n${test.err}got:\n${ran.text(2)}`;
	return code === test.code ? null : `expected exit code ${test.code}, got ${code}`;
}

if (!isMainThread) {
	const compiler = new WebAssembly.Module(readFileSync(join(root, 'website/static/compiler.wasm')));
	const library = Object.fromEntries(heliumFiles('std').map((file) => ['/helium/' + file, readFileSync(join(root, file))]));
	parentPort.on('message', (file) => {
		const lib = {};
		try {
			const directory = join(root, dirname(file), 'lib');
			for (const each of readdirSync(directory, { recursive: true })) {
				const path = join(directory, each);
				if (statSync(path).isFile()) lib['/home/lib/' + each] = readFileSync(path);
			}
		} catch (error) {
			if (error.code !== 'ENOENT') throw error;
		}
		let problem;
		try {
			problem = check(compiler, library, readTest(readFileSync(join(root, file), 'utf8')), lib);
		} catch (error) {
			problem = error.stack;
		}
		parentPort.postMessage({ file, problem });
	});
} else {
	const filter = process.argv[2] ?? '';
	const waiting = heliumFiles('tests').filter((file) => !file.includes('/lib/') && !file.includes('/dumps/') && file.includes(filter) && !SKIPPED.includes(file));
	const count = waiting.length;
	let failed = 0;
	let done = 0;
	for (let i = 0; i < Math.min(availableParallelism(), 8); i++) {
		const worker = new Worker(new URL(import.meta.url));
		const next = () => (waiting.length > 0 ? worker.postMessage(waiting.shift()) : worker.terminate());
		worker.on('message', ({ file, problem }) => {
			done++;
			if (problem !== null) {
				failed++;
				console.log(`FAIL ${file}\n    ${problem.trimEnd().replaceAll('\n', '\n    ')}`);
			}
			if (done === count) {
				console.log(`${count - failed} of ${count} tests passed, ${SKIPPED.length} that a browser can't run left out`);
				process.exitCode = failed > 0 ? 1 : 0;
			}
			next();
		});
		next();
	}
}
