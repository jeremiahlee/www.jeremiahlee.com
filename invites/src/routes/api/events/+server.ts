import { createEvent, isUniqueViolation, listEvents } from '#lib/server/db.ts';
import { EVENT_SORT_FIELDS, eventsDocument, rejectRelationships, sortEvents } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { ApiError, document, endpoint, error, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { validateEvent } from '#lib/server/validation.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ request, url }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['invitations'], sort: EVENT_SORT_FIELDS });
	const serializer = new Serializer(url);
	const events = sortEvents(await listEvents(), query.sort);
	const { data, included } = await eventsDocument(serializer, events, query.include.has('invitations'));
	return document({ links: { self: url.href }, data, ...(included ? { included } : {}) });
});

export const POST: RequestHandler = endpoint(async ({ request, url }) => {
	await requireAdmin(request);
	parseQuery(url);
	const resource = await readResource(request, 'events');
	rejectRelationships(resource);
	const input = validateEvent(resource.attributes ?? {}, 'create');

	try {
		const event = await createEvent(input as Parameters<typeof createEvent>[0]);
		const serializer = new Serializer(url);
		const self = serializer.eventUrl(event);
		return document(
			{ links: { self }, data: serializer.event(event, { admin: true }) },
			{ status: 201, headers: { location: self } }
		);
	} catch (err) {
		if (isUniqueViolation(err, 'events.slug')) {
			throw new ApiError(
				409,
				error(409, 'Slug taken', `Another event already uses the slug "${input.slug}".`, {
					pointer: '/data/attributes/slug'
				})
			);
		}
		throw err;
	}
});
