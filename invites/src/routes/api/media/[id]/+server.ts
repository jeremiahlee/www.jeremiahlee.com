import { mediaOr404 } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { document, endpoint, noContent, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteMedia } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const media = await mediaOr404(params.id);
	return document({ links: { self: url.href }, data: new Serializer(url).media(media, { admin: true }) });
});

export const DELETE: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	await deleteMedia([await mediaOr404(params.id)]);
	return noContent();
});
