import { fail } from '@sveltejs/kit';
import { fromLocalInput } from '#lib/datetime.ts';
import { ApiRequestError } from '#lib/jsonapi-client.ts';
import type { Guest } from '#lib/types.ts';

/** Admin form helpers: turn submitted form fields into JSON:API attributes. */

export function formValues(form: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [key, value] of form) if (typeof value === 'string') values[key] = value;
	return values;
}

export function eventAttributes(values: Record<string, string>) {
	const offset = values.offset ?? '+00:00';
	return {
		title: values.title ?? '',
		slug: values.slug ?? '',
		dateStart: values.dateStart ? fromLocalInput(values.dateStart, offset) : '',
		dateEnd: values.dateEnd ? fromLocalInput(values.dateEnd, offset) : '',
		location: values.location ?? '',
		whenNotes: values.whenNotes ?? '',
		whereNotes: values.whereNotes ?? '',
		notes: values.notes ?? '',
		playlistLink: values.playlistLink ?? '',
		spotifyEmbedCode: values.spotifyEmbedCode ?? '',
		backgroundLink: values.backgroundLink ?? '',
		previewImageLink: values.previewImageLink ?? ''
	};
}

export function galleryAttributes(values: Record<string, string>) {
	const seconds = values.photoSeconds?.trim();
	return {
		name: values.name ?? '',
		slug: values.slug ?? '',
		description: values.description ?? '',
		visibility: values.visibility ?? 'invitation',
		// A blank or non-numeric value is sent as is, so the API reports it.
		photoSeconds: seconds && /^\d+$/.test(seconds) ? Number(seconds) : (seconds ?? ''),
		slideshowPublic: values.slideshowPublic === 'on'
	};
}

/**
 * Reads the admin's guest rows (repeated `guestIndex`, `guestName`, and
 * `guestEmail` fields, plus a `guestAttending.{row}` yes/maybe/no choice).
 * Rows that name an existing guest by index keep that guest's other details;
 * new rows are invited by the host. Blank rows are passed through for the API
 * to drop, so error pointers match row numbers.
 */
export function guestsFromForm(form: FormData, existing: Guest[] = []): Guest[] {
	const rows = guestRowsFromForm(form);
	return rows.map((row) => {
		const base = row.index === '' ? undefined : existing[Number(row.index)];
		return {
			id: '',
			dietaryRestrictions: null,
			invitedByHost: true,
			...base,
			attending: row.attending,
			name: row.name.trim(),
			email: row.email.trim() || null
		};
	});
}

/** The submitted guest rows, to refill the form after a failed submission. */
export function guestRowsFromForm(form: FormData) {
	const names = form.getAll('guestName').map(String);
	const emails = form.getAll('guestEmail').map(String);
	const indexes = form.getAll('guestIndex').map(String);
	const choice = (i: number) => {
		const value = form.get(`guestAttending.${i}`);
		return value === 'yes' ? true : value === 'no' ? false : null;
	};
	return names.map((name, i) => ({
		index: indexes[i] ?? '',
		name,
		email: emails[i] ?? '',
		attending: choice(i)
	}));
}

/**
 * Turns an API error into a form action failure that the page can show next to
 * the fields. Other errors are rethrown.
 */
export function apiFailure(
	err: unknown,
	form: string,
	values: Record<string, string> = {},
	rows?: ReturnType<typeof guestRowsFromForm>
) {
	if (!(err instanceof ApiRequestError)) throw err;
	const status = err.status >= 400 && err.status < 500 ? err.status : 400;
	return fail(status, { form, values, rows, errors: err.fieldErrors(), message: err.message });
}
