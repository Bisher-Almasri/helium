import { run } from './system.js';
import { translate } from './translate.js';

/** Compiles a program that is in `files`. Returns the bytes of a WebAssembly module, or null if it has errors. */
export function build({ compiler, files, path, write }) {
	files.addDirectory('/build');
	const args = ['helium', 'build', '--emit-ir', '-o', '/build/program', path];
	const code = run({ module: compiler, args, files, env: { HELIUM_HOME: '/helium' }, write });
	return code === 0 ? translate(files.text('/build/program.ll')) : null;
}

/** Fixes the layout of a file. Returns whether that worked. */
export function format({ compiler, files, path, write }) {
	return run({ module: compiler, args: ['helium', 'fmt', path], files, env: { HELIUM_HOME: '/helium' }, write }) === 0;
}
