import { eventOr404 } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { listInvitations, listLogEntries } from '#lib/server/db.ts';
import { document, endpoint, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { RequestHandler } from './$types';

/** The history logs of all of an event's invitations, oldest first. Admin only. */
export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const event = await eventOr404(params.slug);
	const invitations = await listInvitations([event.id]);
	const entries = await listLogEntries(invitations.map((invitation) => invitation.id));
	const serializer = new Serializer(url);
	return document({ links: { self: url.href }, data: entries.map((entry) => serializer.logEntry(entry)) });
});
