import { error, fail, redirect } from '@sveltejs/kit';
import { BASE_PATH } from '#lib/config.ts';
import {
	api,
	ApiRequestError,
	included,
	many,
	one,
	toEvent,
	toGallery,
	toInvitation,
	toLogEntry,
	toMedia
} from '#lib/jsonapi-client.ts';
import {
	apiFailure,
	eventAttributes,
	formValues,
	galleryAttributes,
	guestRowsFromForm,
	guestsFromForm
} from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch, params }) => {
	try {
		const slug = encodeURIComponent(params.slug);
		const [doc, galleriesDoc, logDoc] = await Promise.all([
			api(fetch, `/events/${slug}?include=invitations`),
			api(fetch, `/events/${slug}/galleries?include=media`),
			api(fetch, `/events/${slug}/log`)
		]);
		return {
			event: toEvent(one(doc)),
			invitations: included(doc, 'invitations').map(toInvitation),
			galleries: many(galleriesDoc).map(toGallery),
			media: included(galleriesDoc, 'media').map(toMedia),
			log: many(logDoc).map(toLogEntry)
		};
	} catch (err) {
		if (err instanceof ApiRequestError && err.status === 404) error(404, 'Event not found');
		throw err;
	}
};

export const actions: Actions = {
	updateEvent: async ({ request, fetch, params }) => {
		const values = formValues(await request.formData());
		let slug: string;
		try {
			const current = toEvent(one(await api(fetch, `/events/${encodeURIComponent(params.slug)}`)));
			const doc = await api(fetch, `/events/${encodeURIComponent(params.slug)}`, {
				method: 'PATCH',
				body: { data: { type: 'events', id: current.id, attributes: eventAttributes(values) } }
			});
			slug = toEvent(one(doc)).slug;
		} catch (err) {
			return apiFailure(err, 'updateEvent', values);
		}
		if (slug !== params.slug) redirect(303, `${BASE_PATH}/admin/events/${slug}`);
		return { form: 'updateEvent', success: true };
	},

	deleteEvent: async ({ fetch, params }) => {
		try {
			await api(fetch, `/events/${encodeURIComponent(params.slug)}`, { method: 'DELETE' });
		} catch (err) {
			return apiFailure(err, 'deleteEvent');
		}
		redirect(303, `${BASE_PATH}/admin`);
	},

	createInvitation: async ({ request, fetch, params }) => {
		const form = await request.formData();
		const values = formValues(form);
		try {
			const event = toEvent(one(await api(fetch, `/events/${encodeURIComponent(params.slug)}`)));
			const doc = await api(fetch, '/invitations', {
				method: 'POST',
				body: {
					data: {
						type: 'invitations',
						attributes: { guests: guestsFromForm(form), maxGuests: Number(values.maxGuests) },
						relationships: { event: { data: { type: 'events', id: event.id } } }
					}
				}
			});
			const invitation = toInvitation(one(doc));
			return {
				form: 'createInvitation',
				created: {
					id: invitation.id,
					names: invitation.guests.map((guest) => guest.name).join(', '),
					rsvpUrl: invitation.rsvpUrl
				}
			};
		} catch (err) {
			return apiFailure(err, 'createInvitation', values, guestRowsFromForm(form));
		}
	},

	updateInvitation: async ({ request, fetch }) => {
		const form = await request.formData();
		const values = formValues(form);
		const id = values.id ?? '';
		try {
			const current = toInvitation(one(await api(fetch, `/invitations/${encodeURIComponent(id)}`)));
			await api(fetch, `/invitations/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: {
					data: {
						type: 'invitations',
						id,
						attributes: {
							maxGuests: Number(values.maxGuests),
							guests: guestsFromForm(form, current.guests)
						}
					}
				}
			});
		} catch (err) {
			return apiFailure(err, `updateInvitation:${id}`, values, guestRowsFromForm(form));
		}
		return { form: `updateInvitation:${id}`, success: true };
	},

	deleteInvitation: async ({ request, fetch }) => {
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { form: 'deleteInvitation', message: 'Missing invitation ID.' });
		try {
			await api(fetch, `/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' });
		} catch (err) {
			return apiFailure(err, 'deleteInvitation');
		}
		return { form: 'deleteInvitation', success: true };
	},

	sendCalendar: async ({ request, fetch }) => {
		const values = formValues(await request.formData());
		const id = values.id ?? '';
		const form = `sendCalendar:${id}`;
		try {
			const doc = await api(fetch, `/invitations/${encodeURIComponent(id)}/calendar-emails`, {
				method: 'POST',
				body: { data: { type: 'calendarEmails', attributes: { guestId: values.guestId ?? '' } } }
			});
			return { form, success: true, message: String(one(doc).attributes.message) };
		} catch (err) {
			return apiFailure(err, form, values);
		}
	},

	createGallery: async ({ request, fetch, params }) => {
		const values = formValues(await request.formData());
		try {
			const event = toEvent(one(await api(fetch, `/events/${encodeURIComponent(params.slug)}`)));
			await api(fetch, '/galleries', {
				method: 'POST',
				body: {
					data: {
						type: 'galleries',
						attributes: galleryAttributes(values),
						relationships: { event: { data: { type: 'events', id: event.id } } }
					}
				}
			});
		} catch (err) {
			return apiFailure(err, 'createGallery', values);
		}
		return { form: 'createGallery', success: true };
	},

	updateGallery: async ({ request, fetch }) => {
		const values = formValues(await request.formData());
		const id = values.id ?? '';
		try {
			await api(fetch, `/galleries/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: { data: { type: 'galleries', id, attributes: galleryAttributes(values) } }
			});
		} catch (err) {
			return apiFailure(err, `updateGallery:${id}`, values);
		}
		return { form: `updateGallery:${id}`, success: true };
	},

	deleteGallery: async ({ request, fetch }) => {
		const id = String((await request.formData()).get('id') ?? '');
		try {
			await api(fetch, `/galleries/${encodeURIComponent(id)}`, { method: 'DELETE' });
		} catch (err) {
			return apiFailure(err, 'deleteGallery');
		}
		return { form: 'deleteGallery', success: true };
	},

	deleteMedia: async ({ request, fetch }) => {
		const id = String((await request.formData()).get('id') ?? '');
		try {
			await api(fetch, `/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
		} catch (err) {
			return apiFailure(err, 'deleteMedia');
		}
		return { form: 'deleteMedia', success: true };
	}
};
