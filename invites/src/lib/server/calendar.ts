import { BASE_PATH } from '#lib/config.ts';
import { formatEventRange } from '#lib/datetime.ts';
import type { InviteEvent } from '#lib/types.ts';

/**
 * The calendar file a guest is emailed: an iCalendar PUBLISH (RFC 5546
 * §3.2.1), which adds the event to the guest's calendar for information only.
 * It is not a meeting request, so it has no ATTENDEE and asks for no reply.
 */

export const ORGANIZER = { name: 'Jeremiah Lee', email: 'hello@jeremiahlee.com' } as const;

const PRODID = '-//jeremiahlee.com//Invites//EN';

/**
 * The event's iCalendar UID, e.g. https://www.jeremiahlee.com/invites/01J…
 * Every calendar file for the event has the same UID, so a guest's calendar
 * updates the event it already has. It uses the event ID, not the slug, because
 * the ID never changes and is never reused. Fixed to the production site, not
 * the request's origin. It identifies the event and is not a page: the event ID
 * is a ULID, which no invitation link matches.
 */
export function eventUid(event: Pick<InviteEvent, 'id'>): string {
	return `https://www.jeremiahlee.com${BASE_PATH}/${event.id}`;
}

/**
 * The text of both the email body and the event's DESCRIPTION: notes, where,
 * when (the event's own wall-clock time, without a time zone, since guests
 * attend in person), and the guest's RSVP link. Empty sections are left out.
 */
export function calendarDescription(event: InviteEvent, rsvpUrl: string): string {
	const lines = (...values: (string | null)[]) =>
		values.map((value) => value?.trim() ?? '').filter(Boolean);
	const where = lines(event.location, event.whereNotes);
	const when = lines(formatEventRange(event.dateStart, event.dateEnd), event.whenNotes);
	return [
		lines(event.notes).join('\n'),
		where.length > 0 ? `Where: ${where.join('\n')}` : '',
		`When: ${when.join('\n')}`,
		`Your unique RSVP link: ${rsvpUrl}`
	]
		.filter(Boolean)
		.join('\n\n');
}

/** ISO 8601 → iCalendar UTC date-time, e.g. 20261221T173000Z. */
function utc(iso: string | Date): string {
	return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
function text(value: string): string {
	return value
		.replace(/\r\n?/g, '\n')
		.replace(/[\\;,]/g, (c) => `\\${c}`)
		.replace(/\n/g, '\\n');
}

const encoder = new TextEncoder();

/**
 * Folds a content line to at most 75 octets per line (RFC 5545 §3.1), never
 * splitting a UTF-8 character. Continuation lines start with a space.
 */
function fold(line: string): string {
	const parts: string[] = [];
	let current = '';
	let octets = 0;
	for (const char of line) {
		const size = encoder.encode(char).length;
		// The first line holds 75 octets; continuation lines 74 plus the leading space.
		if (octets + size > (parts.length === 0 ? 75 : 74)) {
			parts.push(current);
			current = '';
			octets = 0;
		}
		current += char;
		octets += size;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

export interface CalendarFileOptions {
	event: InviteEvent;
	description: string;
	sequence: number;
	/** When the file is made (DTSTAMP). */
	stamp?: Date;
}

/** Builds the .ics file. Times are in UTC, so no VTIMEZONE is needed. */
export function calendarFile({ event, description, sequence, stamp = new Date() }: CalendarFileOptions): string {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:${PRODID}`,
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'BEGIN:VEVENT',
		`UID:${eventUid(event)}`,
		`DTSTAMP:${utc(stamp)}`,
		`SEQUENCE:${sequence}`,
		`DTSTART:${utc(event.dateStart)}`,
		`DTEND:${utc(event.dateEnd)}`,
		`SUMMARY:${text(event.title)}`,
		...(event.location?.trim() ? [`LOCATION:${text(event.location.trim())}`] : []),
		`DESCRIPTION:${text(description)}`,
		`ORGANIZER;CN=${ORGANIZER.name}:mailto:${ORGANIZER.email}`,
		'END:VEVENT',
		'END:VCALENDAR'
	];
	return lines.map(fold).join('\r\n') + '\r\n';
}
