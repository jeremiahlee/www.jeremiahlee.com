import { error } from '@sveltejs/kit';
import {
	api,
	ApiRequestError,
	included,
	many,
	one,
	toEvent,
	toGallery,
	toInvitation,
	toMedia
} from '#lib/jsonapi-client.ts';
import { renderMarkdown } from '#lib/server/markdown.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, params }) => {
	try {
		const id = encodeURIComponent(params.id);
		const [doc, galleriesDoc] = await Promise.all([
			api(fetch, `/invitations/${id}?include=event`),
			api(fetch, `/invitations/${id}/galleries?include=media`)
		]);
		const event = toEvent(included(doc, 'events')[0]);
		return {
			invitation: toInvitation(one(doc)),
			event,
			// The notes as Markdown, rendered here so the renderer never reaches the browser.
			notesHtml: {
				notes: renderMarkdown(event.notes),
				whenNotes: renderMarkdown(event.whenNotes),
				whereNotes: renderMarkdown(event.whereNotes)
			},
			galleries: many(galleriesDoc).map(toGallery),
			media: included(galleriesDoc, 'media').map(toMedia)
		};
	} catch (err) {
		if (err instanceof ApiRequestError && err.status === 404) error(404, 'Invitation not found');
		throw err;
	}
};
