import { BASE_PATH } from '#lib/config.ts';
import type { Gallery, Invitation, InviteEvent, LogEntry } from '#lib/types.ts';
import type { MediaRecord } from './db';

/**
 * Who is looking at galleries and media: the admin, or the guests of one
 * invitation. Guests get links that carry their own invitation ID, and never
 * see the invitation IDs of other guests' uploads.
 */
export type Viewer = { admin: true } | { admin: false; invitationId: string };

/** Builds JSON:API resource objects and links for events, invitations, galleries, and media. */
export class Serializer {
	readonly api: string;
	readonly site: string;

	constructor(url: URL) {
		this.site = `${url.origin}${BASE_PATH}`;
		this.api = `${this.site}/api`;
	}

	eventUrl(event: Pick<InviteEvent, 'slug'>): string {
		return `${this.api}/events/${encodeURIComponent(event.slug)}`;
	}

	invitationUrl(invitation: Pick<Invitation, 'id'>): string {
		return `${this.api}/invitations/${invitation.id}`;
	}

	/** The page an invited guest opens to respond. */
	rsvpUrl(invitation: Pick<Invitation, 'id'>): string {
		return `${this.site}/${invitation.id}`;
	}

	/**
	 * @param invitations When given, the `invitations` relationship includes
	 * resource linkage. Omit it for guests, who only see the event itself.
	 */
	event(event: InviteEvent, options: { admin: boolean; invitations?: Invitation[] }) {
		const self = this.eventUrl(event);
		return {
			type: 'events',
			id: event.id,
			attributes: {
				slug: event.slug,
				title: event.title,
				dateStart: event.dateStart,
				dateEnd: event.dateEnd,
				location: event.location,
				whenNotes: event.whenNotes,
				whereNotes: event.whereNotes,
				notes: event.notes,
				playlistLink: event.playlistLink,
				spotifyEmbedCode: event.spotifyEmbedCode,
				backgroundLink: event.backgroundLink,
				previewImageLink: event.previewImageLink,
				createdAt: event.createdAt,
				updatedAt: event.updatedAt
			},
			...(options.admin
				? {
						relationships: {
							invitations: {
								links: { related: `${self}/invitations` },
								...(options.invitations
									? {
											data: options.invitations.map((invitation) => ({
												type: 'invitations',
												id: invitation.id
											}))
										}
									: {})
							}
						}
					}
				: {}),
			links: { self }
		};
	}

	/** An entry in an invitation's history log. Admin only. */
	logEntry(entry: LogEntry) {
		return {
			type: 'logEntries',
			id: entry.id,
			attributes: {
				kind: entry.kind,
				message: entry.message,
				guestId: entry.guestId,
				createdAt: entry.createdAt
			},
			relationships: {
				invitation: {
					data: { type: 'invitations', id: entry.invitationId },
					links: { related: `${this.api}/invitations/${entry.invitationId}` }
				}
			}
		};
	}

	invitation(invitation: Invitation, event: Pick<InviteEvent, 'id' | 'slug'>) {
		return {
			type: 'invitations',
			id: invitation.id,
			attributes: {
				attendingCount: invitation.attendingCount,
				notAttendingCount: invitation.notAttendingCount,
				pendingCount: invitation.pendingCount,
				respondedAt: invitation.respondedAt,
				comment: invitation.comment,
				guests: invitation.guests,
				maxGuests: invitation.maxGuests,
				createdAt: invitation.createdAt,
				updatedAt: invitation.updatedAt
			},
			relationships: {
				event: {
					data: { type: 'events', id: event.id },
					links: { related: this.eventUrl(event) }
				}
			},
			links: {
				self: this.invitationUrl(invitation),
				rsvp: { href: this.rsvpUrl(invitation), title: 'Response page for guests', type: 'text/html' }
			}
		};
	}

	galleryUrl(gallery: Pick<Gallery, 'id'>): string {
		return `${this.api}/galleries/${gallery.id}`;
	}

	/** The gallery's public slide show page. */
	slideshowUrl(event: Pick<InviteEvent, 'slug'>, gallery: Pick<Gallery, 'slug'>): string {
		return `${this.site}/${event.slug}/galleries/${gallery.slug}/`;
	}

	/** The admin's zip download of every upload in a gallery. */
	galleryDownloadUrl(gallery: Pick<Gallery, 'id'>): string {
		return `${this.site}/admin/galleries/${gallery.id}/download`;
	}

	mediaUrl(media: Pick<MediaRecord, 'id'>, viewer: Viewer): string {
		return viewer.admin
			? `${this.api}/media/${media.id}`
			: `${this.api}/invitations/${viewer.invitationId}/media/${media.id}`;
	}

	/** Where the viewer opens the original file; add `/thumbnail` for the preview. */
	fileUrl(media: Pick<MediaRecord, 'id'>, viewer: Viewer): string {
		return viewer.admin
			? `${this.site}/admin/media/${media.id}`
			: `${this.site}/${viewer.invitationId}/media/${media.id}`;
	}

	/** @param media When given, the `media` relationship includes resource linkage. */
	gallery(
		gallery: Gallery,
		event: Pick<InviteEvent, 'id' | 'slug'>,
		viewer: Viewer,
		media?: MediaRecord[]
	) {
		return {
			type: 'galleries',
			id: gallery.id,
			attributes: {
				slug: gallery.slug,
				name: gallery.name,
				description: gallery.description,
				visibility: gallery.visibility,
				photoSeconds: gallery.photoSeconds,
				slideshowPublic: gallery.slideshowPublic,
				createdAt: gallery.createdAt,
				updatedAt: gallery.updatedAt
			},
			relationships: {
				event: {
					data: { type: 'events', id: event.id },
					...(viewer.admin ? { links: { related: this.eventUrl(event) } } : {})
				},
				...(media
					? { media: { data: media.map((item) => ({ type: 'media', id: item.id })) } }
					: {})
			},
			...(viewer.admin
				? {
						links: {
							self: this.galleryUrl(gallery),
							download: {
								href: this.galleryDownloadUrl(gallery),
								title: 'Zip of every upload, in a folder per guest',
								type: 'application/zip'
							},
							...(gallery.slideshowPublic
								? {
										slideshow: {
											href: this.slideshowUrl(event, gallery),
											title: 'Public slide show',
											type: 'text/html'
										}
									}
								: {})
						}
					}
				: {})
		};
	}

	media(media: MediaRecord, viewer: Viewer) {
		const own = viewer.admin || media.invitation_id === viewer.invitationId;
		const file = this.fileUrl(media, viewer);
		return {
			type: 'media',
			id: media.id,
			attributes: {
				fileName: media.file_name,
				contentType: media.content_type,
				size: media.size,
				guestId: media.guest_id,
				guestName: media.guest_name,
				hasThumbnail: media.has_thumbnail === 1,
				status: media.completed_at ? 'complete' : 'uploading',
				createdAt: media.created_at
			},
			relationships: {
				gallery: { data: { type: 'galleries', id: media.gallery_id } },
				// Another invitation's ID is that invitation's credential.
				...(own ? { invitation: { data: { type: 'invitations', id: media.invitation_id } } } : {})
			},
			links: {
				self: this.mediaUrl(media, viewer),
				file: { href: file, type: media.content_type },
				...(media.has_thumbnail ? { thumbnail: { href: `${file}/thumbnail`, type: 'image/jpeg' } } : {})
			}
		};
	}
}
