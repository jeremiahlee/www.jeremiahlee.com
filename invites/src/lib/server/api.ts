import type { Gallery, Invitation, InviteEvent } from '#lib/types.ts';
import {
	findEvent,
	findGallery,
	findInvitation,
	findMedia,
	isUniqueViolation,
	listEvents,
	listInvitations,
	listMedia,
	type MediaRecord
} from './db';
import { INVITATION_ID_PATTERN, ULID_PATTERN } from './ids';
import { ApiError, error, type ResourceObject } from './jsonapi';
import type { Serializer, Viewer } from './resources';

export async function eventOr404(slugOrId: string): Promise<InviteEvent> {
	const event = await findEvent(slugOrId);
	if (!event) throw new ApiError(404, error(404, 'Not Found', 'No event has that slug or ID.'));
	return event;
}

export async function invitationOr404(id: string): Promise<Invitation> {
	const invitation = INVITATION_ID_PATTERN.test(id) ? await findInvitation(id) : null;
	if (!invitation) {
		throw new ApiError(404, error(404, 'Not Found', 'No invitation has that ID.'));
	}
	return invitation;
}

/** Sorts events in place by the parsed sort fields (default: soonest first). */
export function sortEvents(
	events: InviteEvent[],
	sort: { field: string; descending: boolean }[]
): InviteEvent[] {
	const keys = sort.length > 0 ? sort : [{ field: 'dateStart', descending: false }];
	const value = (event: InviteEvent, field: string): number | string => {
		switch (field) {
			case 'dateStart':
			case 'dateEnd':
			case 'createdAt':
			case 'updatedAt':
				return Date.parse(event[field]);
			default:
				return (event as unknown as Record<string, string>)[field]?.toLowerCase() ?? '';
		}
	};
	return events.sort((a, b) => {
		for (const { field, descending } of keys) {
			const [left, right] = [value(a, field), value(b, field)];
			if (left < right) return descending ? 1 : -1;
			if (left > right) return descending ? -1 : 1;
		}
		return 0;
	});
}

export const EVENT_SORT_FIELDS = ['dateStart', 'dateEnd', 'title', 'slug', 'createdAt', 'updatedAt'];

/** Reads `relationships.event` from an invitation resource and finds that event. */
export async function relatedEvent(resource: ResourceObject): Promise<InviteEvent> {
	const linkage = resource.relationships?.event?.data as { type?: unknown; id?: unknown } | undefined;
	const pointer = '/data/relationships/event';
	if (!linkage || linkage.type !== 'events' || typeof linkage.id !== 'string') {
		throw new ApiError(
			422,
			error(422, 'Event required', 'Set relationships.event.data to { "type": "events", "id": … }.', {
				pointer
			})
		);
	}
	const event = await findEvent(linkage.id);
	if (!event) {
		throw new ApiError(404, error(404, 'Related event not found', 'No event has that ID.', { pointer }));
	}
	return event;
}

export function rejectRelationships(resource: ResourceObject): void {
	if (resource.relationships && Object.keys(resource.relationships).length > 0) {
		throw new ApiError(
			403,
			error(403, 'Forbidden', 'Relationships cannot be changed with this request.', {
				pointer: '/data/relationships'
			})
		);
	}
}

/** Builds `data` + `included` for a list of events, optionally with their invitations. */
export async function eventsDocument(
	serializer: Serializer,
	events: InviteEvent[],
	includeInvitations: boolean
) {
	if (!includeInvitations) {
		return { data: events.map((event) => serializer.event(event, { admin: true })), included: undefined };
	}
	const invitations = await listInvitations(events.map((event) => event.id));
	const byEvent = new Map<string, Invitation[]>();
	for (const invitation of invitations) {
		byEvent.set(invitation.eventId, [...(byEvent.get(invitation.eventId) ?? []), invitation]);
	}
	const eventsById = new Map(events.map((event) => [event.id, event]));
	return {
		data: events.map((event) =>
			serializer.event(event, { admin: true, invitations: byEvent.get(event.id) ?? [] })
		),
		included: invitations.map((invitation) =>
			serializer.invitation(invitation, eventsById.get(invitation.eventId) as InviteEvent)
		)
	};
}

