<script>
	import { resolve } from '$app/paths';
	import Example from '#lib/Example.svelte';
	import Header from '#lib/Header.svelte';
	import text from '#lib/examples.md?raw';

	const examples = [...text.matchAll(/^```he.*\n([^]*?)\n```\n```output\n([^]*?)\n```$/gm)].map(([, code, output]) => ({ code, output }));
	const link = (slug) => resolve('/docs/[...slug]', { slug });
	const play = (id) => `${resolve('/playground')}?try=${id}`;
	const steps = [
		{ title: 'Get the code', lines: ['git clone https://github.com/Bisher-Almasri/helium', 'cd helium'] },
		{ title: 'Build the compiler', lines: ['./bootstrap.sh'], note: 'A few seconds, with nothing to install but clang.' },
		{ title: 'Run a program', lines: [`echo 'println("Hello!")' > hello.he`, './build/helium run hello.he'], result: 'Hello!' }
	];

	let blocks = $state([]);
	let copied = $state({ step: -1, text: '' });

	async function copy(step) {
		let text = 'Copied';
		try {
			await navigator.clipboard.writeText(steps[step].lines.join('\n') + '\n');
		} catch {
			getSelection().selectAllChildren(blocks[step]);
			text = 'Selected';
		}
		copied = { step, text };
		setTimeout(() => { if (copied.step === step) copied = { step: -1, text: '' }; }, 2000);
	}
</script>

<svelte:head>
	<title>Helium programming language</title>
	<meta name="description" content="Helium is a small programming language that compiles to native programs. Pointers that are never null by surprise, errors as values, and a compiler written in itself." />
</svelte:head>

