import { customAlphabet } from 'nanoid';
import { ulid } from 'ulid';

/** Lowercase letters and digits that are hard to confuse with each other. */
export const INVITATION_ID_ALPHABET = '346789abcdefghijkmnpqrtwxyz';
export const INVITATION_ID_LENGTH = 6;
export const INVITATION_ID_PATTERN = new RegExp(
	`^[${INVITATION_ID_ALPHABET}]{${INVITATION_ID_LENGTH}}$`
);

export const newInvitationId = customAlphabet(INVITATION_ID_ALPHABET, INVITATION_ID_LENGTH);

export function newEventId(): string {
	return ulid();
}

/** ULIDs for galleries and uploaded media. */
export const newGalleryId = ulid;
export const newMediaId = ulid;
export const newLogEntryId = ulid;

export const GUEST_ID_PATTERN = /^[0-9a-f]{10}$/;

/** 10 lowercase hex characters, matching the IDs migration 0007 gave existing guests. */
export function newGuestId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(5));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