/** Builds `data` + `included` for a list of invitations, optionally with their events. */
export async function invitationsDocument(
	serializer: Serializer,
	invitations: Invitation[],
	includeEvent: boolean
) {
	const eventsById = new Map((await listEvents()).map((event) => [event.id, event]));
	const data = invitations.map((invitation) =>
		serializer.invitation(invitation, eventsById.get(invitation.eventId) as InviteEvent)
	);
	if (!includeEvent) return { data, included: undefined };
	const eventIds = new Set(invitations.map((invitation) => invitation.eventId));
	return {
		data,
		included: [...eventIds].map((id) =>
			serializer.event(eventsById.get(id) as InviteEvent, { admin: true })
		)
	};
}

export async function galleryOr404(id: string): Promise<Gallery> {
	const gallery = ULID_PATTERN.test(id) ? await findGallery(id) : null;
	if (!gallery) throw new ApiError(404, error(404, 'Not Found', 'No gallery has that ID.'));
	return gallery;
}

const mediaNotFound = () => new ApiError(404, error(404, 'Not Found', 'No upload has that ID.'));

export async function mediaOr404(id: string): Promise<MediaRecord> {
	const media = ULID_PATTERN.test(id) ? await findMedia(id) : null;
	if (!media) throw mediaNotFound();
	return media;
}

/**
 * Finds an upload that the invitation may see: its own (finished or not), or
 * a finished one in a gallery visible to the whole event.
 */
export async function visibleMediaOr404(invitation: Invitation, id: string): Promise<MediaRecord> {
	const media = await mediaOr404(id);
	if (media.invitation_id === invitation.id) return media;
	const gallery = await findGallery(media.gallery_id);
	const visible =
		media.completed_at !== null &&
		gallery?.visibility === 'event' &&
		gallery.eventId === invitation.eventId;
	if (!visible) throw mediaNotFound();
	return media;
}

/** Finds an upload made by the invitation's guests, which they may change or delete. */
export async function ownMediaOr404(invitation: Invitation, id: string): Promise<MediaRecord> {
	const media = await visibleMediaOr404(invitation, id);
	if (media.invitation_id !== invitation.id) {
		throw new ApiError(
			403,
			error(403, 'Forbidden', 'Only the guests on the invitation that uploaded this can change it.')
		);
	}
	return media;
}

/** Reads `relationships.gallery` from a media resource and finds that gallery. */
export async function relatedGallery(resource: ResourceObject): Promise<Gallery> {
	const linkage = resource.relationships?.gallery?.data as { type?: unknown; id?: unknown } | undefined;
	const pointer = '/data/relationships/gallery';
	if (!linkage || linkage.type !== 'galleries' || typeof linkage.id !== 'string') {
		throw new ApiError(
			422,
			error(422, 'Gallery required', 'Set relationships.gallery.data to { "type": "galleries", "id": … }.', {
				pointer
			})
		);
	}
	const gallery = ULID_PATTERN.test(linkage.id) ? await findGallery(linkage.id) : null;
	if (!gallery) {
		throw new ApiError(404, error(404, 'Related gallery not found', 'No gallery has that ID.', { pointer }));
	}
	return gallery;
}

/**
 * Builds `data` + `included` for an event's galleries, optionally with the
 * uploads the viewer may see.
 */
export async function galleriesDocument(
	serializer: Serializer,
	event: Pick<InviteEvent, 'id' | 'slug'>,
	galleries: Gallery[],
	viewer: Viewer,
	includeMedia: boolean
) {
	if (!includeMedia) {
		return { data: galleries.map((gallery) => serializer.gallery(gallery, event, viewer)), included: undefined };
	}
	const media = await listMedia(
		galleries.map((gallery) => gallery.id),
		viewer.admin ? undefined : viewer.invitationId
	);
	return {
		data: galleries.map((gallery) =>
			serializer.gallery(
				gallery,
				event,
				viewer,
				media.filter((item) => item.gallery_id === gallery.id)
			)
		),
		included: media.map((item) => serializer.media(item, viewer))
	};
}

/** Turns a duplicate gallery slug into a 409 on `slug`; rethrows anything else. */
export function gallerySlugConflict(err: unknown, slug: string | undefined): never {
	if (isUniqueViolation(err, 'galleries.slug')) {
		throw new ApiError(
			409,
			error(409, 'Slug taken', `Another gallery of this event already uses the slug "${slug}".`, {
				pointer: '/data/attributes/slug'
			})
		);
	}
	throw err;
}
