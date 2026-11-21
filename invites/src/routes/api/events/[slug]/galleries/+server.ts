import { eventOr404, galleriesDocument } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { listGalleries } from '#lib/server/db.ts';
import { document, endpoint, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { RequestHandler } from './$types';

/** An event's galleries, oldest first. `include=media` adds every finished upload. */
export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['media'] });
	const event = await eventOr404(params.slug);
	const { data, included } = await galleriesDocument(
		new Serializer(url),
		event,
		await listGalleries(event.id),
		{ admin: true },
		query.include.has('media')
	);
	return document({ links: { self: url.href }, data, ...(included ? { included } : {}) });
});
