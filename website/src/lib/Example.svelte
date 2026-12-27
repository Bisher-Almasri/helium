<script>
	// A program from examples.md, with what it shows
	import { highlight } from '#lib/highlight.js';

	let { code, output } = $props();
</script>

<!-- Both only contain what is in this repository. -->
<pre>{@html highlight(code)}</pre>
<pre class="output">{output}</pre>

<style>
	pre { padding: 18px 22px; }
	.output { border-top: 1px solid var(--line); background: var(--tint); color: var(--soft); }
</style>
