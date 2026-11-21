import { error } from '@sveltejs/kit';
import { mediaOr404 } from '#lib/server/api.ts';
import { ApiError } from '#lib/server/jsonapi.ts';
import { originalKey, serveObject } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/** Any uploaded file, for the admin (src/hooks.server.ts checks the credentials). */
export const GET: RequestHandler = async ({ request, params, url }) => {
	try {
		const media = await mediaOr404(params.mediaId);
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
