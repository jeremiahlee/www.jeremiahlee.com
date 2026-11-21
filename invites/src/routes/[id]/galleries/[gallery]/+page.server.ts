import { error } from '@sveltejs/kit';
import { findSlideshow, slideItems } from '#lib/server/slideshow.ts';
import type { PageServerLoad } from './$types';

// The slide show's address is /invites/{event slug}/galleries/{gallery slug}/.
export const trailingSlash = 'always';

/** A gallery's public slide show. `params.id` is the event's slug here. */
export const load: PageServerLoad = async ({ params, url }) => {
	const slideshow = await findSlideshow(params.id, params.gallery);
	if (!slideshow) error(404, 'Not found');
	const { event, gallery } = slideshow;
	return {
		eventTitle: event.title,
		galleryName: gallery.name,
		photoSeconds: gallery.photoSeconds,
		items: await slideItems(slideshow, url)
	};
};
