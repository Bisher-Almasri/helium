// Turns the LLVM IR that the Helium compiler makes into WebAssembly. It only knows the part of LLVM IR that the compiler
// uses, and throws an error for anything else.
//
// Memory looks the same as in a native program: pointers have 64 bits, although only 32 are used. A struct that isn't
// in memory becomes one WebAssembly value for each of its parts.
//
// The garbage collector looks for pointers in memory, but WebAssembly hides its own variables from it. So every
// function has a frame in memory. Local variables that may contain pointers live there, and so does a copy of each
// other pointer that is still needed after a call.

const I32 = 0x7f, I64 = 0x7e, F64 = 0x7c, VOID = 0x40;
const PAGE = 65536;
const STACK_START = 1024; // so that no address is close to null
const STACK_END = STACK_START + 16 * 1024 * 1024;

// Functions of C that are simpler or faster here than in JavaScript. Those that a program declares are added to it.
const PRELUDE = `
@errno = global i32 0
define ptr @__errno_location() {
entry:
  ret ptr @errno
}
define ptr @dlopen(ptr %name, i32 %mode) {
entry:
  ret ptr null
}
define ptr @dlsym(ptr %library, ptr %name) {
entry:
  ret ptr @__errno_location
}
define i64 @strlen(ptr %text) {
entry:
  br label %next
next:
  %i = phi i64 [ 0, %entry ], [ %more, %next ]
  %address = getelementptr i8, ptr %text, i64 %i
  %c = load i8, ptr %address
  %more = add i64 %i, 1
  %is_end = icmp eq i8 %c, 0
  br i1 %is_end, label %end, label %next
end:
  ret i64 %i
}
define i64 @strnlen(ptr %text, i64 %most) {
entry:
  br label %next
next:
  %i = phi i64 [ 0, %entry ], [ %more, %look ]
  %is_all = icmp uge i64 %i, %most
  br i1 %is_all, label %end, label %look
look:
  %address = getelementptr i8, ptr %text, i64 %i
  %c = load i8, ptr %address
  %more = add i64 %i, 1
  %is_end = icmp eq i8 %c, 0
  br i1 %is_end, label %end, label %next
end:
  ret i64 %i
}
define i32 @memcmp(ptr %a, ptr %b, i64 %size) {
entry:
  br label %next
next:
  %i = phi i64 [ 0, %entry ], [ %more, %look ]
  %is_all = icmp uge i64 %i, %size
  br i1 %is_all, label %same, label %look
look:
  %a_address = getelementptr i8, ptr %a, i64 %i
  %b_address = getelementptr i8, ptr %b, i64 %i
  %x = load i8, ptr %a_address
  %y = load i8, ptr %b_address
  %more = add i64 %i, 1
  %is_same = icmp eq i8 %x, %y
  br i1 %is_same, label %next, label %other
other:
  %x_int = zext i8 %x to i32
  %y_int = zext i8 %y to i32
  %difference = sub i32 %x_int, %y_int
  ret i32 %difference
same:
  ret i32 0
}
define i1 @multiply_overflows(i64 %a, i64 %b, i64 %result) {
entry:
  %a_low = trunc i64 %a to i32
  %b_low = trunc i64 %b to i32
  %a_back = sext i32 %a_low to i64
  %b_back = sext i32 %b_low to i64
  %a_is_small = icmp eq i64 %a, %a_back
  %b_is_small = icmp eq i64 %b, %b_back
  %are_small = and i1 %a_is_small, %b_is_small
  br i1 %are_small, label %fits, label %large
large:
  %is_zero = icmp eq i64 %a, 0
  br i1 %is_zero, label %fits, label %negative
negative:
  %is_minus_one = icmp eq i64 %a, -1
  %is_lowest = icmp eq i64 %b, -9223372036854775808
  br i1 %is_minus_one, label %minus, label %divide
minus:
  ret i1 %is_lowest
divide:
  %back = sdiv i64 %result, %a
  %differs = icmp ne i64 %back, %b
  ret i1 %differs
fits:
  ret i1 false
}
`;

// --- Reading ---

