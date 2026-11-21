import { slugify } from '#lib/slug.ts';
import { parseSpotifyEmbed } from '#lib/spotify.ts';
import {
	GALLERY_VISIBILITIES,
	LIMITS,
	type GalleryVisibility,
	type Guest
} from '#lib/types.ts';
import { newGuestId } from './ids';
import { ApiError, error, isObject, type ErrorObject } from './jsonapi';

const ISO_DATE_TIME =
	/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Collector {
	readonly errors: ErrorObject[] = [];

	add(pointer: string, title: string, detail: string, status = 422) {
		this.errors.push(error(status, title, detail, { pointer }));
	}

	throwIfAny() {
		if (this.errors.length === 0) return;
		// A forbidden change outranks validation problems in the same request.
		const status = this.errors.some((e) => e.status === '403') ? 403 : 422;
		throw new ApiError(status, this.errors);
	}
}

const ATTRIBUTES = '/data/attributes';

function checkUnknown(
	attrs: Record<string, unknown>,
	writable: readonly string[],
	readOnly: readonly string[],
	errors: Collector
) {
	for (const key of Object.keys(attrs)) {
		if (readOnly.includes(key)) {
			errors.add(`${ATTRIBUTES}/${key}`, 'Read-only attribute', `"${key}" is set by the server.`, 403);
		} else if (!writable.includes(key)) {
			errors.add(`${ATTRIBUTES}/${key}`, 'Unknown attribute', `"${key}" is not an attribute.`);
		}
	}
}

/**
 * Normalizes a text value: trims it, and turns an empty optional value into null.
 * Returns `undefined` when the value was not supplied.
 */
function text(
	value: unknown,
	pointer: string,
	label: string,
	max: number,
	required: boolean,
	errors: Collector
): string | null | undefined {
	if (value === undefined) return undefined;
	if (value === null) {
		if (required) errors.add(pointer, 'Required', `${label} is required.`);
		return null;
	}
	if (typeof value !== 'string') {
		errors.add(pointer, 'Invalid type', `${label} must be a string.`);
		return undefined;
	}
	const trimmed = value.trim();
	if (trimmed === '') {
		if (required) errors.add(pointer, 'Required', `${label} is required.`);
		return null;
	}
	if (trimmed.length > max) {
		errors.add(pointer, 'Too long', `${label} must be ${max} characters or fewer.`);
	}
	return trimmed;
}

function dateTime(
	value: unknown,
	pointer: string,
	label: string,
	errors: Collector
): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== 'string' || !ISO_DATE_TIME.test(value) || Number.isNaN(Date.parse(value))) {
		errors.add(
			pointer,
			'Invalid date',
			`${label} must be an ISO 8601 date and time with a UTC offset, like 2026-12-31T19:00:00+01:00.`
		);
		return undefined;
	}
	return value;
}

export interface EventInput {
	slug?: string;
	title?: string;
	dateStart?: string;
	dateEnd?: string;
	location?: string | null;
	whenNotes?: string | null;
	whereNotes?: string | null;
	notes?: string | null;
	playlistLink?: string | null;
	spotifyEmbedCode?: string | null;
	backgroundLink?: string | null;
	previewImageLink?: string | null;
}

const EVENT_WRITABLE = [
	'slug',
	'title',
	'dateStart',
	'dateEnd',
	'location',
	'whenNotes',
	'whereNotes',
	'notes',
	'playlistLink',
	'spotifyEmbedCode',
	'backgroundLink',
	'previewImageLink'
] as const;
const EVENT_READ_ONLY = ['self', 'createdAt', 'updatedAt'] as const;

/**
 * Validates event attributes. On create, `title`, `dateStart`, and `dateEnd`
 * are required and a missing slug is derived from the title. `existing`
 * supplies current dates on update so the end can be checked against the start.
 */
