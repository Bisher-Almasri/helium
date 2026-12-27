// Makes the playground's compiler, static/compiler.wasm. The compiler at ../build/helium compiles its own
// source, and then the playground turns that into WebAssembly.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { translate } from '../src/lib/playground/translate.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const helium = join(root, 'build/helium');
if (!existsSync(helium)) {
	console.error('Error: the playground needs the compiler; run ./bootstrap.sh first');
	process.exit(1);
}
const directory = mkdtempSync(join(tmpdir(), 'helium-'));
const program = join(directory, 'helium');
const { status } = spawnSync(helium, ['build', '--emit-ir', '-o', program, 'compiler/helium.he'], {
	cwd: root, env: { ...process.env, HELIUM_HOME: root }, stdio: 'inherit'
});
if (status !== 0) process.exit(1);
const wasm = translate(readFileSync(program + '.ll', 'utf8'));
rmSync(directory, { recursive: true });

const target = fileURLToPath(new URL('../static/', import.meta.url));
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'compiler.wasm'), wasm);
console.log(`compiler.wasm: ${Math.round(wasm.length / 1024)} KB`);
