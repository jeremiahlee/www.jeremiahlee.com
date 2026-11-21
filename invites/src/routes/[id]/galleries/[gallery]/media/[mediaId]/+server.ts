import { error } from '@sveltejs/kit';
import { findMedia } from '#lib/server/db.ts';
import { ULID_PATTERN } from '#lib/server/ids.ts';
import { findSlideshow } from '#lib/server/slideshow.ts';
import { originalKey, serveObject } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/** An original upload, for the gallery's public slide show only. */
export const GET: RequestHandler = async ({ request, params }) => {
	const slideshow = await findSlideshow(params.id, params.gallery);
	const media = slideshow && ULID_PATTERN.test(params.mediaId) ? await findMedia(params.mediaId) : null;
	if (!slideshow || !media || media.gallery_id !== slideshow.gallery.id || !media.completed_at) {
		error(404, 'Not found');
	}
	return serveObject(request, originalKey(media.id), { contentType: media.content_type });
};
