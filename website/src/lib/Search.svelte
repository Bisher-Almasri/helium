<script>
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';

	let query = $state('');
	let open = $state(false);
	let sections = $state(null);
	let failed = $state(false);
	let input;
	let box;

	const words = $derived(query.toLowerCase().split(/\s+/).filter(Boolean));

	// A heading counts for more than the text below it.
	function score({ title, page, text }) {
		const [name, all] = [title.toLowerCase(), `${page} ${title} ${text}`.toLowerCase()];
		if (!words.every((word) => all.includes(word))) return 0;
		return words.reduce((sum, word) => sum + (name === word ? 20 : name.includes(word) ? 10 : 1), 0);
	}

	const results = $derived(
		(words.length && sections ? sections : [])
			.map((section) => ({ ...section, score: score(section) }))
			.filter((section) => section.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, 8)
	);

	function excerpt(text) {
		const from = Math.max(0, text.toLowerCase().indexOf(words[0]) - 40);
		return (from > 0 ? '…' : '') + text.slice(from, from + 120);
	}

	async function load() {
		open = true;
		if (sections) return;
		try {
			const response = await fetch(resolve('/search.json'));
			if (!response.ok) throw new Error(response.statusText);
			sections = await response.json();
			failed = false;
		} catch {
			failed = true;
		}
	}

	function onkeydown(event) {
		if (event.key === 'Escape') open = false;
		if (event.key === '/' && !event.metaKey && !event.ctrlKey && document.activeElement !== input) {
			event.preventDefault();
			input.focus();
		}
	}

	// Down and up go through the results.
	function move(event) {
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		const items = [input, ...box.querySelectorAll('a')];
		items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
	}

	afterNavigate(() => {
		open = false;
		query = '';
	});
</script>

<svelte:window {onkeydown} onclick={(event) => !box.contains(event.target) && (open = false)} />

<div class="search" role="search" bind:this={box} onkeydown={move}>
	<input
		bind:this={input}
		bind:value={query}
		onfocus={load}
		oninput={load}
		id="search"
		type="search"
		placeholder="Search"
		aria-label="Search the documentation"
		autocomplete="off"
	/>
	{#if open && words.length}
		<div class="results">
			{#each results as { slug, id, page, title, text } (`${slug}#${id}`)}
				<a href={`${resolve('/docs/[...slug]', { slug })}#${id}`}>
					<strong>{title}</strong>{#if page !== title}<small>{page}</small>{/if}
					<span>{excerpt(text)}</span>
				</a>
			{:else}
				<p>{failed ? "The search couldn't be loaded" : sections ? 'Nothing found' : 'Loading…'}</p>
			{/each}
		</div>
	{/if}
</div>

<style>
	.search { position: relative; }
	input { width: 190px; height: 40px; padding: 0 14px; border: 0; border-radius: 20px; background: #fff; color: #22060e; font: 16px 'Instrument Sans Variable', system-ui, sans-serif; }
	input::placeholder { color: #6d4c56; }
	.results { position: absolute; z-index: 3; right: 0; top: 48px; width: min(420px, calc(100vw - 32px)); max-height: 70vh; overflow-y: auto; padding: 8px; border-radius: 12px; background: var(--bg); color: var(--ink); box-shadow: 0 12px 40px #22060e66; }
	a, p { display: block; margin: 0; padding: 10px 12px; border-radius: 8px; color: inherit; font-size: 16px; line-height: 1.4; text-decoration: none; }
	a:hover, a:focus { background: var(--tint); }
	small { margin-left: 8px; color: var(--link); font-size: 14px; }
	span { display: block; color: var(--soft); font-size: 14px; overflow-wrap: anywhere; }
	@media (max-width: 480px) { input { width: 160px; } }
</style>
