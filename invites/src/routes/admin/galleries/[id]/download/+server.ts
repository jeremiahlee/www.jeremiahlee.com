import { error } from '@sveltejs/kit';
import { galleryOr404 } from '#lib/server/api.ts';
import { findEventById, listMedia } from '#lib/server/db.ts';
import { ApiError } from '#lib/server/jsonapi.ts';
import { getOriginal } from '#lib/server/storage.ts';
import { safeName, uniqueName, zip, type ZipEntry } from '#lib/server/zip.ts';
import { slugify } from '#lib/slug.ts';
import type { RequestHandler } from './$types';

/**
 * A zip of every upload in a gallery, with a folder per guest. Two guests with
 * the same name get separate folders ("Sam", "Sam (2)").
 */
export const GET: RequestHandler = async ({ params }) => {
	let gallery;
	try {
		gallery = await galleryOr404(params.id);
	} catch (err) {
		if (err instanceof ApiError) error(err.status, err.message);
		throw err;
	}
	const event = await findEventById(gallery.eventId);
	const media = await listMedia([gallery.id]);

	const folders = new Map<string, { name: string; files: Set<string> }>();
	const takenFolders = new Set<string>();
	const entries: ZipEntry[] = media.map((item) => {
		const guestKey = `${item.invitation_id}/${item.guest_id}`;
		let folder = folders.get(guestKey);
		if (!folder) {
			folder = { name: uniqueName(safeName(item.guest_name, 'Guest'), takenFolders, false), files: new Set() };
			folders.set(guestKey, folder);
		}
		const file = uniqueName(safeName(item.file_name, 'file'), folder.files);
		return {
			name: `${folder.name}/${file}`,
			size: item.size,
			modified: new Date(item.created_at),
			open: async () => {
				const object = await getOriginal(item.id);
				if (!object) throw new Error(`Missing file for upload ${item.id}`);
				return object.body;
			}
		};
	});

	const { stream, size } = zip(entries);
	const fileName = `${[event?.slug, slugify(gallery.name)].filter(Boolean).join('-') || 'gallery'}.zip`;
	// In Workers, a FixedLengthStream sends Content-Length, so browsers show progress.
	let body: ReadableStream = stream;
	if (typeof FixedLengthStream !== 'undefined') {
		const fixed = new FixedLengthStream(size);
		stream.pipeTo(fixed.writable).catch((err) => console.error('Zip download failed', err));
		body = fixed.readable;
	}
	return new Response(body, {
		headers: {
			'content-type': 'application/zip',
			'content-length': String(size),
			'content-disposition': `attachment; filename="${fileName}"`,
			'cache-control': 'private, no-store'
		}
	});
};
