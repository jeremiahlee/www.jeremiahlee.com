import {
	deleteEvent,
	isUniqueViolation,
	listInvitations,
	mediaOfEvent,
	updateEvent
} from '#lib/server/db.ts';
import { eventOr404, rejectRelationships } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import {
	ApiError,
	document,
	endpoint,
	error,
	noContent,
	parseQuery,
	readResource
} from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteFilesOf } from '#lib/server/storage.ts';
import { validateEvent } from '#lib/server/validation.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['invitations'] });
	const event = await eventOr404(params.slug);
	const serializer = new Serializer(url);

	if (!query.include.has('invitations')) {
		return document({ links: { self: url.href }, data: serializer.event(event, { admin: true }) });
	}

	const invitations = await listInvitations([event.id]);
	return document({
		links: { self: url.href },
		data: serializer.event(event, { admin: true, invitations }),
		included: invitations.map((invitation) => serializer.invitation(invitation, event))
	});
});

export const PATCH: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const existing = await eventOr404(params.slug);
	const resource = await readResource(request, 'events', existing.id);
	rejectRelationships(resource);
	const input = validateEvent(resource.attributes ?? {}, 'update', existing);

	try {
		const event = await updateEvent(existing.id, input);
		const serializer = new Serializer(url);
		return document({
			links: { self: serializer.eventUrl(event) },
			data: serializer.event(event, { admin: true })
		});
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

export const DELETE: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const event = await eventOr404(params.slug);
	const media = await mediaOfEvent(event.id);
	await deleteEvent(event.id);
	await deleteFilesOf(media);
	return noContent();
});
