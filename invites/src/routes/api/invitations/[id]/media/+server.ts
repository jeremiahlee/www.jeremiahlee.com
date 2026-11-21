import { invitationOr404, relatedGallery } from '#lib/server/api.ts';
import { createMedia, staleUploads } from '#lib/server/db.ts';
import { ApiError, document, endpoint, error, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteMedia, PART_SIZE, partCount, startUpload } from '#lib/server/storage.ts';
import { validateMedia } from '#lib/server/validation.ts';
import type { RequestHandler } from './$types';

/**
 * Starts an upload by one of the invitation's guests. The response's
 * `meta.partSize` and `meta.partCount` say how to split the file for
 * `PUT …/media/{id}/parts/{n}`.
 */
export const POST: RequestHandler = endpoint(async ({ request, url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const resource = await readResource(request, 'media');
	const gallery = await relatedGallery(resource);
	if (gallery.eventId !== invitation.eventId) {
		throw new ApiError(
			404,
			error(404, 'Related gallery not found', 'This invitation’s event has no gallery with that ID.', {
				pointer: '/data/relationships/gallery'
			})
		);
	}
	const input = validateMedia(
		resource.attributes ?? {},
		new Set(invitation.guests.map((guest) => guest.id))
	);

	// Clear out uploads this invitation started long ago and never finished.
	await deleteMedia(await staleUploads(invitation.id));

	const media = await createMedia(gallery.id, invitation.id, input, (id) =>
		startUpload(id, input.contentType, {
			fileName: encodeURIComponent(input.fileName),
			galleryId: gallery.id,
			invitationId: invitation.id,
			guestId: input.guestId
		})
	);
	const serializer = new Serializer(url);
	const viewer = { admin: false, invitationId: invitation.id } as const;
	const self = serializer.mediaUrl(media, viewer);
	return document(
		{
			links: { self },
			data: serializer.media(media, viewer),
			meta: { partSize: PART_SIZE, partCount: partCount(media.size) }
		},
		{ status: 201, headers: { location: self } }
	);
});
