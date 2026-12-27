import { json } from '@sveltejs/kit';
import { sections } from '#lib/docs.server.js';

export const prerender = true;
export const GET = () => json(sections);
