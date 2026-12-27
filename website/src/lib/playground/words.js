/** Splits arguments like a shell does: at spaces that aren't in quotes. */
export function words(text) {
	const found = [];
	for (const [whole] of text.matchAll(/(?:"(?:[^"\\]|\\.)*"|'[^']*'|\\.|[^\s"'\\])+|["'\\]\S*/g)) {
		found.push(whole.replace(/"((?:[^"\\]|\\.)*)"|'([^']*)'|\\(.)/g, (_, double, single, escaped) => double?.replace(/\\(["\\])/g, '$1') ?? single ?? escaped));
	}
	return found;
}
