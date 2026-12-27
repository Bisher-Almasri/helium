// Compiles and runs one program. The page starts a new worker for each, and stops one by ending it.
import { build, format } from './build.js';
import { Files, run } from './system.js';

const std = import.meta.glob('../../../../std/**/*.he', { query: '?raw', import: 'default', eager: true });
const library = Object.fromEntries(Object.entries(std).map(([path, text]) => [path.replace('../../../../std/', '/helium/std/'), text]));

// Programs can print one letter at a time. Send what comes quickly after each other together.
let waiting = [];
let sent = 0;
let lastTime = 0;
function flush() {
	if (waiting.length === 0) return;
	const parts = [];
	for (let start = 0, end; start < waiting.length; start = end) {
		const { to } = waiting[start];
		let size = 0;
		for (end = start; end < waiting.length && waiting[end].to === to; end++) size += waiting[end].bytes.length;
		const bytes = new Uint8Array(size);
		let at = 0;
		for (const part of waiting.slice(start, end)) {
			bytes.set(part.bytes, at);
			at += part.bytes.length;
		}
		parts.push({ to, bytes });
	}
	postMessage({ type: 'output', parts });
	waiting = [];
}
function write(to, bytes) {
	waiting.push({ to, bytes });
	const now = performance.now();
	if (now - lastTime > 50) {
		lastTime = now;
		sent = 0;
	}
	if (++sent < 100 || waiting.length > 2000) flush();
}

// A program waits for input, but a worker can only wait for a request. The service worker answers this one once there is
// some input, and says every few seconds that there is none yet.
function reader(address) {
	return () => {
		flush();
		if (!address) return null;
		postMessage({ type: 'input' });
		for (let failures = 0; failures < 5; ) {
			const request = new XMLHttpRequest();
			request.open('POST', address, false);
			try {
				request.send();
			} catch {
				failures++;
				continue;
			}
			if (request.status !== 200 || !request.getResponseHeader('x-helium')) { failures++; continue; }
			const { text, isEnd } = JSON.parse(request.responseText);
			if (isEnd) return null;
			if (text !== undefined) return new TextEncoder().encode(text);
		}
		write(2, new TextEncoder().encode("(the playground can't read input in this browser)\n"));
		return null;
	};
}

onmessage = ({ data: { action, compiler, sources, path, args, input } }) => {
	try {
		const files = new Files(library);
		for (const [name, text] of Object.entries(sources)) files.add('/home/' + name, text);
		files.addDirectory('/tmp');
		files.current = '/home';
		if (action === 'format') {
			const worked = format({ compiler, files, path, write });
			flush();
			postMessage({ type: 'formatted', path, text: worked ? files.text(path) : null });
			return;
		}

		const wasm = build({ compiler, files, path, write });
		if (!wasm) {
			flush();
			postMessage({ type: 'done', code: null, made: [] });
			return;
		}
		const module = new WebAssembly.Module(wasm);
		postMessage({ type: 'running' });
		const before = new Map(files.all);
		const code = run({ module, args: ['./' + path.replace(/\.he$/, ''), ...args], files, env: { HOME: '/home' }, write, flush, read: reader(input) });
		flush();
		const made = [...files.all].filter(([name, content]) => name.startsWith('/home/') && content && before.get(name) !== content);
		postMessage({ type: 'done', code, made: made.map(([name]) => ({ path: name.slice(6), text: files.text(name) })) });
	} catch (error) {
		flush();
		postMessage({ type: 'broken', message: error.message });
	}
};
