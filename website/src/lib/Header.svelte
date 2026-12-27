<script>
	import { asset, resolve } from '$app/paths';
	import Search from '#lib/Search.svelte';

	const link = (slug) => resolve('/docs/[...slug]', { slug });
</script>

<header>
	<a class="brand" href={resolve('/')}><img src={asset('/logo.svg')} alt="" width="28" height="28" />Helium</a>
	<nav aria-label="Main">
		<a href={link('tutorial')}>Tutorial</a>
		<a href={link('reference')}>Reference</a>
		<a href={link('std')}>Library</a>
		<a href={resolve('/playground')}>Playground</a>
		<a href="https://github.com/Bisher-Almasri/helium">GitHub</a>
	</nav>
	<Search />
</header>

<style>
	header { display: flex; align-items: center; flex-wrap: wrap; gap: 0 22px; padding: 8px max(4vw, 16px); color: var(--on-coral); }
	header :global(:focus-visible) { outline-color: var(--on-coral); }
	nav { display: flex; gap: 22px; }
	a { color: inherit; font-size: 16px; font-weight: 500; line-height: 44px; text-decoration: none; }
	a:hover { text-decoration: underline; }
	.brand { display: flex; align-items: center; gap: 10px; margin-right: auto; font-size: 20px; font-weight: 700; }
	.brand img { filter: brightness(0); }
	@media (max-width: 760px) { nav { order: 3; flex-basis: 100%; justify-content: space-between; gap: 6px; } }
	@media (max-width: 420px) { nav a { font-size: 15px; } }
</style>
