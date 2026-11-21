import { redirect } from '@sveltejs/kit';
import { api, many, toEvent, toInvitation, included, one } from '#lib/jsonapi-client.ts';
import { apiFailure, eventAttributes, formValues } from '#lib/server/forms.ts';
import { BASE_PATH } from '#lib/config.ts';
import { maybeRange } from '#lib/maybe.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ fetch }) => {
	const doc = await api(fetch, '/events?include=invitations&sort=-dateStart');
	const invitations = included(doc, 'invitations').map(toInvitation);
	const events = many(doc).map((resource) => {
		const event = toEvent(resource);
		const mine = invitations.filter((invitation) => invitation.eventId === event.id);
		return {
			...event,
			stats: {
				invitations: mine.length,
				// Guest counts, from the counts stored on each invitation.
				attending: mine.reduce((sum, i) => sum + i.attendingCount, 0),
				maybe: maybeRange(mine),
				no: mine.reduce((sum, i) => sum + i.notAttendingCount, 0)
			}
		};
	});
	return { events };
};

export const actions: Actions = {
	createEvent: async ({ request, fetch }) => {
		const values = formValues(await request.formData());
		let slug: string;
		try {
			const doc = await api(fetch, '/events', {
				method: 'POST',
				body: { data: { type: 'events', attributes: eventAttributes(values) } }
			});
			slug = toEvent(one(doc)).slug;
		} catch (err) {
			return apiFailure(err, 'createEvent', values);
		}
		redirect(303, `${BASE_PATH}/admin/events/${slug}`);
	}
};
