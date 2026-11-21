import { env } from 'cloudflare:workers';
import type {
	Gallery,
	GalleryVisibility,
	Guest,
	Invitation,
	InviteEvent,
	LogEntry,
	LogEntryKind
} from '#lib/types.ts';
import { DEFAULT_PHOTO_SECONDS } from '#lib/types.ts';
import { newEventId, newGalleryId, newInvitationId, newLogEntryId, newMediaId } from './ids';
import {
	defaultMaxGuests,
	type EventInput,
	type GalleryInput,
	type InvitationInput,
	type MediaInput
} from './validation';

interface EventRow {
	id: string;
	slug: string;
	title: string;
	date_start: string;
	date_end: string;
	location: string | null;
	when_notes: string | null;
	where_notes: string | null;
	notes: string | null;
	playlist_link: string | null;
	spotify_embed_code: string | null;
	background_link: string | null;
	preview_image_link: string | null;
	created_at: string;
	updated_at: string;
}

interface InvitationRow {
	id: string;
	event_id: string;
	attending_count: number;
	not_attending_count: number;
	pending_count: number;
	responded_at: string | null;
	comment: string | null;
	guests: string;
	max_guests: number;
	created_at: string;
	updated_at: string;
}

function db(): D1Database {
	return env.DB;
}

function now(): string {
	return new Date().toISOString();
}