export function validateEvent(
	attrs: Record<string, unknown>,
	mode: 'create' | 'update',
	existing?: { dateStart: string; dateEnd: string }
): EventInput {
	const errors = new Collector();
	checkUnknown(attrs, EVENT_WRITABLE, EVENT_READ_ONLY, errors);
	const create = mode === 'create';
	const input: EventInput = {};

	const title = text(attrs.title, `${ATTRIBUTES}/title`, 'Title', LIMITS.title, true, errors);
	if (title) input.title = title;
	else if (create && attrs.title === undefined) {
		errors.add(`${ATTRIBUTES}/title`, 'Required', 'Title is required.');
	}

	const slugValue = text(attrs.slug, `${ATTRIBUTES}/slug`, 'Slug', LIMITS.slug, false, errors);
	if (slugValue) {
		if (!SLUG.test(slugValue)) {
			errors.add(
				`${ATTRIBUTES}/slug`,
				'Invalid slug',
				'Slug may only contain lowercase letters, digits, and single hyphens between them.'
			);
		}
		input.slug = slugValue;
	} else if (create && title) {
		input.slug = slugify(title);
		if (!input.slug) {
			errors.add(`${ATTRIBUTES}/slug`, 'Required', 'Provide a slug; none could be made from the title.');
		}
	} else if (slugValue === null) {
		errors.add(`${ATTRIBUTES}/slug`, 'Required', 'Slug cannot be empty.');
	}

	for (const key of ['dateStart', 'dateEnd'] as const) {
		const label = key === 'dateStart' ? 'Start' : 'End';
		const value = dateTime(attrs[key], `${ATTRIBUTES}/${key}`, label, errors);
		if (value) input[key] = value;
		else if (create && attrs[key] === undefined) {
			errors.add(`${ATTRIBUTES}/${key}`, 'Required', `${label} is required.`);
		}
	}

	const start = input.dateStart ?? existing?.dateStart;
	const end = input.dateEnd ?? existing?.dateEnd;
	if (start && end && Date.parse(end) < Date.parse(start)) {
		errors.add(`${ATTRIBUTES}/dateEnd`, 'Invalid date range', 'End must not be before start.');
	}

	const location = text(
		attrs.location,
		`${ATTRIBUTES}/location`,
		'Location',
		LIMITS.location,
		false,
		errors
	);
	if (location !== undefined) input.location = location;

	for (const [key, label] of [
		['whenNotes', 'When notes'],
		['whereNotes', 'Where notes']
	] as const) {
		const value = text(attrs[key], `${ATTRIBUTES}/${key}`, label, LIMITS[key], false, errors);
		if (value !== undefined) input[key] = value;
	}

	const notes = text(attrs.notes, `${ATTRIBUTES}/notes`, 'Notes', LIMITS.notes, false, errors);
	if (notes !== undefined) input.notes = notes;

	const spotify = text(
		attrs.spotifyEmbedCode,
		`${ATTRIBUTES}/spotifyEmbedCode`,
		'Spotify embed code',
		LIMITS.spotifyEmbedCode,
		false,
		errors
	);
	if (spotify && !parseSpotifyEmbed(spotify)) {
		errors.add(
			`${ATTRIBUTES}/spotifyEmbedCode`,
			'Invalid embed code',
			'Paste the code from Spotify: Share → Embed playlist → Copy.'
		);
	}
	if (spotify !== undefined) input.spotifyEmbedCode = spotify;

	for (const [key, label] of [
		['playlistLink', 'Playlist link'],
		['backgroundLink', 'Background image link'],
		['previewImageLink', 'Preview image link']
	] as const) {
		const link = text(attrs[key], `${ATTRIBUTES}/${key}`, label, LIMITS[key], false, errors);
		if (link) {
			let ok = false;
			try {
				ok = new URL(link).protocol === 'https:';
			} catch {
				// handled below
			}
			if (!ok) {
				errors.add(`${ATTRIBUTES}/${key}`, 'Invalid URL', `${label} must be a full https:// URL.`);
			}
		}
		if (link !== undefined) input[key] = link;
	}

	errors.throwIfAny();
	return input;
}

export interface InvitationInput {
	/** Set by the server when an invitee saves; the admin may set it or clear it with null. */
	respondedAt?: string | null;
	comment?: string | null;
	guests?: Guest[];
	maxGuests?: number;
}

