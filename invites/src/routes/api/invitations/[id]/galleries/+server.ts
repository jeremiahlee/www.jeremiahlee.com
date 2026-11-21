import { galleriesDocument, invitationOr404 } from '#lib/server/api.ts';
import { findEventById, listGalleries } from '#lib/server/db.ts';
import { document, endpoint, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { InviteEvent } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/**
 * The galleries of the invitation's event. `include=media` adds the uploads
 * this invitation may see: its own guests' uploads in every gallery, and
 * everyone's uploads in galleries visible to the whole event.
 */
export const GET: RequestHandler = endpoint(async ({ url, params }) => {
	const query = parseQuery(url, { include: ['media'] });
	const invitation = await invitationOr404(params.id);
	const event = (await findEventById(invitation.eventId)) as InviteEvent;
	const { data, included } = await galleriesDocument(
		new Serializer(url),
		event,
		await listGalleries(event.id),
		{ admin: false, invitationId: invitation.id },
		query.include.has('media')
	);
	return document({ links: { self: url.href }, data, ...(included ? { included } : {}) });
});
