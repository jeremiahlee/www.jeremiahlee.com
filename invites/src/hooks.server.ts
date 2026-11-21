import type { Handle } from '@sveltejs/kit/hooks';
import { CHALLENGE, isAdmin } from '#lib/server/auth.ts';

const FORM_CONTENT_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

/**
 * CSRF protection, replacing SvelteKit's built-in check (disabled with
 * `csrf.trustedOrigins: ['*']` in vite.config.ts).
 *
 * SvelteKit also rejects any body-less DELETE without a same-origin Origin
 * header, which blocks JSON:API clients and the admin pages' own server-side
 * DELETE calls. Only POST can arrive cross-site without a CORS preflight (from
 * HTML forms or sendBeacon), so only a POST that is form-encoded or has no
 * Content-Type must come from this origin.
 */
function isCrossSiteFormPost(request: Request, selfOrigin: string): boolean {
	if (request.method !== 'POST') return false;
	const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (contentType && !FORM_CONTENT_TYPES.includes(contentType)) return false;
	return request.headers.get('origin') !== selfOrigin;
}

export const handle: Handle = async ({ event, resolve }) => {
	if (isCrossSiteFormPost(event.request, event.url.origin)) {
		return new Response('Cross-site form submissions are forbidden.', {
			status: 403,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
		});
	}

	// Admin pages use HTTP Basic auth. The API checks credentials per endpoint,
	// because guests may read and update their own invitation without them.
	if (event.route.id?.startsWith('/admin') && !(await isAdmin(event.request))) {
		return new Response('Admin credentials required.', {
			status: 401,
			headers: {
				'content-type': 'text/plain; charset=utf-8',
				'www-authenticate': CHALLENGE,
				'cache-control': 'no-store'
			}
		});
	}

	const response = await resolve(event);

	// Invitation URLs are the guests' credentials: never send them to other sites
	// in a Referer, never let search engines index them, and never cache them in
	// shared caches. (`same-origin`, not `no-referrer`: with `no-referrer`,
	// browsers send `Origin: null` on same-site form POSTs, failing the CSRF check.)
	response.headers.set('referrer-policy', 'same-origin');
	response.headers.set('x-robots-tag', 'noindex, nofollow');
	response.headers.set('x-content-type-options', 'nosniff');
	if (!response.headers.has('cache-control')) {
		response.headers.set('cache-control', 'private, no-store');
	}
	return response;
};
