<script>
	import '../app.css';
	import { asset } from '$app/paths';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={asset('/logo.svg')} />
</svelte:head>

{@render children()}
