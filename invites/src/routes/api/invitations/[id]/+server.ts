import {
	deleteInvitation,
	findEventById,
	mediaOfInvitation,
	updateInvitation
} from '#lib/server/db.ts';
import { invitationOr404, rejectRelationships } from '#lib/server/api.ts';
import { isAdmin, requireAdmin } from '#lib/server/auth.ts';
import { document, endpoint, noContent, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteFilesOf, deleteMedia } from '#lib/server/storage.ts';
import { validateInvitation } from '#lib/server/validation.ts';
import type { InviteEvent } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/**
 * The invitation ID is the guest's credential, so reading and responding
 * need no other authorization. Only the admin can delete or change
 * `maxGuests`. Removing a guest, or deleting the invitation, deletes uploads.
 */
export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	const query = parseQuery(url, { include: ['event'] });
	const invitation = await invitationOr404(params.id);
	const event = (await findEventById(invitation.eventId)) as InviteEvent;
	const serializer = new Serializer(url);
	const admin = await isAdmin(request);
	return document({
		links: { self: url.href },
		data: serializer.invitation(invitation, event),
		...(query.include.has('event') ? { included: [serializer.event(event, { admin })] } : {})
	});
});

export const PATCH: RequestHandler = endpoint(async ({ request, url, params }) => {
	parseQuery(url);
	const existing = await invitationOr404(params.id);
	const resource = await readResource(request, 'invitations', existing.id);
	rejectRelationships(resource);
	const asGuest = !(await isAdmin(request));
	const input = validateInvitation(resource.attributes ?? {}, { mode: 'update', asGuest, existing });
	// Any save by the invitee is their response.
	if (asGuest) input.respondedAt = new Date().toISOString();

	const invitation = await updateInvitation(existing, input);

	// Removing a guest deletes their uploads.
	if (input.guests) {
		const kept = new Set(input.guests.map((guest) => guest.id));
		const media = await mediaOfInvitation(invitation.id);
		await deleteMedia(media.filter((item) => !kept.has(item.guest_id)));
	}

	const event = (await findEventById(invitation.eventId)) as InviteEvent;
	const serializer = new Serializer(url);
	return document({
		links: { self: serializer.invitationUrl(invitation) },
		data: serializer.invitation(invitation, event)
	});
});

export const DELETE: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const media = await mediaOfInvitation(invitation.id);
	await deleteInvitation(invitation.id);
	await deleteFilesOf(media);
	return noContent();
});
