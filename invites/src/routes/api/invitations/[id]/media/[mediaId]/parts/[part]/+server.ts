import { invitationOr404, ownMediaOr404 } from '#lib/server/api.ts';
import { ApiError, document, endpoint, error, parseQuery } from '#lib/server/jsonapi.ts';
import { partCount, partLength, resumeUpload } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/**
 * Uploads part `n` (from 1) of a file as the raw request body. Every part is
 * `partSize` bytes except the last, which holds the rest. Returns the part's
 * `etag` in `meta`, to send when completing the upload.
 */
export const PUT: RequestHandler = endpoint(async ({ request, url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const media = await ownMediaOr404(invitation, params.mediaId);
	if (!media.upload_id) {
		throw new ApiError(409, error(409, 'Upload finished', 'This file has already been uploaded.'));
	}

	const part = Number(params.part);
	const parts = partCount(media.size);
	if (!Number.isInteger(part) || part < 1 || part > parts) {
		throw new ApiError(404, error(404, 'Not Found', `This upload has parts 1 to ${parts}.`));
	}
	const expected = partLength(media.size, part);
	const declared = request.headers.get('content-length');
	if (declared !== null && Number(declared) !== expected) {
		throw new ApiError(
			422,
			error(422, 'Wrong part size', `Part ${part} must be exactly ${expected} bytes.`, {
				header: 'Content-Length'
			})
		);
	}
	const body = await request.arrayBuffer();
	if (body.byteLength !== expected) {
		throw new ApiError(422, error(422, 'Wrong part size', `Part ${part} must be exactly ${expected} bytes.`));
	}

	const uploaded = await resumeUpload(media.id, media.upload_id).uploadPart(part, body);
	return document({ meta: { partNumber: uploaded.partNumber, etag: uploaded.etag } });
});
