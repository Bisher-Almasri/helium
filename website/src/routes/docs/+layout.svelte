<script>
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Header from '#lib/Header.svelte';

	let { data, children } = $props();

	const guides = $derived(data.pages.filter(({ slug }) => !slug.startsWith('std')));
	const library = $derived(data.pages.filter(({ slug }) => slug.startsWith('std')));
</script>

{#snippet links(pages)}
	{#each pages as { slug, title } (slug)}
		<a href={resolve('/docs/[...slug]', { slug })} aria-current={page.params.slug === slug ? 'page' : undefined}>{title}</a>
	{/each}
{/snippet}

<div class="bar"><Header /></div>
<div class="page">
	<nav aria-label="Documentation">
		{@render links(guides)}
		<h2>Library</h2>
		{@render links(library)}
	</nav>
	{@render children()}
</div>

<style>
	.bar { position: sticky; top: 0; z-index: 2; background: var(--coral); }
	.page { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 48px; max-width: 1320px; margin: 0 auto; padding: 0 max(3vw, 16px); }
	nav { position: sticky; top: 60px; align-self: start; max-height: calc(100vh - 60px); overflow-y: auto; padding: 36px 4px; }
	nav a { display: block; padding: 5px 10px; border-radius: 6px; color: var(--soft); font-size: 15px; text-decoration: none; }
	nav a:hover { color: var(--ink); background: var(--tint); }
	nav a[aria-current] { background: var(--coral); color: var(--on-coral); font-weight: 600; }
	h2 { margin: 22px 10px 6px; font-size: 15px; letter-spacing: 0; }
	@media (max-width: 760px) {
		.bar { position: static; }
		.page { display: block; }
		nav { position: static; display: flex; gap: 4px; max-height: none; overflow-x: auto; padding: 14px 0; }
		nav a { flex: none; }
		h2 { display: none; }
	}
</style>
