import { listInvitations } from '#lib/server/db.ts';
import { eventOr404 } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { document, endpoint, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { RequestHandler } from './$types';

/** Related resource endpoint: the invitations for one event. */
export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['event'] });
	const event = await eventOr404(params.slug);
	const serializer = new Serializer(url);
	const invitations = await listInvitations([event.id]);
	return document({
		links: { self: url.href },
		data: invitations.map((invitation) => serializer.invitation(invitation, event)),
		...(query.include.has('event') ? { included: [serializer.event(event, { admin: true })] } : {})
	});
});
