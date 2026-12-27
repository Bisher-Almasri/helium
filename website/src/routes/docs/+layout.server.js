import { pages } from '#lib/docs.server.js';

export const load = () => ({ pages: pages.map(({ slug, title }) => ({ slug, title })) });
