const words =
	'auto|bool|break|byte|c_double|c_func|c_int|const|continue|elif|else|enum|exit|extern|false|float|fn|for|func|if|in|int|let|list|match|new|null|print|println|pub|string|struct|test|true|use|void|while';
const token = new RegExp(`(//.*)|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)')|\\b(${words})\\b|\\b(\\d[\\d.]*)`, 'g');
const kinds = ['comment', 'text', 'keyword', 'number'];

export const escape = (text) =>
	text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Turns Helium code into HTML with colors. */
export function highlight(code) {
	let out = '';
	let end = 0;
	for (const found of code.matchAll(token)) {
		const kind = kinds[found.slice(1).findIndex((group) => group !== undefined)];
		out += `${escape(code.slice(end, found.index))}<span class="${kind}">${escape(found[0])}</span>`;
		end = found.index + found[0].length;
	}
	return out + escape(code.slice(end));
}
