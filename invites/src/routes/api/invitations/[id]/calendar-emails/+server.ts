import { invitationOr404, rejectRelationships } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { calendarDescription, calendarFile, ORGANIZER } from '#lib/server/calendar.ts';
import {
	addLogEntry,
	findEventById,
	nextCalendarSequence,
	recordCalendarEmail
} from '#lib/server/db.ts';
import { EmailError, sendEmail } from '#lib/server/email.ts';
import { ApiError, document, endpoint, error, parseQuery, readResource } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { InviteEvent } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/**
 * Emails one guest the event's calendar file (an iCalendar PUBLISH) and their
 * invitation's RSVP link. Admin only. Each attempt adds a line to the
 * invitation's history log. The guest's SEQUENCE goes up only when the email
 * is sent.
 */
export const POST: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const resource = await readResource(request, 'calendarEmails');
	rejectRelationships(resource);

	const pointer = '/data/attributes/guestId';
	const guestId = resource.attributes?.guestId;
	const guest = invitation.guests.find((candidate) => candidate.id === guestId);
	if (!guest) {
		throw new ApiError(
			422,
			error(422, 'Unknown guest', 'guestId must be the id of a guest on this invitation.', { pointer })
		);
	}
	if (!guest.email) {
		throw new ApiError(422, error(422, 'No email address', `${guest.name} has no email address.`, { pointer }));
	}

	const event = (await findEventById(invitation.eventId)) as InviteEvent;
	const serializer = new Serializer(url);
	const description = calendarDescription(event, serializer.rsvpUrl(invitation));
	const sequence = await nextCalendarSequence(invitation.id, guest.id);
	const recipient = `${guest.name} <${guest.email}>`;

	try {
		await sendEmail({
			from: ORGANIZER,
			to: { name: guest.name, email: guest.email },
			subject: event.title,
			text: description,
			attachment: {
				fileName: `${event.slug}.ics`,
				contentType: 'text/calendar',
				// Required by iMIP (RFC 6047 §2.4) and must match the file's METHOD.
				parameters: { method: 'PUBLISH' },
				content: calendarFile({ event, description, sequence })
			}
		});
	} catch (err) {
		const reason = err instanceof EmailError ? err.message : 'Unexpected error.';
		if (!(err instanceof EmailError)) console.error(err);
		await addLogEntry({
			invitationId: invitation.id,
			guestId: guest.id,
			kind: 'calendarEmailFailed',
			message: `Could not email the calendar file to ${recipient}. ${reason}`.slice(0, 1000)
		});
		throw new ApiError(502, error(502, 'Email not sent', `Could not email ${recipient}. ${reason}`));
	}

	const entry = await recordCalendarEmail(sequence, {
		invitationId: invitation.id,
		guestId: guest.id,
		kind: 'calendarEmailSent',
		message: `Emailed the calendar file to ${recipient} (SEQUENCE ${sequence}).`
	});

	return document(
		{
			data: {
				type: 'calendarEmails',
				id: entry.id,
				attributes: {
					guestId: guest.id,
					to: guest.email,
					subject: event.title,
					sequence,
					message: entry.message,
					sentAt: entry.createdAt
				},
				relationships: {
					invitation: {
						data: { type: 'invitations', id: invitation.id },
						links: { related: serializer.invitationUrl(invitation) }
					}
				}
			}
		},
		{ status: 201 }
	);
});
