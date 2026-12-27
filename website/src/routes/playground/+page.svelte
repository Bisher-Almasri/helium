<script>
	import { onMount, tick } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Header from '#lib/Header.svelte';
	import Editor from '#lib/playground/Editor.svelte';
	import PlaygroundWorker from '#lib/playground/worker.js?worker';
	import { INPUT } from '#lib/playground/input.js';
	import { samples } from '#lib/playground/samples.js';
	import { words } from '#lib/playground/words.js';

	const MOST = 200000; // letters of output to show
	const groups = [...new Set(samples.map(({ group }) => group))];

	let sample = $state(samples[0]);
	let files = $state({ ...samples[0].files });
	let open = $state('main.he');
	let args = $state('');
	let phase = $state('idle'); // idle, compiling, running, reading or formatting
	let output = $state.raw([]);  // { kind, text }, where kind is out, err, typed or note
	let made = $state([]);
	let shown = $state('');     // the path of the made page to show
	let view = $state('output');
	let typed = $state('');
	let terminal = $state();
	let field = $state();

	const names = $derived(Object.keys(files));
	const main = $derived(names[0]);
	const pages = $derived(made.filter(({ path }) => path.endsWith('.html')));
	const isBusy = $derived(phase !== 'idle');

	let compiler;
	let worker = null;
	let run = '';
	let started = 0;
	let hasInput = null;
	let decoders;

	onMount(() => {
		const wanted = samples.find(({ id }) => id === page.url.searchParams.get('try'));
		if (wanted) choose(wanted);
		load().catch(() => {}); // running it shows the error
		// Passes input to programs. Without it, those that read some get none.
		hasInput = 'serviceWorker' in navigator ? register() : Promise.resolve(false);
		return () => worker?.terminate();
	});

	function load() {
		compiler ??= WebAssembly.compileStreaming(fetch(asset('compiler.wasm'))).catch((error) => {
			compiler = undefined; // try again the next time
			throw error;
		});
		return compiler;
	}

	async function register() {
		try {
			await navigator.serviceWorker.register(asset('service-worker.js'), { type: import.meta.env.DEV ? 'module' : 'classic' });
			if (!navigator.serviceWorker.controller) {
				await Promise.race([
					new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })),
					new Promise((done) => setTimeout(done, 3000))
				]);
			}
			return navigator.serviceWorker.controller !== null;
		} catch {
			return false;
		}
	}

	function choose(next) {
		stop();
		sample = next;
		files = { ...next.files };
		open = Object.keys(next.files)[0];
		args = next.args ?? '';
		clear();
		made = [];
		view = 'output';
	}

	function select(event) {
		choose(samples.find(({ id }) => id === event.target.value));
		replaceState(`${resolve('/playground')}?try=${sample.id}`, {});
	}

	// Text that isn't on the page yet. Showing it takes longer than printing it.
	let pending = [];
	let timer = null;

	function show(kind, text) {
		if (text === '') return;
		const last = pending.at(-1);
		if (last?.kind === kind) last.text = (last.text + text).slice(-MOST);
		else pending.push({ kind, text });
		timer ??= setTimeout(draw, 30);
	}

	function draw() {
		clearTimeout(timer);
		timer = null;
		const parts = output.map(({ kind, text }) => ({ kind, text }));
		for (const { kind, text } of pending) {
			if (parts.at(-1)?.kind === kind) parts.at(-1).text += text;
			else parts.push({ kind, text });
		}
		pending = [];
		// Keep the end if it is too much.
		let left = MOST;
		let first = parts.length;
		while (first > 0 && left > 0) {
			first--;
			parts[first].text = parts[first].text.slice(-left);
			left -= parts[first].text.length;
		}
		output = parts.slice(first);
		tick().then(() => { if (terminal) terminal.scrollTop = terminal.scrollHeight; });
	}

	function clear() {
		clearTimeout(timer);
		timer = null;
		pending = [];
		output = [];
	}

	// Starts a new line for a note, whatever the program printed last.
	function note(text) {
		draw();
		const last = output.at(-1);
		show('note', (last && !last.text.endsWith('\n') ? '\n' : '') + text + '\n');
		draw();
	}

	async function start(action) {
		if (isBusy) return;
		phase = action === 'format' ? 'formatting' : 'compiling';
		if (action === 'run') { clear(); made = []; view = 'output'; }
		const id = crypto.randomUUID();
		run = id;
		let program;
		let input;
		try {
			[program, input] = await Promise.all([load(), hasInput]);
		} catch {
			if (run !== id) return;
			note("Can't load the compiler. Check your connection, and run it again.");
			phase = 'idle';
			return;
		}
		if (run !== id) return; // stopped in the meantime
		started = performance.now();
		// A letter can be split between two parts.
		decoders = [new TextDecoder(), new TextDecoder()];
		worker = new PlaygroundWorker();
		worker.onmessage = receive;
		worker.onerror = () => finish('The playground stopped working. Run it again.');
		worker.postMessage({
			action, compiler: program, sources: $state.snapshot(files), path: action === 'format' ? open : main, args: words(args),
			input: input ? asset(INPUT + id) : null
		});
	}

	function receive({ data }) {
		if (data.type === 'output') {
			for (const { to, bytes } of data.parts) show(to === 1 ? 'out' : 'err', decoders[to - 1].decode(bytes, { stream: true }));
			if (phase === 'reading') phase = 'running';
		} else if (data.type === 'running') {
			phase = 'running';
		} else if (data.type === 'input') {
			draw();
			phase = 'reading';
			tick().then(() => field?.focus({ preventScroll: true }));
		} else if (data.type === 'formatted') {
			if (data.text !== null) files[data.path] = data.text;
			finish();
		} else if (data.type === 'broken') {
			finish(`The playground can't run this: ${data.message}`);
		} else {
			made = data.made;
			if (pages.length > 0) {
				shown = (pages.find(({ path }) => path.endsWith('index.html')) ?? pages[0]).path;
				view = 'pages';
			}
			const time = ((performance.now() - started) / 1000).toFixed(2);
			finish(data.code === null ? null : data.code === 0 ? `Finished in ${time} s` : `Stopped with exit code ${data.code}`);
		}
	}

	function finish(text) {
		worker?.terminate();
		worker = null;
		run = '';
		phase = 'idle';
		if (text) note(text);
	}

	function stop() {
		if (isBusy) finish('Stopped');
	}

	function send(event) {
		event.preventDefault();
		show('typed', typed + '\n');
		navigator.serviceWorker.controller.postMessage({ type: 'input', id: run, input: { text: typed + '\n' } });
		typed = '';
		phase = 'running';
	}

	function endInput() {
		navigator.serviceWorker.controller.postMessage({ type: 'input', id: run, input: { isEnd: true } });
		phase = 'running';
	}

	// --- Pages that a program made ---

	const from = (path, href) => new URL(href, `http://x/${path}`).pathname.slice(1);

	const preview = $derived.by(() => {
		const text = pages.find(({ path }) => path === shown)?.text ?? '';
		// The frame has no address, so it can't load style sheets.
		return text.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]*)"[^>]*>/g, (all, href) => {
			const style = made.find(({ path }) => path === from(shown, href));
			return style ? `<style>${style.text}</style>` : all;
		});
	});

	function follow(event) {
		event.target.contentDocument?.addEventListener('click', (click) => {
			const link = click.target.closest?.('a[href]');
			const href = link?.getAttribute('href');
			if (!href || href[0] === '#') return;
			click.preventDefault();
			const path = from(shown, href);
			if (pages.some((each) => each.path === path)) shown = path;
			else if (/^https?:/.test(href)) window.open(href, '_blank', 'noopener');
		});
	}
