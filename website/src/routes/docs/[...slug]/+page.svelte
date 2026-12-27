<script>
	import { resolve } from '$app/paths';

	let { data } = $props();
	let current = $state('');

	const contents = $derived(data.page.headings.filter(({ depth }) => depth === 2 || depth === 3));

	// The last heading above the upper third of the window is the one being read.
	function follow() {
		let found = '';
		for (const { id } of contents) {
			if (document.getElementById(id).getBoundingClientRect().top > innerHeight / 3) break;
			found = id;
		}
		current = found;
	}
	$effect(follow);
</script>

<svelte:head>
	<title>{data.page.title} · Helium</title>
</svelte:head>
<svelte:window onscroll={follow} />

<div class="columns">
	<main>
		<!-- This is made from the files in docs/ of this repository. -->
		<article>{@html data.page.html}</article>
		<footer>
			{#if data.before}<a href={resolve('/docs/[...slug]', { slug: data.before.slug })}>← {data.before.title}</a>{/if}
			{#if data.after}<a class="after" href={resolve('/docs/[...slug]', { slug: data.after.slug })}>{data.after.title} →</a>{/if}
		</footer>
	</main>
	{#if contents.length > 2}
		<aside aria-label="On this page">
			{#each contents as { id, title, depth } (id)}
				<a href={`#${id}`} class:inner={depth === 3} class:current={current === id}>{title}</a>
			{/each}
		</aside>
	{/if}
</div>

<style>
	.columns { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 48px; }
	main { padding: 36px 0 64px; }
	aside { position: sticky; top: 60px; align-self: start; max-height: calc(100vh - 60px); overflow-y: auto; padding: 36px 4px; }
	aside a { display: block; padding: 5px 10px; border-radius: 6px; color: var(--soft); font-size: 15px; text-decoration: none; overflow-wrap: anywhere; }
	aside a:hover { color: var(--ink); background: var(--tint); }
	aside .inner { padding-left: 24px; }
	aside .current { color: var(--link); font-weight: 600; }
	footer { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 64px; padding-top: 20px; border-top: 1px solid var(--line); font-weight: 600; }
	.after { margin-left: auto; }

	article :global {
		> p, > ul, > ol { max-width: 70ch; }
		h1 { margin: 0 0 24px; font-size: clamp(34px, 5vw, 48px); }
		h2 { margin: 56px 0 14px; font-size: 28px; }
		h3 { margin: 36px 0 10px; font-size: 21px; }
		:is(h1, h2, h3, h4) code { font-size: 0.92em; overflow-wrap: anywhere; }
		pre { margin: 18px 0; padding: 16px 18px; border-radius: 10px; background: var(--tint); }
		pre.output { margin-top: -12px; border: 1px solid var(--line); background: none; }
		:is(p, li, td, th) code { padding: 2px 5px; border-radius: 4px; background: var(--tint); font-size: 0.88em; overflow-wrap: anywhere; }
		.table { overflow-x: auto; margin: 18px 0; }
		table { border-collapse: collapse; font-size: 16px; }
		th, td { padding: 9px 18px 9px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
	}
	@media (max-width: 1100px) { .columns { display: block; } aside { display: none; } }
	@media (max-width: 760px) { main { padding-top: 12px; } }
</style>