<div class="top">
<svg class="mark" viewBox="0 0 256 256" aria-hidden="true"><path d="M16 32H80V96H128V32H160L240 128L160 224H128V160H80V224H16Z"/></svg>
<Header />
<section class="hero">
<div>
<h1>A small language for fast programs</h1>
<p class="lead">Helium compiles to native code, frees memory for you, and finds your mistakes before the program runs. You can learn it in an afternoon.</p>
<div class="buttons"><a href={play('hello')}>Try it in your browser</a><a href="#start">Get Helium</a></div>
</div>
<div class="program">
<Example {...examples[0]} />
</div>
</section>
</div>
<main>
<section>
<h2>Fewer ways to go wrong</h2>
<p class="lead">The language is small, but the compiler checks what other languages leave to you.</p>
<div class="ideas">
<article>
<div><h3>Pointers aren't null by surprise</h3><p>A <code>*T</code> always points to something. A <code>?*T</code> might not, and the program only compiles once you have checked it. After the check, you use it like any other.</p></div>
<div class="code"><Example {...examples[1]} /></div>
</article>
<article>
<div><h3>Errors are values</h3><p>What can fail returns a <code>Result</code>. A <code>?</code> takes the value out, or passes the error on to the caller. So you see every place where something can go wrong, and nothing is thrown past you.</p></div>
<div class="code"><Example {...examples[2]} /></div>
</article>
<article>
<div><h3>No case is forgotten</h3><p>An enum is one of several things, each with its own values. <code>match</code> takes it apart, and has to handle all of them. Add a variant, and the compiler shows you each place to update.</p></div>
<div class="code"><Example {...examples[3]} /></div>
</article>
</div>
</section>
<section class="itself">
<h2>The compiler is written in Helium</h2>
<p class="lead">All it takes to build is <code>clang</code> and a few seconds. A released compiler builds the new one, which then builds itself twice. If the last two differ by a single byte, the build fails.</p>
<ol class="stages">
<li><strong>Seed</strong><span>the last release, turned into a program by clang</span></li>
<li><strong>Stage 1</strong><span>the new compiler, built by the old one</span></li>
<li><strong>Stage 2</strong><span>built by itself</span></li>
<li><strong>Stage 3</strong><span>has to be identical</span></li>
</ol>
</section>
<section class="tools">
<h2>One program does it all</h2>
<p class="lead">There is nothing else to set up. The editor, the formatter and the compiler share one parser, so they always agree.</p>
<dl>
<div><dt>helium run</dt><dd>Compiles a program and runs it.</dd></div>
<div><dt>helium build</dt><dd>Makes a native program. <code>--release</code> makes it faster, <code>--debug</code> works with <code>lldb</code>.</dd></div>
<div><dt>helium test</dt><dd>Runs the <code>test</code> blocks next to your code.</dd></div>
<div><dt>helium check</dt><dd>Finds all errors at once, without building.</dd></div>
<div><dt>helium fmt</dt><dd>Fixes the layout. It has no options to argue about.</dd></div>
<div><dt>helium doc</dt><dd>Turns comments into pages, like the library's own.</dd></div>
<div><dt>helium lsp</dt><dd>Completion, renaming, hints and fixes for your editor. There is an <a href="https://github.com/Bisher-Almasri/helium/tree/main/editors/vscode">extension for VS Code</a>.</dd></div>
<div><dt>use &lt;std...&gt;</dt><dd>A <a href={link('std')}>library</a> with JSON, CSV, files, maps, dates, hashing and more.</dd></div>
</dl>
</section>
<section class="made">
<h2>Written in Helium</h2>
<p class="lead">Three programs in the repository show what larger code looks like.</p>
<ul>
<li><b>4,865,609</b><h3><a href="https://github.com/Bisher-Almasri/helium/tree/main/examples/chess">A chess engine</a></h3><p>That is how many ways a game can go in its first five half-moves. It counts them in about a second, and plays too.</p><a class="play" href={play('chess')}>Play against it</a></li>
<li><b>1,500</b><h3><a href="https://github.com/Bisher-Almasri/helium/tree/main/examples/query">SQL for CSV files</a></h3><p>With joins, groups and sorting. On this many random queries, it gave the same answers as SQLite.</p><a class="play" href={play('query')}>Ask it something</a></li>
<li><b>486 of 652</b><h3><a href="https://github.com/Bisher-Almasri/helium/tree/main/examples/site">A website generator</a></h3><p>It turns Markdown into pages, with a menu, colored code and a check for broken links. That many examples of the CommonMark specification come out the same.</p><a class="play" href={play('site')}>Make a site</a></li>
</ul>
</section>
<section class="start" id="start">
<div class="grid">
<div>
<h2>Get started</h2>
<p class="lead">Helium runs on macOS and Linux. You need <code>clang</code>: on macOS it comes with <code>xcode-select --install</code>, and on Linux with a package of that name.</p>
<p>Then go on with the <a href={link('tutorial')}>tutorial</a>. Programs that compile with 1.0 will <a href={link('compatibility')}>compile with every 1.x</a>.</p>
</div>
<ol class="steps">
{#each steps as { title, lines, note, result }, i (title)}
<li>
<div class="head"><h3>{title}</h3><button type="button" onclick={() => copy(i)} aria-label="Copy the commands of step {i + 1}">{copied.step === i ? copied.text : 'Copy'}</button></div>
<pre bind:this={blocks[i]}>{#each lines as line, k (k)}{@const [, program, rest] = line.match(/^(\S+)(.*)$/)}<span class="line"><b>{program}</b>{#each rest.split(/('[^']*')/) as part, n (n)}{#if n % 2}<i>{part}</i>{:else}{part}{/if}{/each}</span>{'\n'}{/each}</pre>
{#if result}<p class="result">{result}</p>{/if}
{#if note}<p>{note}</p>{/if}
</li>
{/each}
</ol>
</div>
</section>
</main>
<footer>
<span>Free for noncommercial use, under <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a></span>
<a href="https://github.com/Bisher-Almasri/helium">GitHub</a>
<a href="https://github.com/Bisher-Almasri/helium/releases">Releases</a>
<a href="https://github.com/Bisher-Almasri/helium/blob/main/ROADMAP.md">Roadmap</a>
</footer>

<style>
	/* Everything starts at the same line on the left, however wide the window is. */
	section, footer, .top :global(header) { padding-inline: max(4vw, 16px, (100% - 1240px) / 2); }
	section, footer { padding-block: clamp(56px, 8vw, 112px); }
	h1 { margin: 0 0 20px; font-size: clamp(38px, 5.4vw, 68px); font-weight: 700; letter-spacing: -0.035em; line-height: 1.02; }
	h2 { margin-block: 0 16px; font-size: clamp(30px, 4vw, 46px); }
	h3 { margin: 0 0 10px; font-size: 24px; }
	p { margin: 0 0 16px; max-width: 62ch; }
	.lead { font-size: 19px; }
	.lead code, dd code { white-space: nowrap; }

	.top { position: relative; overflow: clip; background: var(--coral); color: var(--on-coral); }
	.top :focus-visible { outline-color: var(--on-coral); }
	.top .mark { position: absolute; right: -9vw; top: -6vw; width: max(62vw, 560px); fill: #d93559; }
	.hero { position: relative; }
	.hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: clamp(32px, 5vw, 72px); align-items: center; padding-block: clamp(40px, 6vw, 88px) clamp(56px, 8vw, 112px); }
	.top :global(header) { position: relative; z-index: 1; }
	.hero > * { margin: 0; }
	.hero .lead { max-width: 44ch; margin-bottom: 28px; }
	.buttons { display: flex; flex-wrap: wrap; gap: 12px; }
	.buttons a { padding: 0 24px; border: 2px solid var(--on-coral); border-radius: 26px; color: var(--on-coral); font-weight: 600; line-height: 48px; text-decoration: none; }
	.buttons a:first-child { background: var(--on-coral); color: #fff; }
	.buttons a:hover { translate: 0 -2px; }
	.program { border-radius: 14px; overflow: hidden; background: var(--bg); color: var(--ink); box-shadow: 0 30px 60px -20px #22060eaa; }

	.ideas { display: grid; gap: clamp(48px, 6vw, 80px); margin-top: 56px; }
	.ideas article { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(20px, 4vw, 56px); align-items: start; }
	.ideas .code { border-radius: 12px; overflow: hidden; background: var(--tint); }

	.itself { background: var(--on-coral); color: #fbeef1; }
	.itself p { color: #dcbcc5; }
	.stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0; margin-top: 48px; padding: 0; list-style: none; }
	.stages li { position: relative; padding: 24px 40px 24px 28px; background: #3d1220; clip-path: polygon(0 0, calc(100% - 26px) 0, 100% 50%, calc(100% - 26px) 100%, 0 100%, 26px 50%); margin-right: -14px; padding-left: 46px; }
	.stages li:last-child { margin: 0; background: var(--coral); color: var(--on-coral); }
	.stages strong { display: block; font-size: 20px; }
	.stages span { font-size: 15px; line-height: 1.4; display: block; }

	.tools dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 56px; margin-block: 40px 0; }
	.tools dl div { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 16px; padding: 16px 0; border-top: 1px solid var(--line); }
	.tools dt { font: 600 15px/1.7 var(--mono); color: var(--link); }
	.tools dd { margin: 0; }

	.made { background: var(--tint); }
	.made ul { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px; margin-block: 40px 0; padding: 0; list-style: none; }
	.made b { display: block; font-size: clamp(38px, 5vw, 60px); line-height: 1.1; letter-spacing: -0.03em; color: var(--link); }
	.made h3 { margin-top: 6px; }
	.made li { display: flex; flex-direction: column; align-items: start; }
	.play { margin-top: auto; padding: 0 20px; border: 2px solid var(--link); border-radius: 22px; font-weight: 600; line-height: 40px; text-decoration: none; }
	.play:hover { background: var(--link); color: var(--bg); }

	.start { background: var(--coral); color: var(--on-coral); }
	.start :focus-visible { outline-color: var(--on-coral); }
	.start .grid > div a { color: inherit; font-weight: 600; }
	.start .grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(28px, 5vw, 72px); align-items: center; }
	.steps { counter-reset: step; margin: 0; padding: 0; border-radius: 16px; overflow: hidden; list-style: none; background: #12070b; color: #fbeef1; box-shadow: 0 24px 48px -24px #22060e99; }
	.steps li { position: relative; counter-increment: step; padding: 20px 24px 22px 72px; }
	.steps li + li { border-top: 1px solid #341a22; }
	.steps li::before { content: counter(step); position: absolute; left: 24px; top: 24px; width: 30px; border-radius: 50%; background: var(--coral); color: var(--on-coral); font-size: 15px; font-weight: 700; line-height: 30px; text-align: center; }
	.steps .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
	.steps h3 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
	.steps button { min-height: 38px; padding: 0 14px; border: 1px solid #5a2c39; border-radius: 19px; background: none; color: #ff9db2; font: 600 14px "Instrument Sans Variable", system-ui, sans-serif; cursor: pointer; }
	.steps :focus-visible { outline-color: #ff8ba4; }
	.steps button:hover { background: #2a121a; }
	.steps pre { padding: 6px 0 0; line-height: 1.8; color: #e3c3cb; }
	.steps pre b { color: #ff8ba4; font-weight: 600; }
	.steps pre i { color: #ffc78a; font-style: normal; }
	.steps p { margin: 6px 0 0; color: #b9959f; font-size: 15px; }
	.steps .result { font: 14px/1.8 var(--mono); }
	footer { display: flex; flex-wrap: wrap; gap: 8px 28px; padding-block: 32px; font-size: 15px; }
	footer span { margin-right: auto; color: var(--soft); }
	@media (max-width: 860px) {
	    .hero, .ideas article, .start .grid, .tools dl, .made ul { grid-template-columns: minmax(0, 1fr); }
	    .stages { grid-template-columns: minmax(0, 1fr); gap: 8px; }
	    .stages li, .stages li:last-child { clip-path: none; margin: 0; padding: 18px 20px; border-radius: 8px; }
	    .hero { padding-top: 24px; }
	}
	@media (max-width: 480px) { :global(pre) { font-size: 13px; } .steps li { padding: 18px 16px 20px 58px; } .steps li::before { left: 14px; top: 21px; } .steps pre { white-space: pre-wrap; overflow-wrap: anywhere; } .tools dl div { grid-template-columns: 1fr; gap: 0; } }
</style>
