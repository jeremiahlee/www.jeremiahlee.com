import { invitationOr404, ownMediaOr404, visibleMediaOr404 } from '#lib/server/api.ts';
import { document, endpoint, noContent, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import { deleteMedia } from '#lib/server/storage.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async ({ url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const media = await visibleMediaOr404(invitation, params.mediaId);
	return document({
		links: { self: url.href },
		data: new Serializer(url).media(media, { admin: false, invitationId: invitation.id })
	});
});

/** Guests may delete uploads by anyone on their own invitation, and no one else's. */
export const DELETE: RequestHandler = endpoint(async ({ url, params }) => {
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	await deleteMedia([await ownMediaOr404(invitation, params.mediaId)]);
	return noContent();
});
