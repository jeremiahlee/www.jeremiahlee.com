import { BASE_PATH } from './config';
import type { Gallery, Invitation, InviteEvent, LogEntry, Media } from './types';

/** A minimal JSON:API client for this app's own API. Works in load functions and the browser. */

export const MEDIA_TYPE = 'application/vnd.api+json';

export interface ApiErrorObject {
	status?: string;
	title?: string;
	detail?: string;
	source?: { pointer?: string; parameter?: string; header?: string };
}

export interface Resource {
	type: string;
	id: string;
	attributes: Record<string, unknown>;
	relationships?: Record<string, { data?: { type: string; id: string } | { type: string; id: string }[] | null }>;
	links?: Record<string, string | { href: string }>;
}

export interface ApiDocument {
	data?: Resource | Resource[] | null;
	included?: Resource[];
	meta?: Record<string, unknown>;
}

export class ApiRequestError extends Error {
	readonly status: number;
	readonly errors: ApiErrorObject[];

	constructor(status: number, errors: ApiErrorObject[]) {
		super(errors.map((e) => e.detail ?? e.title).join(' ') || `Request failed (${status})`);
		this.status = status;
		this.errors = errors;
	}

	/**
	 * Maps errors to form field names using the last segment of each source
	 * pointer, e.g. `/data/attributes/guests/1/name` → `guests.1.name`.
	 */
	fieldErrors(): Record<string, string> {
		const fields: Record<string, string> = {};
		for (const err of this.errors) {
			const pointer = err.source?.pointer;
			if (!pointer?.startsWith('/data/attributes/')) continue;
			const key = pointer.slice('/data/attributes/'.length).replaceAll('/', '.');
			fields[key] ??= err.detail ?? err.title ?? 'Invalid value';
		}
		return fields;
	}
}

/**
 * Calls the API. `path` is relative to the API root, e.g. `/events?include=invitations`.
 * Returns null for 204 No Content.
 */
export async function api(
	fetcher: typeof fetch,
	path: string,
	init: { method?: string; body?: unknown } = {}
): Promise<ApiDocument | null> {
	const response = await fetcher(`${BASE_PATH}/api${path}`, {
		method: init.method ?? 'GET',
		headers: {
			accept: MEDIA_TYPE,
			...(init.body !== undefined ? { 'content-type': MEDIA_TYPE } : {})
		},
		body: init.body !== undefined ? JSON.stringify(init.body) : undefined
	});

	if (response.status === 204) return null;

	let body: { data?: unknown; included?: unknown; errors?: ApiErrorObject[] } = {};
	try {
		body = await response.json();
	} catch {
		// Non-JSON:API failure (for example, a network error page)
	}

	if (!response.ok) {
		throw new ApiRequestError(
			response.status,
			body.errors ?? [{ status: String(response.status), title: response.statusText }]
		);
	}

	return body as ApiDocument;
}

export function toEvent(resource: Resource): InviteEvent {
	return { id: resource.id, ...(resource.attributes as Omit<InviteEvent, 'id'>) };
}

export function toInvitation(resource: Resource): Invitation & { rsvpUrl: string } {
	const event = resource.relationships?.event?.data as { id: string };
	const rsvp = resource.links?.rsvp;
	return {
		id: resource.id,
		eventId: event.id,
		...(resource.attributes as Omit<Invitation, 'id' | 'eventId'>),
		rsvpUrl: typeof rsvp === 'string' ? rsvp : (rsvp?.href ?? '')
	};
}

export function many(document: ApiDocument | null): Resource[] {
	const data = document?.data;
	return Array.isArray(data) ? data : data ? [data] : [];
}

export function one(document: ApiDocument | null): Resource {
	const data = document?.data;
	if (!data || Array.isArray(data)) throw new Error('Expected a single resource');
	return data;
}

export function included(document: ApiDocument | null, type: string): Resource[] {
	return (document?.included ?? []).filter((resource) => resource.type === type);
}

function linkHref(resource: Resource, name: string): string | null {
	const link = resource.links?.[name];
	return typeof link === 'string' ? link : (link?.href ?? null);
}

function relatedId(resource: Resource, name: string): string | null {
	const data = resource.relationships?.[name]?.data;
	return data && !Array.isArray(data) ? data.id : null;
}

export function toGallery(
	resource: Resource
): Gallery & { downloadUrl: string | null; slideshowUrl: string | null } {
	return {
		id: resource.id,
		eventId: relatedId(resource, 'event') as string,
		...(resource.attributes as Omit<Gallery, 'id' | 'eventId'>),
		downloadUrl: linkHref(resource, 'download'),
		slideshowUrl: linkHref(resource, 'slideshow')
	};
}

export function toMedia(resource: Resource): Media {
	const attributes = resource.attributes as Pick<
		Media,
		'guestId' | 'guestName' | 'fileName' | 'contentType' | 'size' | 'hasThumbnail' | 'createdAt'
	>;
	return {
		id: resource.id,
		galleryId: relatedId(resource, 'gallery') as string,
		invitationId: relatedId(resource, 'invitation'),
		guestId: attributes.guestId,
		guestName: attributes.guestName,
		fileName: attributes.fileName,
		contentType: attributes.contentType,
		size: attributes.size,
		hasThumbnail: attributes.hasThumbnail,
		createdAt: attributes.createdAt,
		fileUrl: linkHref(resource, 'file') ?? '',
		thumbnailUrl: linkHref(resource, 'thumbnail')
	};
}

export function toLogEntry(resource: Resource): LogEntry {
	return {
		id: resource.id,
		invitationId: relatedId(resource, 'invitation') as string,
		...(resource.attributes as Omit<LogEntry, 'id' | 'invitationId'>)
	};
}
