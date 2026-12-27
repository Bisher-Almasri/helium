import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			// GitHub Pages serves the site from a directory, such as /helium.
			paths: { base: process.env.BASE_PATH ?? '' }
		})
	],
	// The documentation is outside of this directory.
	server: { fs: { allow: ['..'] } }
});