function toEvent(row: EventRow): InviteEvent {
	return {
		id: row.id,
		slug: row.slug,
		title: row.title,
		dateStart: row.date_start,
		dateEnd: row.date_end,
		location: row.location,
		whenNotes: row.when_notes,
		whereNotes: row.where_notes,
		notes: row.notes,
		playlistLink: row.playlist_link,
		spotifyEmbedCode: row.spotify_embed_code,
		backgroundLink: row.background_link,
		previewImageLink: row.preview_image_link,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

/**
 * Parses stored guests. A missing `attending` reads as maybe (null). A missing
 * `invitedByHost` (saved before it existed) reads as true only for the first
 * guest, since back then only the first guest came from the host.
 */
function readGuests(json: string): Guest[] {
	return (JSON.parse(json) as Partial<Guest>[]).map((guest, index) => ({
		id: guest.id ?? '',
		name: guest.name ?? '',
		email: guest.email ?? null,
		dietaryRestrictions: guest.dietaryRestrictions ?? null,
		attending: guest.attending ?? null,
		invitedByHost: guest.invitedByHost ?? index === 0
	}));
}

function toInvitation(row: InvitationRow): Invitation {
	return {
		id: row.id,
		eventId: row.event_id,
		attendingCount: row.attending_count,
		notAttendingCount: row.not_attending_count,
		pendingCount: row.pending_count,
		respondedAt: row.responded_at,
		comment: row.comment,
		guests: readGuests(row.guests),
		maxGuests: row.max_guests,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

export function isUniqueViolation(err: unknown, column: string): boolean {
	return err instanceof Error && /UNIQUE constraint failed/i.test(err.message) && err.message.includes(column);
}

// Events

const EVENT_COLUMNS: Record<keyof EventInput, keyof EventRow> = {
	slug: 'slug',
	title: 'title',
	dateStart: 'date_start',
	dateEnd: 'date_end',
	location: 'location',
	whenNotes: 'when_notes',
	whereNotes: 'where_notes',
	notes: 'notes',
	playlistLink: 'playlist_link',
	spotifyEmbedCode: 'spotify_embed_code',
	backgroundLink: 'background_link',
	previewImageLink: 'preview_image_link'
};

export async function listEvents(): Promise<InviteEvent[]> {
	const { results } = await db().prepare('SELECT * FROM events').all<EventRow>();
	return results.map(toEvent);
}

/** Finds an event by slug, or by ULID. */
export async function findEvent(slugOrId: string): Promise<InviteEvent | null> {
	const row = await db()
		.prepare('SELECT * FROM events WHERE slug = ?1 OR id = ?1 LIMIT 1')
		.bind(slugOrId)
		.first<EventRow>();
	return row ? toEvent(row) : null;
}

export async function findEventById(id: string): Promise<InviteEvent | null> {
	const row = await db().prepare('SELECT * FROM events WHERE id = ?').bind(id).first<EventRow>();
	return row ? toEvent(row) : null;
}

export async function createEvent(input: Required<Pick<EventInput, 'slug' | 'title' | 'dateStart' | 'dateEnd'>> & EventInput): Promise<InviteEvent> {
	const id = newEventId();
	const timestamp = now();
	await db()
		.prepare(
			`INSERT INTO events (id, slug, title, date_start, date_end, location, when_notes, where_notes, notes, playlist_link, spotify_embed_code, background_link, preview_image_link, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			id,
			input.slug,
			input.title,
			input.dateStart,
			input.dateEnd,
			input.location ?? null,
			input.whenNotes ?? null,
			input.whereNotes ?? null,
			input.notes ?? null,
			input.playlistLink ?? null,
			input.spotifyEmbedCode ?? null,
			input.backgroundLink ?? null,
			input.previewImageLink ?? null,
			timestamp,
			timestamp
		)
		.run();
	return (await findEventById(id)) as InviteEvent;
}

export async function updateEvent(id: string, input: EventInput): Promise<InviteEvent> {
	const entries = Object.entries(input).filter(([, value]) => value !== undefined) as [
		keyof EventInput,
		string | null
	][];
	const assignments = entries.map(([key]) => `${EVENT_COLUMNS[key]} = ?`);
	await db()
		.prepare(`UPDATE events SET ${[...assignments, 'updated_at = ?'].join(', ')} WHERE id = ?`)
		.bind(...entries.map(([, value]) => value), now(), id)
		.run();
	return (await findEventById(id)) as InviteEvent;
}

export async function deleteEvent(id: string): Promise<void> {
	await db().prepare('DELETE FROM events WHERE id = ?').bind(id).run();
}

// Invitations

export async function listInvitations(eventIds?: string[]): Promise<Invitation[]> {
	if (eventIds && eventIds.length === 0) return [];
	const statement = eventIds
		? db()
				.prepare(
					`SELECT * FROM invitations WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY created_at`
				)
				.bind(JSON.stringify(eventIds))
		: db().prepare('SELECT * FROM invitations ORDER BY created_at');
	const { results } = await statement.all<InvitationRow>();
	return results.map(toInvitation);
}

export async function findInvitation(id: string): Promise<Invitation | null> {
	const row = await db()
		.prepare('SELECT * FROM invitations WHERE id = ?')
		.bind(id)
		.first<InvitationRow>();
	return row ? toInvitation(row) : null;
}

/** Counts the guests who said yes (attending), no (not attending), and maybe (pending). */
export function responseCounts(guests: Guest[]) {
	const count = (value: boolean | null) => guests.filter((guest) => guest.attending === value).length;
	return { attending: count(true), notAttending: count(false), pending: count(null) };
}

export async function createInvitation(
	eventId: string,
	input: InvitationInput & { guests: Guest[] }
): Promise<Invitation> {
	const timestamp = now();
	// 27^6 ≈ 387 million IDs; retry the rare collision.
	for (let attempt = 0; attempt < 5; attempt++) {
		const id = newInvitationId();
		try {
			const respondedAt = input.respondedAt ?? null;
			const counts = responseCounts(input.guests);
			await db()
				.prepare(
					`INSERT INTO invitations (id, event_id, attending_count, not_attending_count, pending_count, responded_at, comment, guests, max_guests, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
				)
				.bind(
					id,
					eventId,
					counts.attending,
					counts.notAttending,
					counts.pending,
					respondedAt,
					input.comment ?? null,
					JSON.stringify(input.guests),
					input.maxGuests ?? defaultMaxGuests(input.guests.length),
					timestamp,
					timestamp
				)
				.run();
			return (await findInvitation(id)) as Invitation;
		} catch (err) {
			if (!isUniqueViolation(err, 'invitations.id')) throw err;
		}
	}
	throw new Error('Could not generate a unique invitation ID.');
}

export async function updateInvitation(
	existing: Invitation,
	input: InvitationInput
): Promise<Invitation> {
	const id = existing.id;
	const assignments: string[] = [];
	const values: (string | number | null)[] = [];

	// Recount on every save, from the guests and response as they will be stored.
	const respondedAt = input.respondedAt !== undefined ? input.respondedAt : existing.respondedAt;
	const counts = responseCounts(input.guests ?? existing.guests);
	assignments.push(
		'attending_count = ?',
		'not_attending_count = ?',
		'pending_count = ?',
		'responded_at = ?'
	);
	values.push(counts.attending, counts.notAttending, counts.pending, respondedAt);
	if (input.comment !== undefined) {
		assignments.push('comment = ?');
		values.push(input.comment);
	}
	if (input.guests !== undefined) {
		assignments.push('guests = ?');
		values.push(JSON.stringify(input.guests));
	}
	if (input.maxGuests !== undefined) {
		assignments.push('max_guests = ?');
		values.push(input.maxGuests);
	}

	assignments.push('updated_at = ?');
	values.push(now());

	await db()
		.prepare(`UPDATE invitations SET ${assignments.join(', ')} WHERE id = ?`)
		.bind(...values, id)
		.run();
	return (await findInvitation(id)) as Invitation;
}

export async function deleteInvitation(id: string): Promise<void> {
	await db().prepare('DELETE FROM invitations WHERE id = ?').bind(id).run();
}

// Galleries

interface GalleryRow {
	id: string;
	event_id: string;
	slug: string;
	name: string;
	description: string | null;
	visibility: GalleryVisibility;
	photo_seconds: number;
	slideshow_public: number;
	created_at: string;
	updated_at: string;
}

function toGallery(row: GalleryRow): Gallery {
	return {
		id: row.id,
		eventId: row.event_id,
		slug: row.slug,
		name: row.name,
		description: row.description,
		visibility: row.visibility,
		photoSeconds: row.photo_seconds,
		slideshowPublic: row.slideshow_public === 1,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

/** An event's galleries, oldest first. */
export async function listGalleries(eventId: string): Promise<Gallery[]> {
	const { results } = await db()
		.prepare('SELECT * FROM galleries WHERE event_id = ? ORDER BY created_at, id')
		.bind(eventId)
		.all<GalleryRow>();
	return results.map(toGallery);
}

export async function findGallery(id: string): Promise<Gallery | null> {
	const row = await db().prepare('SELECT * FROM galleries WHERE id = ?').bind(id).first<GalleryRow>();
	return row ? toGallery(row) : null;
}

/** Finds a gallery by its slug within an event. */
export async function findGalleryBySlug(eventId: string, slug: string): Promise<Gallery | null> {
	const row = await db()
		.prepare('SELECT * FROM galleries WHERE event_id = ? AND slug = ?')
		.bind(eventId, slug)
		.first<GalleryRow>();
	return row ? toGallery(row) : null;
}

const GALLERY_COLUMNS: Record<keyof GalleryInput, keyof GalleryRow> = {
	slug: 'slug',
	name: 'name',
	description: 'description',
	visibility: 'visibility',
	photoSeconds: 'photo_seconds',
	slideshowPublic: 'slideshow_public'
};

/** A gallery attribute as stored: booleans become 0 or 1. */
const galleryValue = (value: unknown) =>
	typeof value === 'boolean' ? Number(value) : ((value ?? null) as string | number | null);

export async function createGallery(
	eventId: string,
	input: Required<Pick<GalleryInput, 'slug' | 'name' | 'visibility'>> & GalleryInput
): Promise<Gallery> {
	const id = newGalleryId();
	const timestamp = now();
	await db()
		.prepare(
			`INSERT INTO galleries (id, event_id, slug, name, description, visibility, photo_seconds, slideshow_public, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			id,
			eventId,
			input.slug,
			input.name,
			input.description ?? null,
			input.visibility,
			input.photoSeconds ?? DEFAULT_PHOTO_SECONDS,
			galleryValue(input.slideshowPublic ?? false),
			timestamp,
			timestamp
		)
		.run();
	return (await findGallery(id)) as Gallery;
}

export async function updateGallery(id: string, input: GalleryInput): Promise<Gallery> {
	const entries = Object.entries(input).filter(([, value]) => value !== undefined) as [
		keyof GalleryInput,
		unknown
	][];
	await db()
		.prepare(
			`UPDATE galleries SET ${[...entries.map(([key]) => `${GALLERY_COLUMNS[key]} = ?`), 'updated_at = ?'].join(', ')} WHERE id = ?`
		)
		.bind(...entries.map(([, value]) => galleryValue(value)), now(), id)
		.run();
	return (await findGallery(id)) as Gallery;
}

export async function deleteGallery(id: string): Promise<void> {
	await db().prepare('DELETE FROM galleries WHERE id = ?').bind(id).run();
}

// Media

export interface MediaRow {
	id: string;
	gallery_id: string;
	invitation_id: string;
	guest_id: string;
	file_name: string;
	content_type: string;
	size: number;
	has_thumbnail: number;
	upload_id: string | null;
	created_at: string;
	completed_at: string | null;
}

/** A media row with the uploader's current name, read from their invitation. */
export interface MediaRecord extends MediaRow {
	guest_name: string;
}

const MEDIA_SELECT = `
	SELECT media.*, coalesce((
		SELECT json_extract(value, '$.name') FROM json_each(invitations.guests)
		WHERE json_extract(value, '$.id') = media.guest_id
	), '') AS guest_name
	FROM media JOIN invitations ON invitations.id = media.invitation_id`;

/**
 * Completed uploads in the given galleries, oldest first. With `invitationId`,
 * only what that invitation may see: its own uploads, plus everyone's in
 * galleries visible to the whole event.
 */
export async function listMedia(galleryIds: string[], invitationId?: string): Promise<MediaRecord[]> {
	if (galleryIds.length === 0) return [];
	const visible = invitationId
		? `AND (media.invitation_id = ?2 OR media.gallery_id IN (SELECT id FROM galleries WHERE visibility = 'event'))`
		: '';
	const statement = db().prepare(
		`${MEDIA_SELECT}
		 WHERE media.gallery_id IN (SELECT value FROM json_each(?1)) AND media.completed_at IS NOT NULL ${visible}
		 ORDER BY media.created_at, media.id`
	);
	const { results } = await (invitationId
		? statement.bind(JSON.stringify(galleryIds), invitationId)
		: statement.bind(JSON.stringify(galleryIds))
	).all<MediaRecord>();
	return results;
}

/** Finds an upload, finished or not. */
export async function findMedia(id: string): Promise<MediaRecord | null> {
	return db().prepare(`${MEDIA_SELECT} WHERE media.id = ?`).bind(id).first<MediaRecord>();
}

export async function createMedia(
	galleryId: string,
	invitationId: string,
	input: MediaInput,
	uploadId: (id: string) => Promise<string>
): Promise<MediaRecord> {
	const id = newMediaId();
	await db()
		.prepare(
			`INSERT INTO media (id, gallery_id, invitation_id, guest_id, file_name, content_type, size, upload_id, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			id,
			galleryId,
			invitationId,
			input.guestId,
			input.fileName,
			input.contentType,
			input.size,
			await uploadId(id),
			now()
		)
		.run();
	return (await findMedia(id)) as MediaRecord;
}

export async function setMediaThumbnail(id: string): Promise<void> {
	await db().prepare('UPDATE media SET has_thumbnail = 1 WHERE id = ?').bind(id).run();
}

export async function completeMedia(id: string, size: number): Promise<MediaRecord> {
	await db()
		.prepare('UPDATE media SET upload_id = NULL, completed_at = ?, size = ? WHERE id = ?')
		.bind(now(), size, id)
		.run();
	return (await findMedia(id)) as MediaRecord;
}

/** Media rows matching a condition, for deleting their files from R2. */
async function mediaWhere(where: string, ...values: string[]): Promise<MediaRow[]> {
	const { results } = await db()
		.prepare(`SELECT * FROM media WHERE ${where}`)
		.bind(...values)
		.all<MediaRow>();
	return results;
}

export const mediaOfEvent = (eventId: string) =>
	mediaWhere('gallery_id IN (SELECT id FROM galleries WHERE event_id = ?)', eventId);
export const mediaOfGallery = (galleryId: string) => mediaWhere('gallery_id = ?', galleryId);
export const mediaOfInvitation = (invitationId: string) =>
	mediaWhere('invitation_id = ?', invitationId);

/** Uploads an invitation started more than a day ago and never finished. */
export const staleUploads = (invitationId: string) =>
	mediaWhere(
		`invitation_id = ? AND completed_at IS NULL AND created_at < ?`,
		invitationId,
		new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
	);

export async function deleteMediaRows(ids: string[]): Promise<void> {
	if (ids.length === 0) return;
	await db()
		.prepare('DELETE FROM media WHERE id IN (SELECT value FROM json_each(?))')
		.bind(JSON.stringify(ids))
		.run();
}

// History log

interface LogEntryRow {
	id: string;
	invitation_id: string;
	guest_id: string | null;
	kind: LogEntryKind;
	message: string;
	created_at: string;
}

function toLogEntry(row: LogEntryRow): LogEntry {
	return {
		id: row.id,
		invitationId: row.invitation_id,
		guestId: row.guest_id,
		kind: row.kind,
		message: row.message,
		createdAt: row.created_at
	};
}

/** Log entries of the given invitations, oldest first. */
export async function listLogEntries(invitationIds: string[]): Promise<LogEntry[]> {
	if (invitationIds.length === 0) return [];
	const { results } = await db()
		.prepare(
			`SELECT * FROM invitation_log WHERE invitation_id IN (SELECT value FROM json_each(?))
			 ORDER BY created_at, id`
		)
		.bind(JSON.stringify(invitationIds))
		.all<LogEntryRow>();
	return results.map(toLogEntry);
}

type NewLogEntry = Pick<LogEntry, 'invitationId' | 'guestId' | 'kind' | 'message'>;

function insertLogEntry(entry: NewLogEntry): { statement: D1PreparedStatement; entry: LogEntry } {
	const row: LogEntry = { id: newLogEntryId(), createdAt: now(), ...entry };
	return {
		entry: row,
		statement: db()
			.prepare(
				`INSERT INTO invitation_log (id, invitation_id, guest_id, kind, message, created_at)
				 VALUES (?, ?, ?, ?, ?, ?)`
			)
			.bind(row.id, row.invitationId, row.guestId, row.kind, row.message, row.createdAt)
	};
}

export async function addLogEntry(input: NewLogEntry): Promise<LogEntry> {
	const { statement, entry } = insertLogEntry(input);
	await statement.run();
	return entry;
}

/** The SEQUENCE for the next calendar email to a guest: 0 until one is sent. */
export async function nextCalendarSequence(invitationId: string, guestId: string): Promise<number> {
	const row = await db()
		.prepare('SELECT next_sequence FROM calendar_sequences WHERE invitation_id = ? AND guest_id = ?')
		.bind(invitationId, guestId)
		.first<{ next_sequence: number }>();
	return row?.next_sequence ?? 0;
}

/**
 * Records a sent calendar email: sets the guest's next SEQUENCE to one more
 * than the one sent, and adds the log entry, in one transaction.
 */
export async function recordCalendarEmail(sentSequence: number, input: NewLogEntry & { guestId: string }): Promise<LogEntry> {
	const { statement, entry } = insertLogEntry(input);
	await db().batch([
		db()
			.prepare(
				`INSERT INTO calendar_sequences (invitation_id, guest_id, next_sequence) VALUES (?1, ?2, ?3)
				 ON CONFLICT (invitation_id, guest_id) DO UPDATE SET next_sequence = max(next_sequence, ?3)`
			)
			.bind(input.invitationId, input.guestId, sentSequence + 1),
		statement
	]);
	return entry;
}
