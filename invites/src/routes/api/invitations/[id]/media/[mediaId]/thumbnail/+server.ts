import { invitationOr404, ownMediaOr404 } from '#lib/server/api.ts';
import { setMediaThumbnail } from '#lib/server/db.ts';
import { ApiError, endpoint, error, noContent, parseQuery } from '#lib/server/jsonapi.ts';
import { putThumbnail } from '#lib/server/storage.ts';
import { LIMITS } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const tooLarge = () =>
	new ApiError(
		413,
		error(413, 'Thumbnail too large', `Thumbnails must be ${LIMITS.thumbnailBytes / 1e6} MB or smaller.`)
	);

/** Sets the upload's preview: a small JPEG sent as the raw request body. */
export const PUT: RequestHandler = endpoint(async ({ request, url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const media = await ownMediaOr404(invitation, params.mediaId);

	if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'image/jpeg') {
		throw new ApiError(
			415,
			error(415, 'Unsupported Media Type', 'Send the thumbnail as image/jpeg.', { header: 'Content-Type' })
		);
	}
	if (Number(request.headers.get('content-length') ?? 0) > LIMITS.thumbnailBytes) throw tooLarge();
	const jpeg = await request.arrayBuffer();
	if (jpeg.byteLength > LIMITS.thumbnailBytes) throw tooLarge();
	const bytes = new Uint8Array(jpeg, 0, Math.min(3, jpeg.byteLength));
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
		throw new ApiError(422, error(422, 'Invalid thumbnail', 'The thumbnail is not a JPEG image.'));
	}

	await putThumbnail(media.id, jpeg);
	await setMediaThumbnail(media.id);
	return noContent();
});
