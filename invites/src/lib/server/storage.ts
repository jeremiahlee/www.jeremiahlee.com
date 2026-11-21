import { env } from 'cloudflare:workers';
import { deleteMediaRows, type MediaRow } from './db';

/** Uploaded files live in R2: originals under media/, JPEG previews under thumbnails/. */

function bucket(): R2Bucket {
	return env.MEDIA;
}

export const originalKey = (mediaId: string) => `media/${mediaId}`;
export const thumbnailKey = (mediaId: string) => `thumbnails/${mediaId}.jpg`;

/**
 * Files are uploaded in parts so they can be larger than the 100 MB a Worker
 * request can carry. R2 needs every part but the last to be the same size, and
 * at least 5 MiB.
 */
export const PART_SIZE = 20 * 1024 * 1024;

export function partCount(size: number): number {
	return Math.max(1, Math.ceil(size / PART_SIZE));
}

/** The exact length part `partNumber` (from 1) of a file of `size` bytes must have. */
export function partLength(size: number, partNumber: number): number {
	return Math.min(PART_SIZE, size - (partNumber - 1) * PART_SIZE);
}

export async function startUpload(
	mediaId: string,
	contentType: string,
	metadata: Record<string, string>
): Promise<string> {
	const upload = await bucket().createMultipartUpload(originalKey(mediaId), {
		httpMetadata: { contentType },
		customMetadata: metadata
	});
	return upload.uploadId;
}

export function resumeUpload(mediaId: string, uploadId: string): R2MultipartUpload {
	return bucket().resumeMultipartUpload(originalKey(mediaId), uploadId);
}

export function headOriginal(mediaId: string): Promise<R2Object | null> {
	return bucket().head(originalKey(mediaId));
}

export function getOriginal(mediaId: string): Promise<R2ObjectBody | null> {
	return bucket().get(originalKey(mediaId));
}

export async function putThumbnail(mediaId: string, jpeg: ArrayBuffer): Promise<void> {
	await bucket().put(thumbnailKey(mediaId), jpeg, { httpMetadata: { contentType: 'image/jpeg' } });
}

/** Deletes the files of these uploads from R2, aborting any unfinished upload. */
async function removeFiles(rows: MediaRow[]): Promise<void> {
	const keys = rows.flatMap((row) => [originalKey(row.id), thumbnailKey(row.id)]);
	const aborts = rows
		.filter((row) => row.upload_id)
		.map((row) =>
			resumeUpload(row.id, row.upload_id as string)
				.abort()
				.catch(() => {
					// Already completed, aborted, or expired.
				})
		);
	// R2 deletes at most 1000 keys per call.
	const deletes = [];
	for (let i = 0; i < keys.length; i += 1000) deletes.push(bucket().delete(keys.slice(i, i + 1000)));
	await Promise.all([...aborts, ...deletes]);
}

/** Deletes uploads: their rows first, so they stop showing, then their files. */
export async function deleteMedia(rows: MediaRow[]): Promise<void> {
	if (rows.length === 0) return;
	await deleteMediaRows(rows.map((row) => row.id));
	await removeFiles(rows);
}

/**
 * Deletes the files of uploads whose rows a database cascade already removed
 * (or is about to). Failures are logged, not thrown: the parent is gone either way.
 */
export async function deleteFilesOf(rows: MediaRow[]): Promise<void> {
	try {
		await removeFiles(rows);
	} catch (err) {
		console.error('Could not delete uploaded files from R2', err);
	}
}

/**
 * Responds with an R2 object, supporting Range requests (needed to play video
 * in Safari) and conditional requests.
 */
export async function serveObject(
	request: Request,
	key: string,
	options: { contentType: string; fileName?: string; download?: boolean }
): Promise<Response> {
	const object = await bucket().get(key, { range: request.headers, onlyIf: request.headers });
	if (!object) {
		return new Response('Not found', {
			status: 404,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
		});
	}

	const headers = new Headers({
		'content-type': options.contentType,
		etag: object.httpEtag,
		'last-modified': object.uploaded.toUTCString(),
		'accept-ranges': 'bytes',
		// Uploads never change; they can only be deleted.
		'cache-control': 'private, max-age=86400',
		// Never run anything a guest uploaded as a page.
		'content-security-policy': 'sandbox'
	});
	if (options.fileName) {
		const disposition = options.download ? 'attachment' : 'inline';
		const ascii = options.fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
		headers.set(
			'content-disposition',
			`${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(options.fileName)}`
		);
	}

	// A failed precondition returns the object without a body.
	if (!('body' in object)) {
		const conditionalGet = request.headers.has('if-none-match') || request.headers.has('if-modified-since');
		return new Response(null, { status: conditionalGet ? 304 : 412, headers });
	}

	const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
	if (range && request.headers.has('range')) {
		const offset = range.suffix !== undefined ? object.size - range.suffix : (range.offset ?? 0);
		const length = range.suffix ?? range.length ?? object.size - offset;
		headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
		headers.set('content-length', String(length));
		return new Response(object.body, { status: 206, headers });
	}

	headers.set('content-length', String(object.size));
	return new Response(object.body, { headers });
}
