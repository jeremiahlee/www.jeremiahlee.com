import { gallerySlugConflict, relatedEvent } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { createGallery } from '#lib/server/db.ts';
import { document, endpoint, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { validateGallery } from '#lib/server/validation.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async ({ request, url }) => {
	await requireAdmin(request);
	parseQuery(url);
	const resource = await readResource(request, 'galleries');
	const input = validateGallery(resource.attributes ?? {}, 'create');
	const event = await relatedEvent(resource);

	const gallery = await createGallery(event.id, input as Parameters<typeof createGallery>[1]).catch(
		(err: unknown) => gallerySlugConflict(err, input.slug)
	);
	const serializer = new Serializer(url);
	const self = serializer.galleryUrl(gallery);
	return document(
		{ links: { self }, data: serializer.gallery(gallery, event, { admin: true }) },
		{ status: 201, headers: { location: self } }
	);
});