/** When the admin does not set `maxGuests`, allow a plus-one (or the listed guests). */
export function defaultMaxGuests(guestCount: number): number {
	return Math.max(2, guestCount);
}

const INVITATION_WRITABLE = ['comment', 'guests', 'maxGuests', 'respondedAt'] as const;
const INVITATION_READ_ONLY = [
	'self',
	'attendingCount',
	'notAttendingCount',
	'pendingCount',
	'createdAt',
	'updatedAt'
] as const;
/** The attributes an invited guest (not the admin) may change. */
const GUEST_WRITABLE = ['comment', 'guests'] as const;

const GUEST_FIELDS = ['id', 'name', 'email', 'dietaryRestrictions', 'attending', 'invitedByHost'];

function isBlank(value: unknown): boolean {
	return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/**
 * Validates the guest list. A guest whose name and email are both blank is
 * dropped (unless an invitee is saving and the host invited that guest).
 * `attending` is true (yes), null (maybe), or false (no); when omitted it is
 * maybe for guests the host adds and yes for guests an invitee adds.
 * `invitedByHost` defaults to true when the host saves and false when an
 * invitee does. Pointers in errors use the index in the submitted array.
 *
 * `id` keeps a guest (and their uploads) when sent back unchanged; it must be
 * the ID of a guest already on the invitation. Guests without one get a new ID.
 */
function guests(
	value: unknown,
	asGuest: boolean,
	existingIds: ReadonlySet<string>,
	errors: Collector
): Guest[] | undefined {
	const pointer = `${ATTRIBUTES}/guests`;
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) {
		errors.add(pointer, 'Invalid guests', 'Guests must be an array.');
		return undefined;
	}

	const list: Guest[] = [];
	const seenIds = new Set<string>();
	value.forEach((guest, index) => {
		const at = `${pointer}/${index}`;
		if (!isObject(guest)) {
			errors.add(at, 'Invalid guest', 'Each guest must be an object.');
			return;
		}
		// Blank guests are dropped, except host-invited ones saved by an invitee:
		// those get a "Name is required" error, since invitees cannot remove them.
		const keepForError = asGuest && guest.invitedByHost === true;
		if (isBlank(guest.name) && isBlank(guest.email) && !keepForError) return;

		for (const key of Object.keys(guest)) {
			if (!GUEST_FIELDS.includes(key)) {
				errors.add(`${at}/${key}`, 'Unknown guest field', `"${key}" is not a guest field.`);
			}
		}
		const name = text(guest.name, `${at}/name`, 'Name', LIMITS.guestName, true, errors);
		if (guest.name === undefined) errors.add(`${at}/name`, 'Required', 'Name is required.');
		const email = text(guest.email, `${at}/email`, 'Email', LIMITS.email, false, errors);
		if (email && !EMAIL.test(email)) {
			errors.add(`${at}/email`, 'Invalid email', 'Enter a valid email address.');
		}
		const dietaryRestrictions = text(
			guest.dietaryRestrictions,
			`${at}/dietaryRestrictions`,
			'Dietary restrictions',
			LIMITS.dietaryRestrictions,
			false,
			errors
		);
		if (guest.attending !== undefined && guest.attending !== null && typeof guest.attending !== 'boolean') {
			errors.add(`${at}/attending`, 'Invalid type', '"attending" must be true, false, or null (maybe).');
		}
		if (guest.invitedByHost !== undefined && typeof guest.invitedByHost !== 'boolean') {
			errors.add(`${at}/invitedByHost`, 'Invalid type', '"invitedByHost" must be true or false.');
		}
		let id = newGuestId();
		if (!isBlank(guest.id)) {
			if (typeof guest.id !== 'string' || !existingIds.has(guest.id)) {
				errors.add(
					`${at}/id`,
					'Unknown guest',
					'"id" must be the ID of a guest already on this invitation. Omit it for new guests.'
				);
			} else if (seenIds.has(guest.id)) {
				errors.add(`${at}/id`, 'Duplicate guest', 'Each guest can appear only once.');
			} else {
				id = guest.id;
			}
		}
		seenIds.add(id);
		list.push({
			id,
			name: name ?? '',
			email: email ?? null,
			dietaryRestrictions: dietaryRestrictions ?? null,
			attending:
				typeof guest.attending === 'boolean' || guest.attending === null
					? guest.attending
					: asGuest
						? true
						: null,
			invitedByHost: typeof guest.invitedByHost === 'boolean' ? guest.invitedByHost : !asGuest
		});
	});

	if (list.length === 0) {
		errors.add(pointer, 'Required', 'At least one guest needs a name.');
		return undefined;
	}
	if (list.length > LIMITS.maxGuests) {
		errors.add(pointer, 'Too many guests', `An invitation can have at most ${LIMITS.maxGuests} guests.`);
		return undefined;
	}
	return list;
}

