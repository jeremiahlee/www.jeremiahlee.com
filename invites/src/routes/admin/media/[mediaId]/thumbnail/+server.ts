import { error } from '@sveltejs/kit';
import { mediaOr404 } from '#lib/server/api.ts';
import { ApiError } from '#lib/server/jsonapi.ts';
import { serveObject, thumbnailKey } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, params }) => {
	try {
		const media = await mediaOr404(params.mediaId);
		if (!media.has_thumbnail) error(404, 'Not found');
		return serveObject(request, thumbnailKey(media.id), { contentType: 'image/jpeg' });
	} catch (err) {
		if (err instanceof ApiError) error(err.status, err.message);
		throw err;
	}
};
