import { error } from '@sveltejs/kit';
import { pages } from '#lib/docs.server.js';

export const entries = () => pages.map(({ slug }) => ({ slug }));

export function load({ params }) {
	const index = pages.findIndex((page) => page.slug === params.slug);
	if (index === -1) error(404, 'There is no such page');
	const link = (page) => page && { slug: page.slug, title: page.title };
	return { page: pages[index], before: link(pages[index - 1]), after: link(pages[index + 1]) };
}
