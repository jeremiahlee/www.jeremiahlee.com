import {
	galleriesDocument,
	galleryOr404,
	gallerySlugConflict,
	rejectRelationships
} from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { deleteGallery, findEventById, mediaOfGallery, updateGallery } from '#lib/server/db.ts';
import { document, endpoint, noContent, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteFilesOf } from '#lib/server/storage.ts';
import { validateGallery } from '#lib/server/validation.ts';
import type { InviteEvent } from '#lib/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['media'] });
	const gallery = await galleryOr404(params.id);
	const event = (await findEventById(gallery.eventId)) as InviteEvent;
	const { data, included } = await galleriesDocument(
		new Serializer(url),
		event,
		[gallery],
		{ admin: true },
		query.include.has('media')
	);
	return document({ links: { self: url.href }, data: data[0], ...(included ? { included } : {}) });
});

export const PATCH: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const existing = await galleryOr404(params.id);
	const resource = await readResource(request, 'galleries', existing.id);
	rejectRelationships(resource);
	const input = validateGallery(resource.attributes ?? {}, 'update');

	const gallery = await updateGallery(existing.id, input).catch((err: unknown) =>
		gallerySlugConflict(err, input.slug)
	);
	const event = (await findEventById(gallery.eventId)) as InviteEvent;
	const serializer = new Serializer(url);
	return document({
		links: { self: serializer.galleryUrl(gallery) },
		data: serializer.gallery(gallery, event, { admin: true })
	});
});

/** Deletes the gallery and every file uploaded to it. */
export const DELETE: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const gallery = await galleryOr404(params.id);
	const media = await mediaOfGallery(gallery.id);
	await deleteGallery(gallery.id);
	await deleteFilesOf(media);
	return noContent();
});
