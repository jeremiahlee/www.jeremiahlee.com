/** A person covered by an invitation. Stored embedded in the invitation record. */
export interface Guest {
	/**
	 * Permanent ID that links the guest to their uploads. Assigned by the server;
	 * '' for a guest that has not been saved yet.
	 */
	id: string;
	name: string;
	email: string | null;
	dietaryRestrictions: string | null;
	/** Yes (true), maybe (null), or no (false). Maybe until answered. */
	attending: boolean | null;
	/** True for guests the host invited; false for guests the invitee added. Not shown in the UI. */
	invitedByHost: boolean;
}

export interface InviteEvent {
	id: string;
	slug: string;
	title: string;
	/** ISO 8601 date and time with UTC offset */
	dateStart: string;
	/** ISO 8601 date and time with UTC offset */
	dateEnd: string;
	location: string | null;
	/** Shown under the date and time, e.g. "Dinner at 7" */
	whenNotes: string | null;
	/** Shown under the location, e.g. "Ring the bell for apartment 3" */
	whereNotes: string | null;
	notes: string | null;
	playlistLink: string | null;
	/** Spotify's embed code (an <iframe>) for the playlist, as the admin pasted it */
	spotifyEmbedCode: string | null;
	/** https:// image shown behind the guest response page */
	backgroundLink: string | null;
	/** https:// image used as the og:image link preview of invitation pages */
	previewImageLink: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface Invitation {
	id: string;
	eventId: string;
	/**
	 * Guest counts, recounted from the guests on every save; they sum to the
	 * number of guests. attending = yes, notAttending = no, pending = maybe.
	 */
	attendingCount: number;
	notAttendingCount: number;
	pendingCount: number;
	/** When the invitee last saved a response (ISO 8601, UTC); null if never. */
	respondedAt: string | null;
	comment: string | null;
	guests: Guest[];
	maxGuests: number;
	createdAt: string;
	/** ISO 8601 in UTC; the time of the last save */
	updatedAt: string;
}

/**
 * Who a gallery's uploads are visible to (besides the admin):
 * - 'invitation': only guests on the uploader's invitation
 * - 'event': every guest invited to the event
 */
export type GalleryVisibility = 'invitation' | 'event';

export const GALLERY_VISIBILITIES: readonly GalleryVisibility[] = ['invitation', 'event'];

export interface Gallery {
	id: string;
	eventId: string;
	/** The gallery's handle in its slide show URL, unique within the event. */
	slug: string;
	name: string;
	description: string | null;
	visibility: GalleryVisibility;
	/** How long each photo shows in the slide show, in seconds. */
	photoSeconds: number;
	/** True when anyone with the link may watch the gallery's slide show. */
	slideshowPublic: boolean;
	createdAt: string;
	updatedAt: string;
}

/** An uploaded photo or video. */
export interface Media {
	id: string;
	galleryId: string;
	/** The uploader's invitation. Null when shown to guests of another invitation. */
	invitationId: string | null;
	/** The `id` of the guest who uploaded it. */
	guestId: string;
	/** The guest's current name. */
	guestName: string;
	fileName: string;
	contentType: string;
	/** Bytes */
	size: number;
	hasThumbnail: boolean;
	createdAt: string;
	/** Where to view or download the original file, for whoever requested it. */
	fileUrl: string;
	/** A small JPEG preview, or null when there is none. */
	thumbnailUrl: string | null;
}

/**
 * What a history log entry records:
 * - 'calendarEmailSent': a guest was emailed the event's calendar file
 * - 'calendarEmailFailed': emailing a guest the calendar file failed
 */
export type LogEntryKind = 'calendarEmailSent' | 'calendarEmailFailed';

/** A line in an invitation's history log. Admin only. */
export interface LogEntry {
	id: string;
	invitationId: string;
	/** The `id` of the guest the entry is about, or null. */
	guestId: string | null;
	kind: LogEntryKind;
	message: string;
	/** ISO 8601, UTC */
	createdAt: string;
}

/** Slide show photo duration for new galleries, in seconds. */
export const DEFAULT_PHOTO_SECONDS = 8;

/** Maximum lengths, shared by server validation and form `maxlength` attributes. */
export const LIMITS = {
	slug: 100,
	title: 200,
	location: 500,
	whenNotes: 500,
	whereNotes: 500,
	notes: 5000,
	playlistLink: 500,
	spotifyEmbedCode: 2000,
	backgroundLink: 500,
	previewImageLink: 500,
	comment: 500,
	guestName: 100,
	email: 254,
	dietaryRestrictions: 200,
	maxGuests: 20,
	galleryName: 100,
	/** Slide show photo duration, in seconds. */
	photoSecondsMin: 3,
	photoSecondsMax: 120,
	galleryDescription: 1000,
	fileName: 255,
	/** Largest file a guest can upload, in bytes (below 4 GiB, so zips need no ZIP64 sizes). */
	mediaBytes: 4_000_000_000,
	/** Largest thumbnail, in bytes. */
	thumbnailBytes: 2_000_000
} as const;
