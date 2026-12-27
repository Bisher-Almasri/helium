// What a Helium program needs from C and the system, for programs that run in a browser: files that are only in memory,
// text formatting, clocks and so on. There are no other processes.

const PAGE = 65536;
const MOST_MEMORY = 1024 * 1024 * 1024;
const FIRST_HANDLE = 16;

const ERRORS = {
	1: 'Operation not permitted', 2: 'No such file or directory', 9: 'Bad file descriptor', 12: 'Cannot allocate memory',
	13: 'Permission denied', 17: 'File exists', 20: 'Not a directory', 21: 'Is a directory', 22: 'Invalid argument',
	25: 'Inappropriate ioctl for device', 38: 'Function not implemented', 39: 'Directory not empty'
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class Exit {
	constructor(code) { this.code = code; }
}

/** Files and directories, by their full path. A directory is null, and a file has its bytes. */
export class Files {
	constructor(files = {}, current = '/') {
		this.current = current;
		this.all = new Map([['/', null]]);
		for (const [path, content] of Object.entries(files)) this.add(path, content);
		this.addDirectory(current);
	}
	add(path, content) {
		path = this.full(path);
		this.addDirectory(path.slice(0, path.lastIndexOf('/')) || '/');
		this.all.set(path, typeof content === 'string' ? encoder.encode(content) : content);
	}
	addDirectory(path) {
		for (let end = 1; end <= path.length; end++) {
			if ((end === path.length || path[end] === '/') && !this.all.has(path.slice(0, end))) this.all.set(path.slice(0, end), null);
		}
	}
	full(path) {
		const parts = [];
		for (const part of (path[0] === '/' ? path : `${this.current}/${path}`).split('/')) {
			if (part === '..') parts.pop();
			else if (part !== '' && part !== '.') parts.push(part);
		}
		return '/' + parts.join('/');
	}
	/** The full path of something that exists, or the number of an error */
	find(path) {
		if (path === '') return 2;
		const full = this.full(path);
		if (!this.all.has(full)) return this.missing(full);
		if (this.all.get(full) !== null && /\/\.?$/.test(path)) return 20;
		return full;
	}
	missing(full) {
		let parent = full;
		do parent = parent.slice(0, parent.lastIndexOf('/')) || '/';
		while (!this.all.has(parent));
		return this.all.get(parent) === null ? 2 : 20;
	}
	/** The full path of something that can be made, or the number of an error */
	place(path) {
		if (path === '') return 2;
		const full = this.full(path);
		const parent = full.slice(0, full.lastIndexOf('/')) || '/';
		if (this.all.get(parent) !== null) return this.all.has(parent) ? 20 : 2;
		return full;
	}
	names(directory) {
		const start = directory === '/' ? '/' : directory + '/';
		return [...this.all.keys()].filter((path) => path !== '/' && path.startsWith(start) && !path.slice(start.length).includes('/')).map((path) => path.slice(start.length));
	}
	text(path) {
		const bytes = this.all.get(this.full(path));
		return bytes ? decoder.decode(bytes) : null;
	}
}

// --- Numbers ---

// The digits of a positive number times a power of ten, rounded like C does: to the closest, or to an even one
function digitsOf(x, power) {
	const view = new DataView(new ArrayBuffer(8));
	view.setFloat64(0, x);
	const bits = view.getBigUint64(0);
	const exponent = Number((bits >> 52n) & 2047n);
	let top = bits & 0xfffffffffffffn;
	if (exponent > 0) top |= 0x10000000000000n;
	const shift = (exponent || 1) - 1075;
	let bottom = 1n;
	if (shift > 0) top <<= BigInt(shift);
	else bottom <<= BigInt(-shift);
	if (power > 0) top *= 10n ** BigInt(power);
	else bottom *= 10n ** BigInt(-power);
	const whole = top / bottom;
	const twice = (top % bottom) * 2n;
	return twice > bottom || (twice === bottom && whole % 2n === 1n) ? whole + 1n : whole;
}

function formatFloat(x, kind, precision) {
	if (Number.isNaN(x)) return 'nan';
	const sign = x < 0 || Object.is(x, -0) ? '-' : '';
	x = Math.abs(x);
	if (x === Infinity) return sign + 'inf';
	if (kind === 'f') {
		const digits = digitsOf(x, precision).toString().padStart(precision + 1, '0');
		return sign + (precision === 0 ? digits : `${digits.slice(0, -precision)}.${digits.slice(-precision)}`);
	}

	const count = kind === 'e' ? precision + 1 : precision || 1;
	let exponent = 0;
	let digits = '0'.repeat(count);
	if (x !== 0) {
		exponent = Number(x.toExponential(0).split('e')[1]);
		// That may be one too high, since it was rounded.
		if (digitsOf(x, count - 1 - exponent).toString().length < count) exponent--;
		digits = digitsOf(x, count - 1 - exponent).toString();
		if (digits.length > count) { digits = digits.slice(0, count); exponent++; }
	}
	const trim = (text) => (kind === 'g' && text.includes('.') ? text.replace(/\.?0+$/, '') : text);
	if (kind === 'e' || exponent < -4 || exponent >= count) {
		const start = trim(count > 1 ? `${digits[0]}.${digits.slice(1)}` : digits);
		return `${sign}${start}e${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
	}
	if (exponent < 0) return sign + trim('0.' + '0'.repeat(-exponent - 1) + digits);
	return sign + trim(exponent + 1 < count ? `${digits.slice(0, exponent + 1)}.${digits.slice(exponent + 1)}` : digits);
}

// --- The system ---

/**
 * Runs a program, and returns its exit code. `options` has:
 *     module       the compiled WebAssembly
 *     args         the arguments, starting with the program's name
 *     files        the Files it can use
 *     env          environment variables
 *     write        called with 1 for stdout or 2 for stderr, and some bytes
 *     flush        called when the program may be busy for a while
 *     read         returns some bytes of input, or null at the end of it
 */
export function run({ module, args, files, env = {}, write, flush = () => {}, read = () => null }) {
	let bytes, view;
	let exports;
	const refresh = () => {
		bytes = new Uint8Array(exports.memory.buffer);
		view = new DataView(exports.memory.buffer);
	};
	const variables = new Map(Object.entries(env));
	const handles = new Map();
	let nextHandle = FIRST_HANDLE;

	// --- Memory ---

	const grow = (size) => {
		const start = exports.memory.buffer.byteLength;
		try {
			exports.memory.grow(Math.ceil(size / PAGE));
		} catch {
			return 0;
		}
		refresh();
		return start;
	};
	const free = new Map(); // by size
	const sizes = new Map();
	let next = 0;
	let end = 0;
	const allocate = (wanted) => {
		const size = Math.max(16, 2 ** Math.ceil(Math.log2(wanted || 1)));
		let address = free.get(size)?.pop();
		if (!address) {
			if (next + size > end) {
				const more = Math.max(size, 1024 * 1024);
				next = grow(more);
				if (next === 0) { end = 0; return fail(12, 0); }
				end = next + more;
			}
			address = next;
			next += size;
		}
		sizes.set(address, size);
		return address;
	};
	const release = (address) => {
		if (address === 0) return;
		const size = sizes.get(address);
		if (!free.has(size)) free.set(size, []);
		free.get(size).push(address);
	};

	const length = (address) => bytes.indexOf(0, address) - address;
	const text = (address) => decoder.decode(bytes.subarray(address, address + length(address)));
	const place = (address, value) => {
		const encoded = encoder.encode(value);
		bytes.set(encoded, address);
		bytes[address + encoded.length] = 0;
		return address;
	};
	const copy = (value) => {
		const address = allocate(encoder.encode(value).length + 1);
		return address && place(address, value);
	};
	const fail = (error, result) => {
		view.setInt32(exports.errno.value, error, true);
		return result;
	};
	const kept = new Map(); // texts that belong to the system
	const keep = (key, value) => {
		if (kept.has(key)) release(kept.get(key));
		kept.set(key, copy(value));
		return kept.get(key);
	};

	// --- Input and output ---

	let input = new Uint8Array(0);
	let inputAt = 0;
	let isAtEnd = false;
	const hasInput = () => {
		while (inputAt === input.length) {
			if (isAtEnd) return false;
			input = read();
			inputAt = 0;
			if (input === null) {
				input = new Uint8Array(0);
				isAtEnd = true;
			}
		}
		return true;
	};
	const readInput = (address, size) => {
		if (size === 0 || !hasInput()) return 0;
		const some = input.subarray(inputAt, inputAt + size);
		bytes.set(some, address);
		inputAt += some.length;
		return some.length;
	};
	const send = (to, address, size) => { if (size > 0) write(to, bytes.slice(address, address + size)); };

	const format = (address, list) => {
		const out = [];
		const add = (more) => { for (const byte of more) out.push(byte); };
		const number = () => { const value = view.getBigInt64(list, true); list += 8; return value; };
		const float = () => { const value = view.getFloat64(list, true); list += 8; return value; };
		for (let i = address; bytes[i] !== 0; i++) {
			if (bytes[i] !== 37) { out.push(bytes[i]); continue; }
			const [all, flags, width, precision, long, kind] = decoder.decode(bytes.subarray(i + 1, i + 32)).match(/^([-+ 0#]*)(\*|\d*)(?:\.(\*|\d*))?(hh|h|ll|l|z)?([a-zA-Z%])/);
			i += all.length;
			if (kind === '%') { out.push(37); continue; }
			const wide = width === '*' ? Number(number()) : Number(width);
			let digits = precision === '*' ? Number(number()) : precision === undefined ? -1 : Number(precision);
			let content;
			if (kind === 's') {
				const from = Number(number());
				let size = 0;
				while (size !== digits && bytes[from + size] !== 0) size++;
				content = bytes.slice(from, from + size);
			} else if (kind === 'c') content = [Number(number()) & 255];
			else {
				let shown;
				if ('di'.includes(kind)) {
					const value = BigInt.asIntN(long?.startsWith('l') || long === 'z' ? 64 : 32, number());
					shown = value.toString();
				} else if ('uxXo'.includes(kind)) {
					const value = BigInt.asUintN(long?.startsWith('l') || long === 'z' ? 64 : 32, number());
					shown = value.toString({ u: 10, x: 16, X: 16, o: 8 }[kind]);
					if (kind === 'X') shown = shown.toUpperCase();
				} else if (kind === 'p') shown = '0x' + number().toString(16);
				else if ('feg'.includes(kind)) shown = formatFloat(float(), kind, digits < 0 ? 6 : digits);
				else throw new Error(`printf can't do %${kind} here`);
				if (flags.includes('+') && shown[0] !== '-') shown = '+' + shown;
				if (flags.includes('0') && !flags.includes('-')) {
					const sign = /^[-+]/.test(shown) ? shown[0] : '';
					shown = sign + shown.slice(sign.length).padStart(wide - sign.length, '0');
				}
				content = encoder.encode(shown);
			}
			const space = new Array(Math.max(0, wide - content.length)).fill(32);
			if (!flags.includes('-')) add(space);
			add(content);
			if (flags.includes('-')) add(space);
		}
		return new Uint8Array(out);
	};

	const open = (path, mode) => {
		if (mode[0] === 'r') {
			const full = files.find(path);
			if (typeof full === 'number') return fail(full, 0);
			handles.set(++nextHandle, { full, at: 0, writes: mode.includes('+') });
			return nextHandle;
		}
		const full = files.place(path);
		if (typeof full === 'number') return fail(full, 0);
		if (files.all.get(full) === null) return fail(21, 0);
		if (path.endsWith('/')) return fail(21, 0);
		if (mode[0] === 'w' || !files.all.has(full)) files.all.set(full, new Uint8Array(0));
		handles.set(++nextHandle, { full, at: files.all.get(full).length, writes: true });
		return nextHandle;
	};

	const atExit = [];
	const now = () => performance.timeOrigin + performance.now();
	const noProcesses = () => fail(38, -1);

	const functions = {
		exit(code) { throw new Exit(code & 255); },
		_exit(code) { throw new Exit(code & 255); },
		abort() { throw new Exit(134); },

		mmap(_address, size, _protection, flags) {
			if (flags !== 4162 && flags !== 16418) return fail(22, -1);
			return (size <= MOST_MEMORY && grow(size)) || fail(12, -1);
		},
		malloc: allocate,
		calloc(count, size) {
			const address = allocate(count * size);
			if (address) bytes.fill(0, address, address + count * size);
			return address;
		},
		realloc(old, size) {
			const had = sizes.get(old) ?? 0;
			if (old !== 0 && had >= size) return old;
			const address = allocate(size);
			if (address && old !== 0) {
				bytes.copyWithin(address, old, old + had);
				release(old);
			}
			return address;
		},
		free: release,

		printf(pattern, list) {
			const out = format(pattern, list);
			if (out.length > 0) write(1, out);
			return out.length;
		},
		dprintf(to, pattern, list) {
			const out = format(pattern, list);
			if (out.length > 0) write(to, out);
			return out.length;
		},
		snprintf(target, size, pattern, list) {
			const out = format(pattern, list);
			if (size > 0) {
				const some = out.subarray(0, size - 1);
				bytes.set(some, target);
				bytes[target + some.length] = 0;
			}
			return out.length;
		},
		puts(address) { send(1, address, length(address)); write(1, new Uint8Array([10])); return 1; },
		putchar(c) { write(1, new Uint8Array([c])); return c & 255; },
		perror(address) {
			const reason = ERRORS[view.getInt32(exports.errno.value, true)] ?? 'Unknown error';
			write(2, encoder.encode(`${text(address)}: ${reason}\n`));
		},
		getchar() { return hasInput() ? input[inputAt++] : -1; },
		write(to, address, size) {
			if (to !== 1 && to !== 2) return fail(9, -1);
			send(to, address, size);
			return size;
		},
		read(from, address, size) { return from === 0 ? readInput(address, size) : fail(9, -1); },
		poll() { return 0; },
		isatty() { return fail(25, 0); },

		strerror(error) { return keep('error', ERRORS[error] ?? `Unknown error: ${error}`); },
		strtod(address, end) {
			const start = decoder.decode(bytes.subarray(address, address + length(address)));
			const found = start.match(/^\s*([-+]?)(?:(\d+\.?\d*(?:e[-+]?\d+)?|\.\d+(?:e[-+]?\d+)?)|(inf(?:inity)?)|(nan))/i);
			if (end !== 0) view.setBigInt64(end, BigInt(address + (found?.[0].length ?? 0)), true);
			if (!found) return 0;
			const value = found[2] ? Number(found[2]) : found[3] ? Infinity : NaN;
			return found[1] === '-' ? -value : value;
		},

		fopen(path, mode) { return open(text(path), text(mode)); },
		fclose(handle) { return handles.delete(handle) ? 0 : fail(9, -1); },
		fread(address, size, count, handle) {
			const file = handles.get(handle);
			const content = files.all.get(file.full);
			if (!content) { // a directory
				file.failed = true;
				return fail(21, 0);
			}
			const some = content.subarray(file.at, file.at + size * count);
			bytes.set(some, address);
			file.at += some.length;
			return Math.floor(some.length / size);
		},
		fwrite(address, size, count, handle) {
			const file = handles.get(handle);
			if (!file.writes) { file.failed = true; return fail(9, 0); }
			const old = files.all.get(file.full);
			const after = new Uint8Array(Math.max(old.length, file.at + size * count));
			after.set(old);
			after.set(bytes.subarray(address, address + size * count), file.at);
			files.all.set(file.full, after);
			file.at += size * count;
			return count;
		},
		ferror(handle) { return handles.get(handle)?.failed ? 1 : 0; },
		fflush() { return 0; },
		fseek(handle, offset, from) {
			const file = handles.get(handle);
			const at = offset + [0, file.at, files.all.get(file.full)?.length ?? 0][from];
			if (!(at >= 0)) return fail(22, -1);
			file.at = at;
			return 0;
		},
		ftell(handle) { return handles.get(handle).at; },
		access(path) {
			const full = files.find(text(path));
			return typeof full === 'number' ? fail(full, -1) : 0;
		},
		mkdir(path) {
			const full = files.place(text(path));
			if (typeof full === 'number') return fail(full, -1);
			if (files.all.has(full)) return fail(17, -1);
			files.all.set(full, null);
			return 0;
		},
		rmdir(path) {
			const full = files.find(text(path));
			if (typeof full === 'number') return fail(full, -1);
			if (files.all.get(full) !== null) return fail(20, -1);
			if (files.names(full).length > 0) return fail(39, -1);
			files.all.delete(full);
			return 0;
		},
		unlink(path) {
			const full = files.find(text(path));
			if (typeof full === 'number') return fail(full, -1);
			if (files.all.get(full) === null) return fail(1, -1);
			files.all.delete(full);
			return 0;
		},
		rename(from, to) {
			const old = files.find(text(from));
			if (typeof old === 'number') return fail(old, -1);
			const full = files.place(text(to));
			if (typeof full === 'number') return fail(full, -1);
			if (full === old) return 0;
			if (full.startsWith(old + '/')) return fail(22, -1);
			if (files.all.has(full)) {
				const isDirectory = files.all.get(full) === null;
				if (isDirectory !== (files.all.get(old) === null)) return fail(isDirectory ? 21 : 20, -1);
				if (isDirectory && files.names(full).length > 0) return fail(39, -1);
			}
			for (const [path, content] of [...files.all]) {
				if (path !== old && !path.startsWith(old + '/')) continue;
				files.all.delete(path);
				files.all.set(full + path.slice(old.length), content);
			}
			return 0;
		},
		readlink(path) {
			const full = files.find(text(path));
			return fail(typeof full === 'number' ? full : 22, -1);
		},
		realpath(path, target) {
			const full = files.find(text(path));
			if (typeof full === 'number') return fail(full, 0);
			return target === 0 ? copy(full) : place(target, full);
		},
		opendir(path) {
			const full = files.find(text(path));
			if (typeof full === 'number') return fail(full, 0);
			if (files.all.get(full) !== null) return fail(20, 0);
			handles.set(++nextHandle, { names: ['.', '..', ...files.names(full)], entry: allocate(2048) });
			return nextHandle;
		},
		readdir(handle) {
			const { names, entry } = handles.get(handle);
			if (names.length === 0) return 0;
			place(entry + 19, names.shift()); // where Linux has it
			return entry;
		},
		closedir(handle) {
			release(handles.get(handle).entry);
			handles.delete(handle);
			return 0;
		},
		getcwd(target, size) {
			if (target === 0) return copy(files.current);
			return encoder.encode(files.current).length < size ? place(target, files.current) : fail(22, 0);
		},
		chdir(path) {
			const full = files.find(text(path));
			if (typeof full === 'number') return fail(full, -1);
			if (files.all.get(full) !== null) return fail(20, -1);
			files.current = full;
			return 0;
		},

		getenv(name) {
			const key = text(name);
			return variables.has(key) ? keep('env ' + key, variables.get(key)) : 0;
		},
		setenv(name, value, overwrite) {
			const key = text(name);
			if (key === '' || key.includes('=')) return fail(22, -1);
			if (overwrite || !variables.has(key)) variables.set(key, text(value));
			return 0;
		},
		unsetenv(name) {
			const key = text(name);
			if (key === '' || key.includes('=')) return fail(22, -1);
			variables.delete(key);
			return 0;
		},
		getpid() { return 1; },
		uname(address) {
			['Linux', 'browser', '1.0', '1.0', 'wasm32'].forEach((field, i) => place(address + i * 65, field));
			return 0;
		},
		system: noProcesses,
		popen() { return fail(38, 0); },
		pclose: noProcesses,
		getentropy(address, size) {
			const random = crypto.getRandomValues(new Uint8Array(size));
			bytes.set(random, address);
			return 0;
		},
		clock_gettime(clock, address) {
			flush();
			const time = clock === 0 ? now() : performance.now();
			view.setBigInt64(address, BigInt(Math.floor(time / 1000)), true);
			view.setBigInt64(address + 8, BigInt(Math.floor((time % 1000) * 1e6)), true);
			return 0;
		},
		nanosleep(time, left) {
			const wait = Number(view.getBigInt64(time, true)) * 1000 + Number(view.getBigInt64(time + 8, true)) / 1e6;
			// A worker can't wait without shared memory, which needs headers that GitHub Pages doesn't send.
			flush();
			const until = performance.now() + wait;
			while (performance.now() < until);
			if (left !== 0) bytes.fill(0, left, left + 16);
			return 0;
		},

		qsort(address, count, size, compare) {
			const compared = exports.table.get(compare);
			const old = allocate(count * size);
			bytes.copyWithin(old, address, address + count * size);
			const at = (i) => BigInt(old + i * size);
			const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => compared(at(a), at(b)));
			order.forEach((from, to) => bytes.copyWithin(address + to * size, old + from * size, old + (from + 1) * size));
			release(old);
		},
		atexit(f) { atExit.push(f); return 0; },
		atoi(address) { return parseInt(text(address), 10) | 0; },
		abs: (x) => (x === -2147483648 ? x : Math.abs(x)),
		toupper: (c) => (c >= 97 && c <= 122 ? c - 32 : c),
		tolower: (c) => (c >= 65 && c <= 90 ? c + 32 : c),
		fmod: (a, b) => a % b,
		fabs: Math.abs,
		round: (x) => (Number.isInteger(x) || !Number.isFinite(x) ? x : Math.sign(x) * Math.floor(Math.abs(x)) + (Math.abs(x) % 1 >= 0.5 ? Math.sign(x) : Math.sign(x) * 0)),
		pow: (a, b) => (a === 1 || (a === -1 && Math.abs(b) === Infinity) ? 1 : a ** b)
	};
	for (const name of ['sqrt', 'exp', 'log', 'log2', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'floor', 'ceil', 'cbrt', 'hypot', 'sinh', 'cosh', 'tanh', 'trunc']) {
		functions[name] = Math[name];
	}

	// Numbers with 64 bits are BigInts in JavaScript. Everything above only has to do with small ones.
	const results = JSON.parse(decoder.decode(WebAssembly.Module.customSections(module, 'results')[0]));
	const imports = {};
	for (const [name, result] of Object.entries(results)) {
		const f = Object.hasOwn(functions, name) ? functions[name] : null;
		imports[name] = (...values) => {
			if (!f) {
				write(2, encoder.encode(`error: the playground doesn't have the C function \`${name}\`\n`));
				throw new Exit(127);
			}
			const made = f(...values.map((value) => (typeof value === 'bigint' ? Number(value) : value)));
			return result === 'i64' || result === 'ptr' ? BigInt(made) : made;
		};
	}

	exports = new WebAssembly.Instance(module, { c: imports }).exports;
	refresh();
	try {
		const list = allocate((args.length + 1) * 8);
		args.forEach((arg, i) => view.setBigInt64(list + i * 8, BigInt(copy(arg)), true));
		view.setBigInt64(list + args.length * 8, 0n, true);
		let code;
		try {
			code = exports.main(args.length, BigInt(list)) & 255;
		} catch (error) {
			if (!(error instanceof Exit)) throw error;
			code = error.code;
		}
		while (atExit.length > 0) exports.table.get(atExit.pop())();
		return code;
	} catch (error) {
		if (error instanceof Exit) return error.code;
		const isTooDeep = error instanceof RangeError || /out of bounds/.test(error.message);
		if (!isTooDeep && !(error instanceof WebAssembly.RuntimeError)) throw error;
		write(2, encoder.encode(isTooDeep ? 'error: the program ran out of stack, probably from endless recursion\n' : `error: ${error.message}\n`));
		return 139;
	}
}
