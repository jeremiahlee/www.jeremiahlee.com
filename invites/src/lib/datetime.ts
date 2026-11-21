/**
 * Date helpers. Event times are stored as ISO 8601 strings with the UTC offset
 * of the place the event happens, and are shown in that place's local time,
 * no matter where the guest is. Formatting is fixed to en-US so server and
 * browser render the same text.
 */

const OFFSET = /([+-])(\d{2}):?(\d{2})$|Z$/;

/** Offset in minutes east of UTC, read from the ISO string itself. */
export function offsetMinutes(iso: string): number {
	const match = iso.match(OFFSET);
	if (!match || match[0] === 'Z') return 0;
	const minutes = Number(match[2]) * 60 + Number(match[3]);
	return match[1] === '-' ? -minutes : minutes;
}

/** A Date whose UTC fields equal the event's wall-clock time. Format it with timeZone: 'UTC'. */
function wallClock(iso: string): Date {
	return new Date(Date.parse(iso) + offsetMinutes(iso) * 60_000);
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
	weekday: 'long',
	month: 'long',
	day: 'numeric',
	year: 'numeric',
	timeZone: 'UTC'
});
const shortDateFormat = new Intl.DateTimeFormat('en-US', {
	weekday: 'short',
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	timeZone: 'UTC'
});
/** 24-hour time, e.g. 18:30. `h23` runs 00–23, so midnight is 00:00, not 24:00. */
const timeFormat = new Intl.DateTimeFormat('en-US', {
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
	timeZone: 'UTC'
});

export function formatEventDate(iso: string, style: 'long' | 'short' = 'long'): string {
	return (style === 'long' ? dateFormat : shortDateFormat).format(wallClock(iso));
}

export function formatEventTime(iso: string): string {
	return timeFormat.format(wallClock(iso));
}

/** e.g. "Saturday, December 12, 2026, 18:30 – 23:00" */
export function formatEventRange(start: string, end: string, style: 'long' | 'short' = 'long'): string {
	const sameDay = formatEventDate(start) === formatEventDate(end);
	if (sameDay) {
		return `${formatEventDate(start, style)}, ${formatEventTime(start)} – ${formatEventTime(end)}`;
	}
	return `${formatEventDate(start, style)}, ${formatEventTime(start)} – ${formatEventDate(end, style)}, ${formatEventTime(end)}`;
}

export function formatOffset(minutes: number): string {
	const sign = minutes < 0 ? '-' : '+';
	const abs = Math.abs(minutes);
	return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Splits an ISO string into a `datetime-local` value and its offset, e.g. ["2026-12-12T18:30", "+01:00"]. */
export function toLocalInput(iso: string): { local: string; offset: string } {
	const offset = offsetMinutes(iso);
	return { local: wallClock(iso).toISOString().slice(0, 16), offset: formatOffset(offset) };
}

/** Joins a `datetime-local` value and an offset into ISO 8601. */
export function fromLocalInput(local: string, offset: string): string {
	const withSeconds = local.length === 16 ? `${local}:00` : local;
	return `${withSeconds}${offset}`;
}

/** The browser's UTC offset on a given local date and time. Browser only. */
export function browserOffsetFor(local: string): string {
	const date = local ? new Date(local) : new Date();
	return formatOffset(-(Number.isNaN(date.getTime()) ? new Date() : date).getTimezoneOffset());
}

/** Every UTC offset in use somewhere in the world. */
export const UTC_OFFSETS = [
	-720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -120, -60, 0, 60, 120,
	180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 720, 765,
	780, 840
].map(formatOffset);