/**
 * Validates invitation attributes.
 *
 * `asGuest` limits changes to what an invited guest may do: respond, comment,
 * and edit guest details (including names), but not exceed `maxGuests`.
 */
export function validateInvitation(
	attrs: Record<string, unknown>,
	options: {
		mode: 'create' | 'update';
		asGuest: boolean;
		existing?: { guests: Guest[]; maxGuests: number };
	}
): InvitationInput {
	const errors = new Collector();
	const { mode, asGuest, existing } = options;

	if (asGuest) {
		for (const key of Object.keys(attrs)) {
			if ((INVITATION_READ_ONLY as readonly string[]).includes(key)) {
				errors.add(`${ATTRIBUTES}/${key}`, 'Read-only attribute', `"${key}" is set by the server.`, 403);
			} else if (!(GUEST_WRITABLE as readonly string[]).includes(key)) {
				const known = (INVITATION_WRITABLE as readonly string[]).includes(key);
				errors.add(
					`${ATTRIBUTES}/${key}`,
					known ? 'Forbidden' : 'Unknown attribute',
					known ? `Only the host can change "${key}".` : `"${key}" is not an attribute.`,
					known ? 403 : 422
				);
			}
		}
	} else {
		checkUnknown(attrs, INVITATION_WRITABLE, INVITATION_READ_ONLY, errors);
	}

	const input: InvitationInput = {};

	if (attrs.respondedAt !== undefined && !asGuest) {
		if (attrs.respondedAt === null) input.respondedAt = null;
		else {
			const value = dateTime(attrs.respondedAt, `${ATTRIBUTES}/respondedAt`, 'Responded at', errors);
			if (value) input.respondedAt = new Date(value).toISOString();
		}
	}

	const comment = text(attrs.comment, `${ATTRIBUTES}/comment`, 'Comment', LIMITS.comment, false, errors);
	if (comment !== undefined) input.comment = comment;

	if (attrs.maxGuests !== undefined) {
		const max = attrs.maxGuests;
		if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > LIMITS.maxGuests) {
			errors.add(
				`${ATTRIBUTES}/maxGuests`,
				'Invalid number',
				`Max guests must be a whole number from 1 to ${LIMITS.maxGuests}.`
			);
		} else {
			input.maxGuests = max;
		}
	}

	const existingIds = new Set(existing?.guests.map((guest) => guest.id) ?? []);
	const guestList = guests(attrs.guests, asGuest, existingIds, errors);
	if (guestList) input.guests = guestList;
	else if (mode === 'create' && attrs.guests === undefined) {
		errors.add(`${ATTRIBUTES}/guests`, 'Required', 'At least one guest is required.');
	}

	// Invitees may only remove guests they added, and cannot mark anyone else as
	// invited by the host, so the number of host-invited guests must not change.
	if (asGuest && input.guests && existing) {
		const hostInvited = (list: Guest[]) => list.filter((guest) => guest.invitedByHost).length;
		const before = hostInvited(existing.guests);
		const after = hostInvited(input.guests);
		if (after > before) {
			errors.add(
				`${ATTRIBUTES}/guests`,
				'Forbidden',
				'Only the host can add guests with "invitedByHost": true.',
				403
			);
		} else if (after < before) {
			errors.add(
				`${ATTRIBUTES}/guests`,
				'Forbidden',
				'Only the host can remove guests they invited.',
				403
			);
		}
	}

	const guestCount = input.guests?.length ?? existing?.guests.length ?? 1;
	const maxGuests = input.maxGuests ?? existing?.maxGuests ?? defaultMaxGuests(guestCount);
	if (guestCount > maxGuests) {
		errors.add(
			`${ATTRIBUTES}/guests`,
			'Too many guests',
			`This invitation is for up to ${maxGuests} ${maxGuests === 1 ? 'guest' : 'guests'}.`
		);
	}

	errors.throwIfAny();
	return input;
}

