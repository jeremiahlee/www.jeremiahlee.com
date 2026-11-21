import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { BASE_PATH } from './src/lib/config.ts';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			paths: {
				base: BASE_PATH,
				relative: false
			},
			// Replaced by a narrower check in src/hooks.server.ts that still blocks
			// cross-site form POSTs but allows body-less API DELETE requests.
			csrf: {
				trustedOrigins: ['*']
			},
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// 'unsafe-hashes' + this hash allows only the inline style on
					// SvelteKit's visually hidden route announcer.
					'style-src': [
						'self',
						'unsafe-hashes',
						'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='
					],
					// https: allows each event's background image, wherever it is hosted.
					// blob: lets the browser read a chosen photo or video to make its thumbnail.
					'img-src': ['self', 'data:', 'https:', 'blob:'],
					'media-src': ['self', 'blob:'],
					// The playlist's Spotify player.
					'frame-src': ['https://open.spotify.com'],
					'connect-src': ['self'],
					'form-action': ['self'],
					'base-uri': ['none'],
					'object-src': ['none'],
					'frame-ancestors': ['none']
				}
			}
		})
	]
});
