import { createInvitation, listInvitations } from '#lib/server/db.ts';
import { invitationsDocument, relatedEvent } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { document, endpoint, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { validateInvitation } from '#lib/server/validation.ts';
import type { Guest } from '#lib/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ request, url }) => {
	await requireAdmin(request);
	const query = parseQuery(url, { include: ['event'] });
	const serializer = new Serializer(url);
	const { data, included } = await invitationsDocument(
		serializer,
		await listInvitations(),
		query.include.has('event')
	);
	return document({ links: { self: url.href }, data, ...(included ? { included } : {}) });
});

export const POST: RequestHandler = endpoint(async ({ request, url }) => {
	await requireAdmin(request);
	parseQuery(url);
	const resource = await readResource(request, 'invitations');
	const input = validateInvitation(resource.attributes ?? {}, { mode: 'create', asGuest: false });
	const event = await relatedEvent(resource);

	const invitation = await createInvitation(event.id, { ...input, guests: input.guests as Guest[] });
	const serializer = new Serializer(url);
	const self = serializer.invitationUrl(invitation);
	return document(
		{ links: { self }, data: serializer.invitation(invitation, event) },
		{ status: 201, headers: { location: self } }
	);
});
