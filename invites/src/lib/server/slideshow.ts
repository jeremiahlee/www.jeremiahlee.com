import { BASE_PATH } from '#lib/config.ts';
import type { SlideItem } from '#lib/slideshow.ts';
import { isVideo } from '#lib/thumbnail.ts';
import type { Gallery, InviteEvent } from '#lib/types.ts';
import { findEvent, findGalleryBySlug, listMedia } from './db';

/**
 * A gallery's public slide show. Anyone with the link may watch, so it exists
 * only while the admin has turned on the gallery's "Public slide show".
 */
export interface PublicSlideshow {
	event: InviteEvent;
	gallery: Gallery;
}

/** The event and gallery for a slide show URL, or null when there is no public slide show. */
export async function findSlideshow(eventSlug: string, gallerySlug: string): Promise<PublicSlideshow | null> {
	const event = await findEvent(eventSlug);
	// findEvent also matches event IDs; slide show URLs use the slug only.
	if (!event || event.slug !== eventSlug) return null;
	const gallery = await findGalleryBySlug(event.id, gallerySlug);
	if (!gallery?.slideshowPublic) return null;
	return { event, gallery };
}

/**
 * Phone videos are often 10-bit HDR HEVC with a rotation flag, which TV
 * browsers show black, sideways, or squeezed. The slide show plays them
 * through Cloudflare Media Transformations instead, which makes an H.264 MP4
 * (no sound; the slide show is muted) at most 1920 pixels on its longer side.
 * Cloudflare limits: 100 MB input, and the output stops at 60 seconds. A video
 * it cannot convert fails to load, and the slide show skips it.
 * Media Transformations must be enabled for the zone (Cloudflare dashboard).
 */
const VIDEO_TRANSFORM = 'mode=video,width=1920,height=1920,fit=scale-down,audio=false';

/** Where the slide show loads a video: Cloudflare's converted copy, or the original when running locally. */
function videoUrl(origin: URL, path: string): string {
	// /cdn-cgi/media exists only behind Cloudflare, not in local development.
	if (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1') return path;
	return `/cdn-cgi/media/${VIDEO_TRANSFORM}/${origin.origin}${path}`;
}

/**
 * Every finished upload in the gallery, oldest first, with the uploader's
 * current name. `origin` is the request's URL, for converted videos.
 */
export async function slideItems({ event, gallery }: PublicSlideshow, origin: URL): Promise<SlideItem[]> {
	const base = `${BASE_PATH}/${event.slug}/galleries/${gallery.slug}/media`;
	return (await listMedia([gallery.id])).map((media) => {
		const video = isVideo(media.content_type, media.file_name);
		const path = `${base}/${media.id}`;
		return {
			id: media.id,
			url: video ? videoUrl(origin, path) : path,
			video,
			guestName: media.guest_name
		};
	});
}
