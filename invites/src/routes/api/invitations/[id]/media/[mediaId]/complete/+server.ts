import { invitationOr404, ownMediaOr404 } from '#lib/server/api.ts';
import { completeMedia } from '#lib/server/db.ts';
import { ApiError, document, endpoint, error, isObject, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteMedia, headOriginal, partCount, resumeUpload } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

/** Reads `{ "meta": { "parts": [{ "partNumber": 1, "etag": "…" }, …] } }`. */
async function readParts(request: Request, expected: number): Promise<R2UploadedPart[]> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw new ApiError(400, error(400, 'Invalid JSON', 'The request body is not valid JSON.'));
	}
	const parts = isObject(body) && isObject(body.meta) ? body.meta.parts : undefined;
	const valid =
		Array.isArray(parts) &&
		parts.length === expected &&
		parts.every(
			(part) => isObject(part) && Number.isInteger(part.partNumber) && typeof part.etag === 'string'
		);
	if (!valid) {
		throw new ApiError(
			422,
			error(
				422,
				'Parts required',
				`Send "meta.parts" with the partNumber and etag of all ${expected} parts.`,
				{ pointer: '/meta/parts' }
			)
		);
	}
	return (parts as R2UploadedPart[])
		.map(({ partNumber, etag }) => ({ partNumber, etag }))
		.sort((a, b) => a.partNumber - b.partNumber);
}

/** Finishes an upload once every part is in. The file then appears in the gallery. */
export const POST: RequestHandler = endpoint(async ({ request, url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	let media = await ownMediaOr404(invitation, params.mediaId);
	const serializer = new Serializer(url);
	const viewer = { admin: false, invitationId: invitation.id } as const;

	if (media.upload_id) {
		const parts = await readParts(request, partCount(media.size));
		try {
			await resumeUpload(media.id, media.upload_id).complete(parts);
		} catch (err) {
			console.error(err);
			throw new ApiError(
				422,
				error(422, 'Upload incomplete', 'Some parts of the file are missing. Upload it again.')
			);
		}
		const object = await headOriginal(media.id);
		if (!object || object.size !== media.size) {
			await deleteMedia([media]);
			throw new ApiError(
				422,
				error(422, 'Upload incomplete', 'The uploaded file does not match its size. Upload it again.')
			);
		}
		media = await completeMedia(media.id, object.size);
	}

	return document({ links: { self: serializer.mediaUrl(media, viewer) }, data: serializer.media(media, viewer) });
});
