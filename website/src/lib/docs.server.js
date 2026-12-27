// Turns the Markdown files in docs/ into pages.
import { posix } from 'node:path';
import { resolve } from '$app/paths';
import { Marked } from 'marked';
import { escape, highlight } from '#lib/highlight.js';

const github = 'https://github.com/Bisher-Almasri/helium';
const files = import.meta.glob('../../../docs/**/*.md', { query: '?raw', import: 'default', eager: true });
const titles = { tutorial: 'Tutorial', reference: 'Reference', compatibility: 'Compatibility', std: 'Overview' };

const slugOf = (path) => path.replace(/(^|\/)README\.md$/, '').replace(/\.md$/, '');
const sources = new Map(
	Object.entries(files).map(([path, text]) => {
		const file = path.replace('../../../docs/', '');
		return [slugOf(file), { file, text }];
	})
);

const plain = (html) =>
	html
		.replace(/<[^>]*>/g, '')
		.replace(/&(lt|gt|quot|amp|#39);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', amp: '&', '#39': "'" })[name]);

function link(file, href) {
	if (/^(https?:|#)/.test(href)) return href;
	const [path, hash] = href.split('#');
	const target = posix.join('docs', posix.dirname(file), path);
	const end = hash ? `#${hash}` : '';
	if (!target.startsWith('docs/')) return target === 'README.MD' ? `${github}${end}` : `${github}/tree/main/${target}${end}`;
	const slug = slugOf(target.slice(5));
	if (!sources.has(slug)) throw new Error(`docs/${file}: \`${href}\` leads nowhere`);
	return resolve('/docs/[...slug]', { slug }) + end;
}

function render({ file, text }) {
	const headings = [];
	const ids = new Map();
	const marked = new Marked({
		renderer: {
			heading({ tokens, depth }) {
				const html = this.parser.parseInline(tokens);
				const title = plain(html);
				// The same ids as on GitHub, since the files link to those
				let id = title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
				const count = ids.get(id) ?? 0;
				ids.set(id, count + 1);
				if (count > 0) id += `-${count}`;
				headings.push({ id, title, depth });
				return `<h${depth} id="${id}">${html}</h${depth}>\n`;
			},
			code({ text, lang = '' }) {
				const html = /^he\b/.test(lang) ? highlight(text) : escape(text);
				return `<pre class="${lang === 'output' ? 'output' : 'code'}"><code>${html}</code></pre>\n`;
			},
			link({ href, tokens }) {
				return `<a href="${escape(link(file, href))}">${this.parser.parseInline(tokens)}</a>`;
			},
			table(token) {
				const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`;
				const body = token.rows.map((cells) => row(cells, 'td')).join('');
				return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${body}</tbody></table></div>\n`;
			}
		}
	});
	return { html: marked.parse(text), headings };
}

const order = Object.keys(titles);
const rank = (slug) => (order.includes(slug) ? order.indexOf(slug) : order.length);

/** All pages, in the order of the navigation */
export const pages = [...sources]
	.map(([slug, source]) => {
		const { html, headings } = render(source);
		return { slug, title: titles[slug] ?? headings[0].title, html, headings };
	})
	.sort((a, b) => rank(a.slug) - rank(b.slug) || a.slug.localeCompare(b.slug));

/** What the search looks through: the text below each heading */
export const sections = pages.flatMap(({ slug, title, html }) =>
	html
		.split(/(?=<h[1-4] id=)/)
		.filter((part) => part.startsWith('<h'))
		.map((part) => {
			const [, id, heading, text] = part.match(/^<h\d id="([^"]*)">(.*?)<\/h\d>([^]*)$/);
			return { slug, id, page: title, title: plain(heading), text: plain(text).replace(/\s+/g, ' ').trim() };
		})
);