export interface GalleryInput {
	slug?: string;
	name?: string;
	description?: string | null;
	visibility?: GalleryVisibility;
	photoSeconds?: number;
	slideshowPublic?: boolean;
}

const GALLERY_WRITABLE = [
	'slug',
	'name',
	'description',
	'visibility',
	'photoSeconds',
	'slideshowPublic'
] as const;
const GALLERY_READ_ONLY = ['self', 'createdAt', 'updatedAt'] as const;

/**
 * Validates gallery attributes. On create, `name` is required, a missing slug
 * is derived from the name, and `visibility` defaults to 'invitation'.
 */
export function validateGallery(
	attrs: Record<string, unknown>,
	mode: 'create' | 'update'
): GalleryInput {
	const errors = new Collector();
	checkUnknown(attrs, GALLERY_WRITABLE, GALLERY_READ_ONLY, errors);
	const input: GalleryInput = {};

	const name = text(attrs.name, `${ATTRIBUTES}/name`, 'Name', LIMITS.galleryName, true, errors);
	if (name) input.name = name;
	else if (mode === 'create' && attrs.name === undefined) {
		errors.add(`${ATTRIBUTES}/name`, 'Required', 'Name is required.');
	}

	const slugValue = text(attrs.slug, `${ATTRIBUTES}/slug`, 'Slug', LIMITS.slug, false, errors);
	if (slugValue) {
		if (!SLUG.test(slugValue)) {
			errors.add(
				`${ATTRIBUTES}/slug`,
				'Invalid slug',
				'Slug may only contain lowercase letters, digits, and single hyphens between them.'
			);
		}
		input.slug = slugValue;
	} else if (mode === 'create' && name) {
		input.slug = slugify(name);
		if (!input.slug) {
			errors.add(`${ATTRIBUTES}/slug`, 'Required', 'Provide a slug; none could be made from the name.');
		}
	} else if (slugValue === null) {
		errors.add(`${ATTRIBUTES}/slug`, 'Required', 'Slug cannot be empty.');
	}

	if (attrs.photoSeconds !== undefined) {
		const seconds = attrs.photoSeconds;
		if (
			typeof seconds === 'number' &&
			Number.isInteger(seconds) &&
			seconds >= LIMITS.photoSecondsMin &&
			seconds <= LIMITS.photoSecondsMax
		) {
			input.photoSeconds = seconds;
		} else {
			errors.add(
				`${ATTRIBUTES}/photoSeconds`,
				'Invalid photo duration',
				`Photo duration must be a whole number of seconds from ${LIMITS.photoSecondsMin} to ${LIMITS.photoSecondsMax}.`
			);
		}
	}

	if (attrs.slideshowPublic !== undefined) {
		if (typeof attrs.slideshowPublic === 'boolean') input.slideshowPublic = attrs.slideshowPublic;
		else {
			errors.add(`${ATTRIBUTES}/slideshowPublic`, 'Invalid value', '"slideshowPublic" must be true or false.');
		}
	}

	const description = text(
		attrs.description,
		`${ATTRIBUTES}/description`,
		'Description',
		LIMITS.galleryDescription,
		false,
		errors
	);
	if (description !== undefined) input.description = description;

	if (attrs.visibility !== undefined) {
		if (GALLERY_VISIBILITIES.includes(attrs.visibility as GalleryVisibility)) {
			input.visibility = attrs.visibility as GalleryVisibility;
		} else {
			errors.add(
				`${ATTRIBUTES}/visibility`,
				'Invalid visibility',
				'"visibility" must be "invitation" or "event".'
			);
		}
	} else if (mode === 'create') {
		input.visibility = 'invitation';
	}

	errors.throwIfAny();
	return input;
}

