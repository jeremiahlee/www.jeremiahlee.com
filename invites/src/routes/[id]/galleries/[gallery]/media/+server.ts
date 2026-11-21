import { json } from '@sveltejs/kit';
import { findSlideshow, slideItems } from '#lib/server/slideshow.ts';
import type { RequestHandler } from './$types';

/**
 * The slide show's uploads as JSON, which the running slide show re-reads
 * every minute to pick up new and deleted uploads. 404 once it is turned off.
 */
export const GET: RequestHandler = async ({ params, url }) => {
	const slideshow = await findSlideshow(params.id, params.gallery);
	if (!slideshow) return json({ items: [] }, { status: 404, headers: { 'cache-control': 'no-store' } });
	return json({ items: await slideItems(slideshow, url) }, { headers: { 'cache-control': 'no-store' } });
};