</script>

<svelte:head>
	<title>Playground - Helium</title>
	<meta name="description" content="Write and run Helium programs in your browser, or try a chess engine, SQL for CSV files and a website generator." />
</svelte:head>

<div class="all">
	<div class="top"><Header /></div>
	<main>
		<h1>Playground</h1>
		<div class="bar">
			<label class="sample"><span>Program</span>
				<select value={sample.id} onchange={select}>
					{#each groups as group (group)}
						<optgroup label={group}>
							{#each samples.filter((each) => each.group === group) as { id, title } (id)}<option value={id}>{title}</option>{/each}
						</optgroup>
					{/each}
				</select>
			</label>
			<label class="arguments"><span>Arguments</span>
				<input bind:value={args} placeholder="none" spellcheck="false" autocapitalize="off" autocomplete="off" onkeydown={(event) => { if (event.key === 'Enter') start('run'); }} />
			</label>
			<button type="button" class="plain" disabled={isBusy || !open.endsWith('.he')} onclick={() => start('format')}>Format</button>
			{#if isBusy && phase !== 'formatting'}
				<button type="button" class="run" onclick={stop}>Stop</button>
			{:else}
				<button type="button" class="run" onclick={() => start('run')} title="Ctrl or Command and Enter">Run</button>
			{/if}
		</div>
		<section class="code" aria-label="Code">
			<div class="tabs">
				{#each names as name (name)}
					<button type="button" aria-pressed={open === name} onclick={() => (open = name)}>{name}</button>
				{/each}
			</div>
			<div class="body">{#key open + sample.id}<Editor bind:value={files[open]} name={open} onrun={() => start('run')} />{/key}</div>
		</section>
		<section class="result" aria-label="Result">
			<div class="tabs">
				<button type="button" aria-pressed={view === 'output'} onclick={() => (view = 'output')}>Output</button>
				{#if pages.length > 0}<button type="button" aria-pressed={view === 'pages'} onclick={() => (view = 'pages')}>Pages</button>{/if}
			</div>
			{#if view === 'pages'}
				<div class="body pages">
					<label><span>Page</span>
						<select bind:value={shown}>{#each pages as { path } (path)}<option>{path}</option>{/each}</select>
					</label>
					<!-- Scripts stay off, since a program can put anything in there. -->
					<iframe title="A page that the program made" sandbox="allow-same-origin" srcdoc={preview} onload={follow}></iframe>
				</div>
			{:else}
				<div class="body terminal" bind:this={terminal}>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<pre role="log" tabindex="0">{#each output as { kind, text }, i (i)}<span class={kind}>{text}</span>{/each}</pre>
					{#if output.length === 0}
						<p class="hint">
							{#if phase === 'compiling'}Compiling…{:else if phase === 'running'}Running…{:else}{sample.note ?? ''} Everything runs in your browser. Nothing is sent anywhere.{/if}
						</p>
					{/if}
					{#if phase === 'reading'}
						<form onsubmit={send}>
							<input bind:this={field} bind:value={typed} aria-label="Input for the program" placeholder="Type here, then press Enter" spellcheck="false" autocapitalize="off" autocomplete="off" />
							<button type="submit">Send</button>
							<button type="button" class="plain" onclick={endInput}>End input</button>
						</form>
					{/if}
				</div>
			{/if}
		</section>
	</main>
</div>

<style>
	.all { display: flex; flex-direction: column; height: 100dvh; }
	.top { flex: none; background: var(--coral); }
	h1 { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
	main { flex: 1; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 11fr) minmax(0, 9fr); }
	.bar { grid-column: 1 / -1; display: flex; align-items: end; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--line); background: var(--tint); }
	label { display: grid; gap: 3px; color: var(--soft); font-size: 13px; line-height: 1.3; }
	.arguments { flex: 1; }
	select, input { width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font: 15px "Instrument Sans Variable", system-ui, sans-serif; }
	input { font: 14px var(--mono); }
	::placeholder { color: var(--comment); opacity: 1; }
	button { height: 40px; padding: 0 18px; border: 1px solid transparent; border-radius: 8px; background: var(--ink); color: var(--bg); font: 600 15px "Instrument Sans Variable", system-ui, sans-serif; cursor: pointer; }
	button.plain { border-color: var(--line); background: var(--bg); color: var(--ink); }
	button.run { min-width: 92px; background: var(--coral); color: var(--on-coral); }
	button:hover:not(:disabled) { filter: brightness(1.08); }
	button:disabled { opacity: 0.5; cursor: default; }
	section { display: flex; flex-direction: column; min-height: 0; }
	.result { border-left: 1px solid var(--line); background: var(--tint); }
	.tabs { flex: none; display: flex; overflow-x: auto; padding: 0 8px; border-bottom: 1px solid var(--line); scrollbar-width: thin; }
	.tabs button { flex: none; height: 42px; padding: 0 12px; border: 0; border-radius: 0; background: none; color: var(--soft); font-weight: 500; font-size: 14px; }
	.tabs button[aria-pressed="true"] { color: var(--ink); box-shadow: inset 0 -3px var(--coral); }
	.tabs button:focus-visible { outline-offset: -3px; }
	.body { flex: 1; min-height: 0; }
	.terminal { overflow: auto; padding: 16px 20px; }
	.terminal pre { min-height: 1.65em; overflow: visible; white-space: pre-wrap; overflow-wrap: anywhere; outline-offset: 6px; }
	.err { color: var(--keyword); }
	.typed { color: var(--number); font-weight: 600; }
	.note, .hint { color: var(--soft); }
	.note { font-family: "Instrument Sans Variable", system-ui, sans-serif; }
	.hint { margin: -1.6em 0 0; max-width: 46ch; }
	form { display: flex; gap: 8px; margin-top: 12px; }
	form input { flex: 1; }
	form button { flex: none; }
	.pages { display: flex; flex-direction: column; }
	.pages label { display: flex; align-items: center; gap: 10px; padding: 8px 16px; }
	iframe { flex: 1; border: 0; background: #fff; }
	@media (max-width: 760px) {
		.all { height: auto; }
		main { display: flex; flex-direction: column; }
		.bar { flex-wrap: wrap; position: sticky; top: 0; z-index: 2; }
		.sample { flex: 1 1 100%; }
		.code .body { flex: none; height: 52vh; }
		.result { border: 0; border-top: 1px solid var(--line); }
		.result .body { flex: none; min-height: 160px; max-height: 60vh; }
		.result .pages { height: 60vh; }
	}
	@media (pointer: coarse) { select, input { font-size: 16px; } }
</style>
