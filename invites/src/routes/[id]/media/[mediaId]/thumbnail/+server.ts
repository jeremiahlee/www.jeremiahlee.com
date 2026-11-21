import { error } from '@sveltejs/kit';
import { invitationOr404, visibleMediaOr404 } from '#lib/server/api.ts';
import { ApiError } from '#lib/server/jsonapi.ts';
import { serveObject, thumbnailKey } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/** An upload's JPEG preview, for guests who may see the upload. */
export const GET: RequestHandler = async ({ request, params }) => {
	try {
		const invitation = await invitationOr404(params.id);
		const media = await visibleMediaOr404(invitation, params.mediaId);
		if (!media.has_thumbnail) error(404, 'Not found');
		return serveObject(request, thumbnailKey(media.id), { contentType: 'image/jpeg' });
	} catch (err) {
		if (err instanceof ApiError) error(err.status, err.message);
		throw err;
	}
};
