import { invitationOr404 } from '#lib/server/api.ts';
import { requireAdmin } from '#lib/server/auth.ts';
import { listLogEntries } from '#lib/server/db.ts';
import { document, endpoint, parseQuery } from '#lib/server/jsonapi.ts';
import { Serializer } from '#lib/server/resources.ts';
import type { RequestHandler } from './$types';

/** An invitation's history log, oldest first. Admin only. */
export const GET: RequestHandler = endpoint(async ({ request, url, params }) => {
	await requireAdmin(request);
	parseQuery(url);
	const invitation = await invitationOr404(params.id);
	const serializer = new Serializer(url);
	const entries = await listLogEntries([invitation.id]);
	return document({ links: { self: url.href }, data: entries.map((entry) => serializer.logEntry(entry)) });
});