const TOKEN = /\s*([%@](?:"[^"]*"|[\w.$-]+)|c?"[^"]*"|-?(?:0x[\dA-Fa-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)|[A-Za-z_][\w.]*|\.\.\.|[^\s])/y;
const LABEL = /^("[^"]*"|[\w.$-]+):/;
const CALLEE = /([@%](?:"[^"]*"|[\w.$-]+))\(/;

function tokenize(line) {
	const tokens = [];
	TOKEN.lastIndex = 0;
	for (let found; (found = TOKEN.exec(line)); ) {
		if (found[1] === ';') break;
		if (found[1] === 'signext' || found[1] === 'zeroext') continue; // how C passes small numbers
		tokens.push(found[1]);
	}
	return tokens;
}

const unquote = (name) => (name[1] === '"' ? name[0] + name.slice(2, -1) : name);

class Line {
	constructor(text) {
		this.text = text;
		this.tokens = tokenize(text);
		this.at = 0;
	}
	get next() { return this.tokens[this.at]; }
	take() { return this.tokens[this.at++]; }
	skip(token) {
		if (this.tokens[this.at] !== token) return false;
		this.at++;
		return true;
	}
	expect(token) { if (!this.skip(token)) this.fail(); }
	fail() { throw new Error(`can't translate this LLVM IR: ${this.text.trim()}`); }
}

// --- Types ---

const scalar = (name, size, wasm) => {
	const type = { name, size, align: size, wasm };
	type.leaves = [{ type, offset: 0 }];
	return type;
};
const NUMBERS = {
	i1: scalar('i1', 1, I32), i8: scalar('i8', 1, I32), i32: scalar('i32', 4, I32), i64: scalar('i64', 8, I64),
	ptr: scalar('ptr', 8, I64), double: scalar('double', 8, F64),
	void: { name: 'void', size: 0, align: 1, leaves: [] }
};
const { i1, i8, i32, i64, ptr } = NUMBERS;
const align = (offset, to) => Math.ceil(offset / to) * to;
const moved = (type, offset) => type.leaves.map((leaf) => ({ type: leaf.type, offset: leaf.offset + offset }));

function structOf(fields) {
	const type = { name: 'struct', fields, offsets: [], first: [], size: 0, align: 1, leaves: [] };
	for (const field of fields) {
		const offset = align(type.size, field.align);
		type.offsets.push(offset);
		type.first.push(type.leaves.length);
		type.leaves.push(...moved(field, offset));
		type.size = offset + field.size;
		type.align = Math.max(type.align, field.align);
		type.mayPoint ||= mayPoint(field);
	}
	type.size = align(type.size, type.align);
	return type;
}

function arrayOf(count, item) {
	const type = { name: 'array', count, item, size: count * item.size, align: item.align, leaves: [], mayPoint: true };
	for (let i = 0; i < count; i++) type.leaves.push(...moved(item, i * item.size));
	return type;
}

// Whether there can be a pointer in it. The values of an enum are an array of i64, whatever they really are.
const mayPoint = (type) => type === ptr || type.mayPoint === true;

// --- Writing ---

function unsigned(out, value) {
	while (value > 127) {
		out.push((value & 127) | 128);
		value = Math.floor(value / 128);
	}
	out.push(value);
}

function signed(out, value) {
	if (typeof value === 'number' && (value | 0) === value) {
		while (value < -64 || value > 63) {
			out.push((value & 127) | 128);
			value >>= 7;
		}
		out.push(value & 127);
		return;
	}
	value = BigInt.asIntN(64, BigInt(value));
	while (value < -64n || value > 63n) {
		out.push(Number(value & 127n) | 128);
		value >>= 7n;
	}
	out.push(Number(value & 127n));
}

const append = (out, more) => { for (let i = 0; i < more.length; i++) out.push(more[i]); };
const utf8 = (text) => new TextEncoder().encode(text);
function name(out, text) {
	const bytes = utf8(text);
	unsigned(out, bytes.length);
	append(out, bytes);
}

// --- Values ---
//
// A value is a list of leaves, one for each WebAssembly value. A leaf is one of:
//     { constant, wasm }     a number
//     { base, offset }       an address: another leaf, or null for the function's frame, and how far from it
//     { wasm, block, ... }   what an instruction made, which is kept in a WebAssembly variable

const constant = (value, wasm) => ({ constant: value, wasm });
const zeros = (type) => type.leaves.map((leaf) => constant(0, leaf.type.wasm));

class Module {
	constructor(ir) {
		this.types = new Map();     // the text of each named type, or the type once it was needed
		this.functions = new Map(); // { name, index, params, result, lines, signature }
		this.globals = new Map();   // addresses
		this.signatures = new Map();
		this.table = new Map();     // the functions that something points to
		this.read(ir);
	}

	read(ir) {
		const globals = [];
		const imports = [];
		const defined = [];
		const wanted = new Set();

		const scan = (text, visit) => {
			let body = null;
			for (const line of text.split('\n')) {
				if (body) {
					if (line === '}') body = null;
					else if (line !== '') body.push(line);
				} else if (line.startsWith('define ')) {
					body = [];
					visit(line, body);
				} else if (line !== '' && line[0] !== ';') visit(line, null);
			}
		};

		const prelude = new Map();
		scan(PRELUDE, (line, body) => prelude.set(unquote(line.match(/@[\w.]+/)[0]), { line, body }));
		const add = (key) => {
			if (wanted.has(key)) return;
			wanted.add(key);
			const { line, body } = prelude.get(key);
			if (body) defined.push({ line, body });
			else globals.push(line);
		};
		add('@errno');

		const later = [];
		scan(ir, (line, body) => {
			if (body) defined.push({ line, body });
			else if (line[0] === '%') {
				const [, key, text] = line.match(/^(%(?:"[^"]*"|[\w.$-]+)) = type (.*)$/);
				this.types.set(unquote(key), text);
			} else if (line[0] === '@') globals.push(line);
			else if (line.startsWith('declare ')) later.push(line);
			else throw new Error(`can't translate this LLVM IR: ${line}`);
		});
		for (const line of later) {
			const key = unquote(line.match(CALLEE)[1]);
			if (key === '@llvm.smul.with.overflow.i64') add('@multiply_overflows');
			if (key === '@dlsym') add('@__errno_location');
			if (key.startsWith('@llvm.')) continue;
			if (prelude.has(key)) add(key);
			else imports.push({ line, body: null });
		}

		// LLVM has an instruction for this, but WebAssembly doesn't.
		if (/ = frem /.test(ir) && !/^declare double @fmod\(/m.test(ir)) imports.push({ line: 'declare double @fmod(double, double)', body: null });

		for (const { line, body } of [...imports, ...defined]) {
			const f = this.header(line);
			f.lines = body;
			f.index = this.functions.size;
			this.functions.set(f.name, f);
		}
		this.imports = imports.length;
		this.findCollecting();
		this.readGlobals(globals);
	}

	header(line) {
		const at = new Line(line);
		at.take();
		while (['internal', 'private', 'external', 'dso_local'].includes(at.next)) at.take();
		const result = this.type(at);
		const f = { name: unquote(at.take()), result, params: [], names: [], variadic: false };
		at.expect('(');
		while (!at.skip(')')) {
			if (at.skip('...')) f.variadic = true;
			else {
				f.params.push(this.type(at));
				if (at.next?.[0] === '%') f.names.push(unquote(at.take()));
			}
			at.skip(',');
		}
		f.signature = this.signature(f.variadic ? [...f.params, ptr] : f.params, result);
		return f;
	}

	// Finds which functions may collect garbage. Pointers only have to be in memory while one of those runs.
	findCollecting() {
		const callers = new Map();
		const found = ['@helium_collect'];
		for (const f of this.functions.values()) {
			for (const line of f.lines ?? []) {
				if (!line.includes('call ') || line.includes('call void asm')) continue;
				const callee = unquote(line.match(CALLEE)[1]);
				if (callee[0] === '%') found.push(f.name);
				else if (callers.has(callee)) callers.get(callee).push(f.name);
				else callers.set(callee, [f.name]);
			}
		}
		this.collecting = new Set();
		while (found.length > 0) {
			const f = found.pop();
			if (this.collecting.has(f)) continue;
			this.collecting.add(f);
			found.push(...(callers.get(f) ?? []));
		}
	}

	readGlobals(lines) {
		let end = STACK_END;
		const all = lines.map((line) => {
			const at = new Line(line);
			const key = unquote(at.take());
			at.expect('=');
			while (at.next !== 'global' && at.next !== 'constant') if (!at.take()) at.fail();
			at.take();
			const type = this.type(at);
			const address = align(end, 16);
			this.globals.set(key, address);
			end = address + type.size;
			return { at, type, address };
		});
		this.data = new Uint8Array(end - STACK_END);
		const view = new DataView(this.data.buffer);
		for (const { at, type, address } of all) {
			const start = address - STACK_END;
			if (at.next === 'zeroinitializer' || at.next === undefined) continue;
			if (at.next.startsWith('c"')) {
				this.data.set(textBytes(at.take()), start);
				continue;
			}
			this.value(at, type).forEach((leaf, i) => {
				const { type: part, offset } = type.leaves[i];
				if (part.wasm === F64) view.setFloat64(start + offset, leaf.constant, true);
				else if (part.size === 8) view.setBigInt64(start + offset, BigInt.asIntN(64, BigInt(leaf.constant)), true);
				else if (part.size === 4) view.setInt32(start + offset, leaf.constant, true);
				else view.setUint8(start + offset, leaf.constant);
			});
		}
		this.end = end;
	}

	type(at) {
		const token = at.take();
		if (Object.hasOwn(NUMBERS, token)) return NUMBERS[token];
		if (token?.[0] === '%') {
			const key = unquote(token);
			let type = this.types.get(key);
			if (typeof type === 'string') this.types.set(key, (type = this.type(new Line(type))));
			return type ?? at.fail();
		}
		if (token === '{') {
			const fields = [];
			while (!at.skip('}')) {
				fields.push(this.type(at));
				at.skip(',');
			}
			return structOf(fields);
		}
		if (token === '[') {
			const count = Number(at.take());
			at.expect('x');
			const item = this.type(at);
			at.expect(']');
			return arrayOf(count, item);
		}
		at.fail();
	}

	signature(params, result) {
		const flat = (types) => types.flatMap((type) => type.leaves.map((leaf) => leaf.type.wasm));
		const key = [flat(params), flat([result])];
		const text = JSON.stringify(key);
		if (!this.signatures.has(text)) this.signatures.set(text, { index: this.signatures.size, key });
		return this.signatures.get(text).index;
	}

	// The number that a pointer to a function is
	pointerTo(f) {
		if (!this.table.has(f)) this.table.set(f, this.table.size + 1);
		return this.table.get(f);
	}

	// Reads a value of a type. `named` finds what a name in a function stands for.
	value(at, type, named) {
		const token = at.take();
		switch (token) {
			case 'zeroinitializer': case 'undef': case 'poison': case 'null': case 'false':
				return zeros(type);
			case 'true':
				return [constant(1, I32)];
			case '{': case '[': {
				const leaves = [];
				while (!at.skip('}') && !at.skip(']')) {
					leaves.push(...this.value(at, this.type(at), named));
					at.skip(',');
				}
				return leaves;
			}
			case 'ptrtoint': case 'inttoptr': {
				at.expect('(');
				const leaves = this.value(at, this.type(at), named);
				at.expect('to');
				this.type(at);
				at.expect(')');
				return leaves;
			}
			case 'getelementptr': {
				at.expect('(');
				const { base, steps } = this.elementOf(at, named, ')');
				if (steps.length > 0) at.fail();
				return [base];
			}
		}
		if (token?.[0] === '%') return named?.(unquote(token)) ?? at.fail();
		if (token?.[0] === '@') {
			const key = unquote(token);
			const address = this.globals.get(key) ?? (this.functions.has(key) ? this.pointerTo(key) : at.fail());
			return [constant(address, I64)];
		}
		if (token === undefined || !/^-?\d/.test(token)) at.fail();
		if (type.wasm === F64) return [constant(floatOf(token), F64)];
		if (type === i8) return [constant(Number(token) & 255, I32)];
		const number = Number(token);
		return [constant(Number.isSafeInteger(number) ? number : BigInt(token), type.wasm)];
	}

	// Reads the rest of a getelementptr: an address with a fixed distance from it, and what else to add
	elementOf(at, named, end) {
		let type = this.type(at);
		at.expect(',');
		this.type(at);
		let [base] = this.value(at, ptr, named);
		let distance = 0;
		const steps = [];
		for (let first = true; at.skip(','); first = false) {
			const indexType = this.type(at);
			const [index] = this.value(at, indexType, named);
			if (!first && type.fields) {
				distance += type.offsets[index.constant];
				type = type.fields[index.constant];
				continue;
			}
			if (!first) type = type.item ?? at.fail();
			if (index.constant !== undefined) distance += Number(index.constant) * type.size;
			else steps.push({ index, indexType, size: type.size });
		}
		if (end) at.expect(end);
		return { base: distance === 0 ? base : offsetBy(base, distance), steps };
	}

	binary() {
		const bodies = [];
		for (const f of this.functions.values()) if (f.lines) bodies.push(new Body(this, f).binary());

		const out = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
		const section = (id, count, write) => {
			const inside = [];
			if (count !== null) unsigned(inside, count);
			write(inside);
			out.push(id);
			unsigned(out, inside.length);
			append(out, inside);
		};
		const list = (inside, bytes) => { unsigned(inside, bytes.length); append(inside, bytes); };
		const all = [...this.functions.values()];
		const imported = all.slice(0, this.imports);

		section(1, this.signatures.size, (inside) => {
			for (const { key: [params, results] } of this.signatures.values()) {
				inside.push(0x60);
				list(inside, params);
				list(inside, results);
			}
		});
		section(2, imported.length, (inside) => {
			for (const f of imported) {
				name(inside, 'c');
				name(inside, f.name.slice(1));
				inside.push(0);
				unsigned(inside, f.signature);
			}
		});
		section(3, bodies.length, (inside) => { for (const f of all.slice(this.imports)) unsigned(inside, f.signature); });
		section(4, 1, (inside) => { inside.push(0x70, 0); unsigned(inside, this.table.size + 1); });
		section(5, 1, (inside) => { inside.push(0); unsigned(inside, Math.ceil(this.end / PAGE)); });
		section(6, 2, (inside) => {
			for (const [mutable, value] of [[1, STACK_END], [0, this.globals.get('@errno')]]) {
				inside.push(I32, mutable, 0x41);
				signed(inside, value);
				inside.push(0x0b);
			}
		});
		section(7, 4, (inside) => {
			name(inside, 'memory'); inside.push(2, 0);
			name(inside, 'errno'); inside.push(3, 1);
			name(inside, 'table'); inside.push(1, 0);
			name(inside, 'main'); inside.push(0); unsigned(inside, this.functions.get('@main').index);
		});
		section(9, 1, (inside) => {
			inside.push(0, 0x41, 1, 0x0b);
			unsigned(inside, this.table.size);
			for (const f of this.table.keys()) unsigned(inside, this.functions.get(f).index);
		});
		section(10, bodies.length, (inside) => { for (const body of bodies) list(inside, body); });
		section(11, 1, (inside) => {
			inside.push(0, 0x41);
			signed(inside, STACK_END);
			inside.push(0x0b);
			list(inside, this.data);
		});
		// JavaScript has to know what the functions that it provides return.
		section(0, null, (inside) => {
			name(inside, 'results');
			append(inside, utf8(JSON.stringify(Object.fromEntries(imported.map((f) => [f.name.slice(1), f.result.name])))));
		});
		return new Uint8Array(out);
	}
}

function textBytes(token) {
	const bytes = [];
	const text = utf8(token.slice(2, -1));
	for (let i = 0; i < text.length; i++) {
		if (text[i] !== 92) bytes.push(text[i]);
		else if (text[i + 1] === 92) { bytes.push(92); i++; }
		else {
			bytes.push(parseInt(String.fromCharCode(text[i + 1], text[i + 2]), 16));
			i += 2;
		}
	}
	return bytes;
}

function floatOf(token) {
	if (!token.startsWith('0x')) return Number(token);
	const view = new DataView(new ArrayBuffer(8));
	view.setBigUint64(0, BigInt(token));
	return view.getFloat64(0);
}

function offsetBy(leaf, distance) {
	if (leaf.constant !== undefined) return constant(Number(leaf.constant) + distance, I64);
	if (leaf.base !== undefined) return { base: leaf.base, offset: leaf.offset + distance, wasm: I64 };
	return { base: leaf, offset: distance, wasm: I64 };
}

// --- Functions ---

const ARITHMETIC = {
	add: [0x6a, 0x7c], sub: [0x6b, 0x7d], mul: [0x6c, 0x7e], sdiv: [0x6d, 0x7f], udiv: [0x6e, 0x80], srem: [0x6f, 0x81],
	urem: [0x70, 0x82], and: [0x71, 0x83], or: [0x72, 0x84], xor: [0x73, 0x85], shl: [0x74, 0x86], ashr: [0x75, 0x87],
	lshr: [0x76, 0x88]
};
const FLOATS = { fadd: 0xa0, fsub: 0xa1, fmul: 0xa2, fdiv: 0xa3 };
const COMPARE = {
	eq: [0x46, 0x51], ne: [0x47, 0x52], slt: [0x48, 0x53], ult: [0x49, 0x54], sgt: [0x4a, 0x55], ugt: [0x4b, 0x56],
	sle: [0x4c, 0x57], ule: [0x4d, 0x58], sge: [0x4e, 0x59], uge: [0x4f, 0x5a]
};
const COMPARE_FLOATS = { oeq: 0x61, une: 0x62, olt: 0x63, ogt: 0x64, ole: 0x65, oge: 0x66 };
const LOADS = { i1: 0x2d, i8: 0x2d, i32: 0x28, i64: 0x29, ptr: 0x29, double: 0x2b };
const STORES = { i1: 0x3a, i8: 0x3a, i32: 0x36, i64: 0x37, ptr: 0x37, double: 0x39 };
const END = Infinity; // where the last instruction of a block is

class Body {
	constructor(module, f) {
		this.module = module;
		this.f = f;
		this.names = new Map();
		this.variables = new Map(); // local variables that are WebAssembly variables: name -> leaf
		this.frameSize = 0;
		this.kinds = [];            // the types of the WebAssembly variables, after the parameters
		this.code = [];
		this.arguments = 0;         // the space for the arguments of printf and such
	}

	// Reading comes first: what each block does, and how long each value is needed.
	binary() {
		const { f } = this;
		this.findBlocks();
		this.findVariables();
		this.order();

		let index = 0;
		f.params.forEach((type, i) => {
			const leaves = type.leaves.map((part) => {
				const leaf = this.leaf(part.type.wasm, mayPoint(part.type) || type.mayPoint, this.blocks[0], -1);
				leaf.local = index++;
				leaf.crosses = true; // never give it to something else
				return leaf;
			});
			this.names.set(f.names[i], leaves);
		});
		this.parameters = index;
		this.top = this.local(I32);
		this.frame = this.local(I32);
		for (const leaf of this.variables.values()) leaf.local = this.local(leaf.wasm);

		for (const block of this.sorted) this.readBlock(block);
		for (const block of this.sorted) for (const phi of block.phis) this.readPhi(block, phi);

		for (const leaves of f.names.map((key) => this.names.get(key))) for (const leaf of leaves) this.save(leaf);
		this.structure();
		this.code.push(0x00, 0x0b);
		return this.finish();
	}

	finish() {
		const out = [];
		unsigned(out, this.kinds.length);
		for (const kind of this.kinds) out.push(1, kind);
		const size = align(this.frameSize, 16);
		// Save where the frame of the caller is, and make our own below it.
		out.push(0x23, 0, 0x22);
		unsigned(out, this.top);
		out.push(0x41);
		signed(out, size);
		out.push(0x6b, 0x22);
		unsigned(out, this.frame);
		out.push(0x24, 0);
		append(out, this.code);
		return out;
	}

	findBlocks() {
		this.blocks = [];
		const byName = new Map();
		const start = (key) => {
			const block = { key, lines: [], phis: [], next: [], edges: 0, steps: [], children: [] };
			this.blocks.push(block);
			byName.set(key, block);
			return block;
		};
		let block = null;
		for (const text of this.f.lines) {
			const label = text[0] !== ' ' && text.match(LABEL);
			if (label) block = start(label[1].replaceAll('"', ''));
			else {
				const line = new Line(text);
				if (line.tokens.length === 0) continue;
				block ??= start('entry');
				block.lines.push(line);
			}
		}
		for (const block of this.blocks) {
			const { tokens } = block.lines.at(-1);
			if (tokens[0] !== 'br' && tokens[0] !== 'switch') continue;
			for (let i = 1; i < tokens.length; i++) {
				if (tokens[i - 1] === 'label') block.next.push(byName.get(unquote(tokens[i]).slice(1)));
			}
		}
		this.byName = byName;
	}

	// Finds the local variables that nothing points to, and that aren't pointers. They don't have to be in memory.
	findVariables() {
		const found = new Map();
		for (const block of this.blocks) {
			for (const { tokens } of block.lines) {
				if (tokens[2] === 'alloca' && tokens.length === 4 && ['i1', 'i8', 'i32', 'i64', 'double'].includes(tokens[3])) {
					found.set(tokens[0], NUMBERS[tokens[3]]);
				}
			}
		}
		for (const block of this.blocks) {
			for (const { tokens } of block.lines) {
				const isLoad = tokens[2] === 'load';
				const isStore = tokens[0] === 'store';
				for (let i = tokens[1] === '=' ? 2 : 0; i < tokens.length; i++) {
					const type = found.get(tokens[i]);
					if (!type) continue;
					const last = i === tokens.length - 1 && tokens[i - 1] === 'ptr';
					if (!(last && (isLoad && tokens[3] === type.name || isStore && tokens[1] === type.name))) found.delete(tokens[i]);
				}
			}
		}
		for (const [key, type] of found) this.variables.set(unquote(key), { wasm: type.wasm });
	}

	// Sorts the blocks so that each comes after those that lead to it, apart from loops. Then finds the block that each
	// one is always reached through.
	order() {
		const done = [];
		const stack = [[this.blocks[0], 0]];
		this.blocks[0].seen = true;
		while (stack.length > 0) {
			const top = stack.at(-1);
			const [block, i] = top;
			if (i === block.next.length) {
				done.push(block);
				stack.pop();
				continue;
			}
			top[1]++;
			// From the last one, so that the first one ends up first
			const next = block.next[block.next.length - 1 - i];
			if (!next.seen) {
				next.seen = true;
				stack.push([next, 0]);
			}
		}
		this.sorted = done.reverse();
		this.sorted.forEach((block, i) => { block.number = i; block.before = []; });
		for (const block of this.sorted) for (const next of block.next) next.before.push(block);

		const first = this.sorted[0];
		first.parent = first;
		for (let changed = true; changed; ) {
			changed = false;
			for (const block of this.sorted.slice(1)) {
				let parent = null;
				for (let other of block.before) {
					if (!other.parent) continue;
					if (!parent) { parent = other; continue; }
					while (other !== parent) {
						while (other.number > parent.number) other = other.parent;
						while (parent.number > other.number) parent = parent.parent;
					}
				}
				if (block.parent !== parent) { block.parent = parent; changed = true; }
			}
		}
		for (const block of this.sorted.slice(1)) block.parent.children.push(block);
		for (const block of this.sorted) {
			for (const next of block.next) {
				if (next.number > block.number) { next.edges++; continue; }
				let above = block;
				while (above.number > next.number) above = above.parent;
				if (above !== next) throw new Error(`${this.f.name} has a loop with more than one entry`);
				next.isLoop = true;
			}
		}
	}

	local(wasm) {
		this.kinds.push(wasm);
		return this.parameters + this.kinds.length - 1;
	}

	leaf(wasm, points, block, at) {
		return { wasm, points: points && wasm === I64, block, at, last: -1 };
	}

	// Notes that a step of a block needs a leaf.
	use(leaf, block, at) {
		if (leaf.base !== undefined) {
			if (leaf.base === null) return;
			leaf = leaf.base;
		}
		if (leaf.constant !== undefined || leaf.block === undefined) return;
		if (leaf.block !== block) {
			leaf.crosses = true;
			leaf.saved ||= leaf.points && this.module.collecting.has(this.f.name);
			return;
		}
		leaf.last = Math.max(leaf.last, at);
		// The last call that may collect garbage was after this was made, and before this step.
		if (leaf.points && block.lastCall > leaf.at && block.lastCall < at) leaf.saved = true;
	}

	readBlock(block) {
		block.lastCall = -1;
		const { module } = this;
		const named = (key) => this.names.get(key);
		block.lines.forEach((line, at) => {
			const isEnd = at === block.lines.length - 1;
			const position = isEnd ? END : at;
			const step = { at, uses: [], makes: [], emit: null };
			const value = (type) => {
				const leaves = module.value(line, type, named);
				step.uses.push(...leaves);
				return leaves;
			};
			const typed = () => {
				const type = module.type(line);
				return { type, leaves: value(type) };
			};
			const make = (type) => type.leaves.map((part) => {
				const leaf = this.leaf(part.type.wasm, mayPoint(part.type) || type.mayPoint === true, block, at);
				step.makes.push(leaf);
				return leaf;
			});

			let result = null;
			if (line.tokens[1] === '=') {
				result = unquote(line.take());
				line.take();
			}
			const op = line.take();
			if (op === 'phi') {
				const type = module.type(line);
				const leaves = make(type);
				for (const leaf of leaves) leaf.crosses = true;
				if (module.collecting.has(this.f.name)) for (const leaf of leaves) leaf.saved = leaf.points;
				block.phis.push({ line, type, leaves, from: new Map() });
				this.names.set(result, leaves);
				return;
			}
			this.readStep(op, { line, step, result, value, typed, make, block, at, named });
			for (const leaf of step.uses) this.use(leaf, block, position);
			if (step.collects) block.lastCall = at;
			if (step.emit) block.steps.push(step);
		});
	}

	readPhi(block, { line, type, from }) {
		do {
			line.expect('[');
			// A name can be missing if it is from a block that nothing leads to.
			const leaves = this.module.value(line, type, (key) => this.names.get(key) ?? zeros(type));
			line.expect(',');
			const before = this.byName.get(unquote(line.take()).slice(1));
			line.expect(']');
			from.set(before, leaves);
			for (const leaf of leaves) this.use(leaf, before, END);
		} while (line.skip(','));
	}

	readStep(op, { line, step, result, value, typed, make, block, at, named }) {
		const { module } = this;
		const { code } = this;
		const name = (leaves) => this.names.set(result, leaves);
		// The type, and two values of it
		const pair = () => {
			const { type, leaves: [a] } = typed();
			line.expect(',');
			const [b] = value(type);
			return { type, a, b };
		};
		const wide = (type) => (type.wasm === I64 ? 1 : 0);

		if (Object.hasOwn(ARITHMETIC, op)) {
			while (['nsw', 'nuw', 'exact'].includes(line.next)) line.take();
			const { type, a, b } = pair();
			const [made] = make(type);
			const isSigned = op === 'sdiv' || op === 'srem' || op === 'ashr';
			if (isSigned && type.size === 1) line.fail();
			const cut = type.size === 1 && ['add', 'sub', 'mul', 'shl'].includes(op);
			step.emit = () => {
				this.get(a);
				this.get(b);
				code.push(ARITHMETIC[op][wide(type)]);
				if (cut) this.cut(type);
				this.set(made);
			};
			return name([made]);
		}
		if (Object.hasOwn(FLOATS, op)) {
			const { type, a, b } = pair();
			const [made] = make(type);
			step.emit = () => { this.get(a); this.get(b); code.push(FLOATS[op]); this.set(made); };
			return name([made]);
		}
		switch (op) {
			case 'fneg': {
				const { type, leaves: [a] } = typed();
				const [made] = make(type);
				step.emit = () => { this.get(a); code.push(0x9a); this.set(made); };
				return name([made]);
			}
			case 'frem': {
				const { type, a, b } = pair();
				const [made] = make(type);
				const f = module.functions.get('@fmod');
				step.emit = () => { this.get(a); this.get(b); code.push(0x10); unsigned(code, f.index); this.set(made); };
				return name([made]);
			}
			case 'icmp': {
				const how = line.take();
				const { type, a, b } = pair();
				const [made] = make(i1);
				const extend = how[0] === 's' && type.size === 1;
				step.emit = () => {
					this.get(a);
					if (extend) code.push(0xc0);
					this.get(b);
					if (extend) code.push(0xc0);
					code.push(COMPARE[how][wide(type)]);
					this.set(made);
				};
				return name([made]);
			}
			case 'fcmp': {
				const how = line.take();
				const { a, b } = pair();
				const [made] = make(i1);
				if (how !== 'uno' && !COMPARE_FLOATS[how]) line.fail();
				step.emit = () => {
					if (how === 'uno') {
						this.get(a); this.get(a); code.push(0x62);
						this.get(b); this.get(b); code.push(0x62, 0x72);
					} else { this.get(a); this.get(b); code.push(COMPARE_FLOATS[how]); }
					this.set(made);
				};
				return name([made]);
			}
			case 'ptrtoint': case 'inttoptr': return name(typed().leaves);
			case 'trunc': case 'zext': case 'sext': case 'fptosi': case 'sitofp': case 'uitofp': {
				const { type: from, leaves: [a] } = typed();
				line.expect('to');
				const to = module.type(line);
				const [made] = make(to);
				step.emit = () => { this.get(a); this.convert(op, from, to); this.set(made); };
				return name([made]);
			}
			case 'select': {
				const { leaves: [condition] } = typed();
				line.expect(',');
				const { type, leaves: yes } = typed();
				line.expect(',');
				const { leaves: no } = typed();
				const made = make(type);
				step.emit = () => made.forEach((leaf, i) => {
					this.get(yes[i]); this.get(no[i]); this.get(condition);
					code.push(0x1b);
					this.set(leaf);
				});
				return name(made);
			}
			case 'extractvalue': case 'insertvalue': {
				const { type, leaves } = typed();
				line.expect(',');
				const part = op === 'insertvalue' ? typed() : null;
				if (part) line.expect(',');
				const index = Number(line.take());
				if (line.next === ',') line.fail();
				const inner = type.fields ? type.fields[index] : type.item;
				const first = type.fields ? type.first[index] : index * inner.leaves.length;
				if (!part) return name(leaves.slice(first, first + inner.leaves.length));
				return name(leaves.toSpliced(first, inner.leaves.length, ...part.leaves));
			}
			case 'getelementptr': {
				if (line.next === 'inbounds') line.take();
				const { base, steps } = module.elementOf(line, named);
				step.uses.push(base, ...steps.map((each) => each.index));
				if (steps.length === 0) return name([base]);
				const [made] = make(ptr);
				step.emit = () => {
					this.get(base);
					for (const { index, indexType, size } of steps) {
						this.get(index);
						if (indexType.wasm === I32) this.convert('sext', indexType, i64);
						if (size !== 1) {
							code.push(0x42);
							signed(code, size);
							code.push(0x7e);
						}
						code.push(0x7c);
					}
					this.set(made);
				};
				return name([made]);
			}
			case 'alloca': {
				if (this.variables.has(result)) return;
				const type = module.type(line);
				if (line.next) line.fail();
				return name([{ base: null, offset: this.space(type.size, type.align), wasm: I64 }]);
			}
			case 'load': {
				const type = module.type(line);
				line.expect(',');
				line.expect('ptr');
				const made = make(type);
				const variable = this.variables.get(unquote(line.next));
				if (variable) {
					step.emit = () => { code.push(0x20); unsigned(code, variable.local); this.set(made[0]); };
					return name(made);
				}
				const [address] = value(ptr);
				step.emit = () => made.forEach((leaf, i) => {
					const { type: part, offset } = type.leaves[i];
					const rest = this.address(address, offset);
					code.push(LOADS[part.name], 0);
					unsigned(code, rest);
					this.set(leaf);
				});
				return name(made);
			}
			case 'store': {
				const { type, leaves } = typed();
				line.expect(',');
				line.expect('ptr');
				const variable = this.variables.get(unquote(line.next));
				if (variable) {
					step.emit = () => { this.get(leaves[0]); code.push(0x21); unsigned(code, variable.local); };
					return;
				}
				const [address] = value(ptr);
				if (leaves.length > 8 && leaves.every((leaf) => leaf.constant === 0)) {
					step.emit = () => {
						this.get(address);
						code.push(0xa7, 0x41, 0, 0x41);
						signed(code, type.size);
						code.push(0xfc, 11, 0);
					};
					return;
				}
				step.emit = () => leaves.forEach((leaf, i) => {
					const { type: part, offset } = type.leaves[i];
					const rest = this.address(address, offset);
					this.get(leaf);
					code.push(STORES[part.name], 0);
					unsigned(code, rest);
				});
				return;
			}
			case 'tail': case 'call': {
				if (op === 'tail') line.take();
				return this.readCall({ line, step, value, typed, make, name });
			}
			case 'br': {
				if (line.next === 'label') block.end = () => [this.edge(block, block.next[0])];
				else {
					const { leaves: [condition] } = typed();
					block.end = () => this.choose(block, condition);
				}
				return;
			}
			case 'switch': {
				const { type, leaves: [key] } = typed();
				const cases = [];
				line.expect(',');
				line.take();
				line.take();
				line.expect('[');
				while (!line.skip(']')) {
					module.type(line);
					cases.push(Number(line.take()));
					line.expect(',');
					line.take();
					line.take();
				}
				block.end = () => this.pick(block, type, key, cases);
				return;
			}
			case 'ret': {
				const leaves = line.next === 'void' ? [] : typed().leaves;
				block.end = () => {
					for (const leaf of leaves) this.get(leaf);
					code.push(0x20);
					unsigned(code, this.top);
					code.push(0x24, 0, 0x0f);
					return [];
				};
				return;
			}
			case 'unreachable':
				block.end = () => { code.push(0x00); return []; };
				return;
		}
		line.fail();
	}

	readCall({ line, step, value, typed, make, name }) {
		const { module, code } = this;
		const type = module.type(line);
		if (line.next === 'asm') return; // only there to stop clang from removing a variable
		if (line.skip('(')) while (!line.skip(')')) line.take(); // the types of the parameters
		const callee = unquote(line.next);
		let pointer = null;
		if (callee[0] === '%') [pointer] = value(ptr);
		else line.take();
		line.expect('(');
		const given = [];
		while (!line.skip(')')) {
			given.push(typed());
			line.skip(',');
		}
		const all = given.flatMap((each) => each.leaves);
		const made = make(type);
		if (type.leaves.length > 0) name(made);
		const finish = () => { for (const leaf of made.toReversed()) this.set(leaf); };

		if (callee.startsWith('@llvm.')) {
			const [a, b] = all;
			step.emit = {
				'@llvm.eh.unwind.init': () => {},
				'@llvm.frameaddress.p0': () => { code.push(0x20); unsigned(code, this.top); code.push(0xad); finish(); },
				'@llvm.memcpy.p0.p0.i64': () => {
					for (const leaf of all.slice(0, 3)) { this.get(leaf); code.push(0xa7); }
					code.push(0xfc, 10, 0, 0);
				},
				'@llvm.memset.p0.i64': () => {
					this.get(a); code.push(0xa7);
					this.get(b);
					this.get(all[2]); code.push(0xa7, 0xfc, 11, 0);
				},
				'@llvm.sadd.with.overflow.i64': () => this.checked(0x7c, a, b, made),
				'@llvm.ssub.with.overflow.i64': () => this.checked(0x7d, a, b, made),
				'@llvm.smul.with.overflow.i64': () => {
					this.get(a); this.get(b); code.push(0x7e);
					this.set(made[0]);
					this.get(a); this.get(b); this.get(made[0]);
					code.push(0x10);
					unsigned(code, module.functions.get('@multiply_overflows').index);
					this.set(made[1]);
				}
			}[callee] ?? line.fail();
			return;
		}

		if (pointer) {
			const signature = module.signature(given.map((each) => each.type), type);
			step.collects = true;
			step.emit = () => {
				for (const leaf of all) this.get(leaf);
				this.get(pointer);
				code.push(0xa7, 0x11);
				unsigned(code, signature);
				code.push(0);
				finish();
			};
			return;
		}

		const f = module.functions.get(callee) ?? line.fail();
		step.collects = module.collecting.has(callee);
		const fixed = f.variadic ? given.slice(0, f.params.length).flatMap((each) => each.leaves) : all;
		const rest = all.slice(fixed.length);
		// The other arguments of printf and such are in memory, with 8 bytes for each.
		const space = f.variadic ? this.space(rest.length * 8, 8) : 0;
		step.emit = () => {
			rest.forEach((leaf, i) => {
				code.push(0x20);
				unsigned(code, this.frame);
				this.get(leaf);
				if (leaf.wasm === I32) code.push(0xac);
				code.push(leaf.wasm === F64 ? 0x39 : 0x37, 0);
				unsigned(code, space + i * 8);
			});
			for (const leaf of fixed) this.get(leaf);
			if (f.variadic) this.get({ base: null, offset: space, wasm: I64 });
			code.push(0x10);
			unsigned(code, f.index);
			finish();
		};
	}

	// --- Writing instructions ---

	// Returns the place of some new space in the frame.
	space(size, alignment) {
		const start = align(this.frameSize, alignment);
		this.frameSize = start + size;
		return start;
	}

	get(leaf) {
		const { code } = this;
		if (leaf.constant !== undefined) {
			if (leaf.wasm === F64) {
				code.push(0x44);
				append(code, new Uint8Array(new Float64Array([leaf.constant]).buffer));
			} else {
				code.push(leaf.wasm === I32 ? 0x41 : 0x42);
				signed(code, leaf.wasm === I32 ? Number(leaf.constant) | 0 : leaf.constant);
			}
			return;
		}
		if (leaf.base === undefined) {
			code.push(0x20);
			unsigned(code, leaf.local);
			return;
		}
		if (leaf.base) this.get(leaf.base);
		else {
			code.push(0x20);
			unsigned(code, this.frame);
			code.push(0xad);
		}
		if (leaf.offset === 0) return;
		code.push(0x42);
		signed(code, leaf.offset);
		code.push(0x7c);
	}

	// Puts an address on the stack for a load or store, and returns what that has to add to it.
	address(leaf, more) {
		const { code } = this;
		let offset = more;
		if (leaf.base !== undefined && leaf.offset >= 0) {
			offset += leaf.offset;
			leaf = leaf.base;
		}
		if (leaf === null) {
			code.push(0x20);
			unsigned(code, this.frame);
		} else {
			this.get(leaf);
			code.push(0xa7);
		}
		return offset;
	}

	set(leaf) {
		this.code.push(0x21);
		unsigned(this.code, leaf.local);
		this.save(leaf);
	}

	// Copies a pointer to the frame, where the garbage collector finds it.
	save(leaf) {
		if (!leaf.saved) return;
		const { code } = this;
		leaf.slot ??= this.space(8, 8);
		code.push(0x20);
		unsigned(code, this.frame);
		this.get(leaf);
		code.push(0x37, 0);
		unsigned(code, leaf.slot);
	}

	cut(type) {
		this.code.push(0x41);
		signed(this.code, type === i1 ? 1 : 255);
		this.code.push(0x71);
	}

	convert(op, from, to) {
		const { code } = this;
		if (op === 'trunc') {
			if (from.wasm === I64) code.push(0xa7);
			if (to.size === 1) this.cut(to);
		} else if (op === 'zext') {
			if (to.wasm === I64) code.push(0xad);
		} else if (op === 'sext') {
			if (from === i1) code.push(0x41, 31, 0x74, 0x41, 31, 0x75);
			else if (from === i8) code.push(0xc0);
			if (to.wasm === I64) code.push(0xac);
			else if (to.size === 1) this.cut(to);
		} else if (op === 'fptosi') {
			code.push(0xfc, to.wasm === I64 ? 6 : 2);
		} else {
			const isSigned = op === 'sitofp';
			if (isSigned && from.size === 1) throw new Error("can't translate a small signed number to a float");
			code.push(from.wasm === I64 ? (isSigned ? 0xb9 : 0xba) : isSigned ? 0xb7 : 0xb8);
		}
	}

	// Adds or subtracts, and finds out whether the result fits.
	checked(op, a, b, [sum, overflows]) {
		const { code } = this;
		this.get(a); this.get(b); code.push(op);
		this.set(sum);
		// The sign is wrong if it differs from both numbers in a sum, or from the first and not the second otherwise.
		this.get(a); this.get(sum); code.push(0x85);
		if (op === 0x7c) this.get(b);
		else this.get(a);
		if (op === 0x7c) this.get(sum);
		else this.get(b);
		code.push(0x85, 0x83, 0x42, 0, 0x53);
		this.set(overflows);
	}

	// --- Control flow ---
	//
	// WebAssembly has no jumps, only blocks and loops to leave or repeat. This follows "Beyond Relooper" by Norman
	// Ramsey. What is left to do is on a list instead of in recursive calls, since functions can be very long. Each
	// thing to do may return others that have to be done next.

	structure() {
		const todo = [this.tree(this.blocks[0], null)];
		while (todo.length > 0) {
			const more = todo.pop()();
			if (more) for (let i = more.length - 1; i >= 0; i--) todo.push(more[i]);
		}
	}

	inside(block, kind, outer) {
		return { block, kind, outer, depth: (outer?.depth ?? 0) + 1 };
	}

	end() {
		return () => { this.code.push(0x0b); };
	}

	// A block, and all others that are only reached through it
	tree(block, outer) {
		return () => {
			const todo = [];
			if (block.isLoop) {
				this.code.push(0x03, VOID);
				outer = this.inside(block, 'loop', outer);
			}
			const after = block.children.filter((child) => child.edges > 1).sort((a, b) => a.number - b.number);
			const levels = [outer];
			for (const child of after.toReversed()) {
				this.code.push(0x02, VOID);
				levels.push(this.inside(child, 'block', levels.at(-1)));
			}
			todo.push(() => this.write(block, levels.at(-1)));
			after.forEach((child, i) => todo.push(this.end(), this.tree(child, levels[levels.length - 2 - i])));
			if (block.isLoop) todo.push(this.end());
			return todo;
		};
	}

	write(block, scope) {
		// Give each value a variable. Those that are only needed in this block share them.
		const free = new Map([[I32, []], [I64, []], [F64, []]]);
		const slots = [];
		this.spare ??= new Map([[I32, []], [I64, []], [F64, []]]);
		this.spareSlots ??= [];
		const taken = new Map([[I32, 0], [I64, 0], [F64, 0]]);
		let takenSlots = 0;
		const place = (leaf) => {
			if (leaf.saved && !leaf.crosses) {
				if (slots.length === 0) {
					if (takenSlots === this.spareSlots.length) this.spareSlots.push(this.space(8, 8));
					slots.push(this.spareSlots[takenSlots++]);
				}
				leaf.slot = slots.pop();
			}
			if (leaf.local !== undefined) return;
			if (leaf.crosses) { leaf.local = this.local(leaf.wasm); return; }
			const list = free.get(leaf.wasm);
			if (list.length === 0) {
				const spare = this.spare.get(leaf.wasm);
				const count = taken.get(leaf.wasm);
				if (count === spare.length) spare.push(this.local(leaf.wasm));
				list.push(spare[count]);
				taken.set(leaf.wasm, count + 1);
			}
			leaf.local = list.pop();
		};
		const release = (leaf) => {
			if (leaf.crosses || leaf.released) return;
			leaf.released = true;
			free.get(leaf.wasm).push(leaf.local);
			if (leaf.saved) slots.push(leaf.slot);
		};

		for (const phi of block.phis) {
			for (const leaf of phi.leaves) {
				leaf.local ??= this.local(leaf.wasm);
				this.save(leaf);
			}
		}
		for (const step of block.steps) {
			for (const leaf of step.makes) place(leaf);
			step.emit();
			for (let leaf of step.uses) {
				if (leaf.base) leaf = leaf.base;
				if (leaf.block === block && leaf.last <= step.at) release(leaf);
			}
			for (const leaf of step.makes) if (leaf.last === -1) release(leaf);
		}
		this.scope = scope;
		return block.end();
	}

	// What going from a block to another one takes. It never comes back.
	edge(block, next) {
		const { scope } = this;
		return () => {
			const { code } = this;
			const made = [];
			for (const phi of next.phis) {
				const leaves = phi.from.get(block);
				phi.leaves.forEach((leaf, i) => {
					leaf.local ??= this.local(leaf.wasm);
					if (leaf === leaves[i]) return;
					this.get(leaves[i]);
					made.push(leaf);
				});
			}
			for (const leaf of made.toReversed()) { code.push(0x21); unsigned(code, leaf.local); }

			const isBack = next.number <= block.number;
			if (!isBack && next.edges === 1) return [this.tree(next, scope)];
			const kind = isBack ? 'loop' : 'block';
			let target = scope;
			while (target.block !== next || target.kind !== kind) target = target.outer;
			code.push(0x0c);
			unsigned(code, scope.depth - target.depth);
		};
	}

	choose(block, condition) {
		const { code, scope } = this;
		let [yes, no] = block.next;
		this.get(condition);
		// The first one goes into an `if`, and the other one after it. So a block that ends the program should be the
		// first one: otherwise, long functions would have very many levels.
		if (yes.children.length > 0 && no.children.length === 0) {
			[yes, no] = [no, yes];
			code.push(0x45);
		}
		code.push(0x04, VOID);
		this.scope = this.inside(null, 'if', scope);
		const first = this.edge(block, yes);
		this.scope = scope;
		return [first, this.end(), this.edge(block, no)];
	}

	pick(block, type, key, cases) {
		const { code } = this;
		const outer = this.scope;
		const [otherwise, ...targets] = block.next;
		const isDense = cases.length > 2 && cases.every((n) => n >= 0 && n < 1024);
		const todo = [];
		if (!isDense) {
			cases.forEach((n, i) => {
				todo.push(() => {
					this.get(key);
					this.get(constant(n, type.wasm));
					code.push(type.wasm === I64 ? 0x51 : 0x46, 0x04, VOID);
				});
				this.scope = this.inside(null, 'if', outer);
				todo.push(this.edge(block, targets[i]), this.end());
			});
			this.scope = outer;
			todo.push(this.edge(block, otherwise));
			return todo;
		}

		const different = [...new Set(targets)];
		let scope = outer;
		const scopes = [outer];
		for (let i = 0; i <= different.length; i++) {
			code.push(0x02, VOID);
			scope = this.inside(null, 'case', scope);
			scopes.push(scope);
		}
		const size = Math.max(...cases) + 1;
		const table = new Array(size).fill(different.length);
		cases.forEach((n, i) => { table[n] = different.indexOf(targets[i]); });
		// Anything that is too large goes to the end of the table.
		this.get(key);
		if (type.wasm === I64) {
			code.push(0xa7);
			this.get(constant(size, I32));
			this.get(key);
			this.get(constant(size, I64));
			code.push(0x54, 0x1b);
		}
		code.push(0x0e);
		unsigned(code, size);
		for (const target of table) unsigned(code, target);
		unsigned(code, different.length);
		[...different, otherwise].forEach((target, i) => {
			this.scope = scopes[different.length - i];
			todo.push(this.end(), this.edge(block, target));
		});
		this.scope = outer;
		return todo;
	}
}

/** Turns the text of a program's LLVM IR into the bytes of a WebAssembly module. */
export function translate(ir) {
	return new Module(ir).binary();
}
