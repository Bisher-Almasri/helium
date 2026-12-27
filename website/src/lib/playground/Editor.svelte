<script>
	// A text field with colored text behind it
	import { escape, highlight } from '#lib/highlight.js';

	let { value = $bindable(), name, onrun } = $props();

	let area;
	const html = $derived(name.endsWith('.he') ? highlight(value) : escape(value));
	const lines = $derived(value.split('\n').length);

	// Like typing, so that it can be undone
	const insert = (text) => document.execCommand('insertText', false, text);

	function keydown(event) {
		if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			onrun();
			return;
		}
		if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
		const start = value.lastIndexOf('\n', area.selectionStart - 1) + 1;
		const before = value.slice(start, area.selectionStart);
		if (event.key === 'Tab' && !event.shiftKey && !escaped) {
			event.preventDefault();
			insert(' '.repeat(4 - (before.length % 4)));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			insert('\n' + before.match(/^ */)[0] + (/[{[(]\s*$/.test(before) ? '    ' : ''));
		}
		// Escape and then Tab leaves the field, for those who don't use a mouse.
		if (event.key !== 'Shift') escaped = event.key === 'Escape';
	}
	let escaped = false;
</script>

<div class="scroll">
	<div class="numbers" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</div>
	<div class="area">
		<pre aria-hidden="true">{@html html}{'\n'}</pre>
		<textarea
			bind:this={area} bind:value onkeydown={keydown} aria-label={name}
			spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"
		></textarea>
	</div>
</div>

<style>
	.scroll { display: flex; height: 100%; overflow: auto; font: 14px/1.65 var(--mono); font-variant-ligatures: none; tab-size: 4; }
	.numbers { position: sticky; left: 0; z-index: 1; flex: none; padding: 16px 12px 16px 16px; height: max-content; min-height: 100%; background: var(--bg); color: var(--comment); text-align: right; white-space: pre; user-select: none; }
	.area { position: relative; flex: 1 0 auto; height: max-content; min-height: 100%; }
	pre, textarea { margin: 0; padding: 16px 24px 16px 6px; border: 0; font: inherit; font-variant-ligatures: none; letter-spacing: normal; white-space: pre; tab-size: 4; }
	pre { overflow: visible; pointer-events: none; }
	textarea { position: absolute; inset: 0; width: 100%; height: 100%; resize: none; overflow: hidden; outline: none; background: none; color: transparent; caret-color: var(--ink); }
	textarea::selection { background: color-mix(in srgb, var(--coral) 35%, transparent); color: transparent; }
	/* iOS zooms in on fields with smaller text. */
	@media (pointer: coarse) { .scroll { font-size: 16px; } }
</style>