/** Content types by file extension, for browsers that send no type (often for HEIC). */
const TYPES_BY_EXTENSION: Record<string, string> = {
	avif: 'image/avif',
	dng: 'image/x-adobe-dng',
	gif: 'image/gif',
	heic: 'image/heic',
	heif: 'image/heif',
	jpeg: 'image/jpeg',
	jpg: 'image/jpeg',
	png: 'image/png',
	tif: 'image/tiff',
	tiff: 'image/tiff',
	webp: 'image/webp',
	'3gp': 'video/3gpp',
	m4v: 'video/x-m4v',
	mov: 'video/quicktime',
	mp4: 'video/mp4',
	webm: 'video/webm'
};

const MEDIA_TYPE_PATTERN = /^(image|video)\/[a-z0-9][a-z0-9.+-]*$/;

/**
 * The content type to store for an upload: photos and videos only. SVG is
 * refused because it can carry scripts.
 */
export function mediaContentType(contentType: unknown, fileName: string): string | null {
	const given = typeof contentType === 'string' ? contentType.split(';')[0].trim().toLowerCase() : '';
	const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
	const type = given && given !== 'application/octet-stream' ? given : TYPES_BY_EXTENSION[extension];
	if (!type || !MEDIA_TYPE_PATTERN.test(type) || type.startsWith('image/svg')) return null;
	return type;
}

export interface MediaInput {
	fileName: string;
	contentType: string;
	size: number;
	guestId: string;
}

const MEDIA_WRITABLE = ['fileName', 'contentType', 'size', 'guestId'] as const;
const MEDIA_READ_ONLY = ['self', 'guestName', 'hasThumbnail', 'createdAt', 'status'] as const;

/** Validates the attributes that start an upload. */
export function validateMedia(attrs: Record<string, unknown>, guestIds: ReadonlySet<string>): MediaInput {
	const errors = new Collector();
	checkUnknown(attrs, MEDIA_WRITABLE, MEDIA_READ_ONLY, errors);

	// Keep only the last path segment and drop control characters.
	const rawName =
		typeof attrs.fileName === 'string'
			? attrs.fileName.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '')
			: attrs.fileName;
	const fileName =
		text(rawName, `${ATTRIBUTES}/fileName`, 'File name', LIMITS.fileName, true, errors) ?? '';
	if (attrs.fileName === undefined) errors.add(`${ATTRIBUTES}/fileName`, 'Required', 'File name is required.');

	const contentType = mediaContentType(attrs.contentType, fileName);
	if (fileName && !contentType) {
		errors.add(
			`${ATTRIBUTES}/contentType`,
			'Unsupported file type',
			`${fileName} is not a photo or video.`
		);
	}

	const size = attrs.size;
	if (typeof size !== 'number' || !Number.isInteger(size) || size < 1) {
		errors.add(`${ATTRIBUTES}/size`, 'Invalid size', '"size" must be the file size in bytes.');
	} else if (size > LIMITS.mediaBytes) {
		errors.add(
			`${ATTRIBUTES}/size`,
			'File too large',
			`${fileName || 'The file'} is larger than ${LIMITS.mediaBytes / 1e9} GB.`
		);
	}

	if (typeof attrs.guestId !== 'string' || !guestIds.has(attrs.guestId)) {
		errors.add(
			`${ATTRIBUTES}/guestId`,
			'Unknown guest',
			'"guestId" must be the ID of a guest on this invitation.'
		);
	}

	errors.throwIfAny();
	return {
		fileName,
		contentType: contentType as string,
		size: size as number,
		guestId: attrs.guestId as string
	};
}
