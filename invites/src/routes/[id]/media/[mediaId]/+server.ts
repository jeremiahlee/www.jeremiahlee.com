import { error } from '@sveltejs/kit';
import { invitationOr404, visibleMediaOr404 } from '#lib/server/api.ts';
import { ApiError } from '#lib/server/jsonapi.ts';
import { originalKey, serveObject } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/** An uploaded file, for guests who may see it. `?download` saves it instead of opening it. */
export const GET: RequestHandler = async ({ request, params, url }) => {
	try {
		const invitation = await invitationOr404(params.id);
		const media = await visibleMediaOr404(invitation, params.mediaId);
		if (!media.completed_at) error(404, 'Not found');
		return serveObject(request, originalKey(media.id), {
			contentType: media.content_type,
			fileName: media.file_name,
			download: url.searchParams.has('download')
		});
	} catch (err) {
		if (err instanceof ApiError) error(err.status, err.message);
		throw err;
	}
};
