// Makes the playground's compiler, static/compiler.wasm.
//
// This doesn't need clang or a compiler that was built before, so that it works wherever there is Node. It does what
// ../bootstrap.sh does, but as WebAssembly: the seed compiles the source, and the result compiles it again.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Files, run } from '../src/lib/playground/system.js';
import { translate } from '../src/lib/playground/translate.js';

const root = fileURLToPath(new URL('../..', import.meta.url));

async function readSeed() {
	const [version, expected] = readFileSync(join(root, 'seed.txt'), 'utf8').trim().split(/\s+/);
	const isRight = (bytes) => createHash('sha256').update(bytes).digest('hex') === expected;
	const local = join(root, `build/bootstrap/seed-${version}.ll`);
	if (existsSync(local)) {
		const bytes = readFileSync(local);
		if (isRight(bytes)) return bytes.toString();
	}
	const url = `https://github.com/Bisher-Almasri/helium/releases/download/${version}/helium.ll`;
	console.log(`downloading ${url}`);
	for (let tries = 1; ; tries++) {
		try {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`${url}: ${response.status}`);
			const bytes = Buffer.from(await response.arrayBuffer());
			if (!isRight(bytes)) throw new Error(`${url} has the wrong checksum`);
			return bytes.toString();
		} catch (error) {
			if (tries === 3) throw error;
		}
	}
}

const sources = {};
for (const directory of ['compiler', 'std']) {
	for (const file of readdirSync(join(root, directory), { recursive: true })) {
		if (file.endsWith('.he')) sources[`/helium/${directory}/${file}`] = readFileSync(join(root, directory, file));
	}
}

/** Compiles the compiler with another one, and returns its LLVM IR. */
function compile(wasm) {
	const files = new Files(sources, '/helium');
	const code = run({
		module: new WebAssembly.Module(wasm), files, env: { HELIUM_HOME: '.' },
		args: ['helium', 'build', '--emit-ir', '-o', 'helium', 'compiler/helium.he'],
		write: (_, bytes) => process.stderr.write(bytes)
	});
	if (code !== 0) throw new Error(`the compiler stopped with exit code ${code}`);
	return files.text('helium.ll');
}

const first = compile(translate(await readSeed()));
const second = compile(translate(first));
const wasm = translate(second);
if (compile(wasm) !== second) throw new Error("the compiler doesn't reproduce itself");

writeFileSync(fileURLToPath(new URL('../static/compiler.wasm', import.meta.url)), wasm);
console.log(`compiler.wasm: ${Math.round(wasm.length / 1024)} KB, sha256 of its IR: ${createHash('sha256').update(second).digest('hex')}`);
