import { BASE_PATH } from './config';
import { api, ApiRequestError, MEDIA_TYPE, one, toMedia, type ApiErrorObject } from './jsonapi-client';
import { makeThumbnail } from './thumbnail';
import type { Media } from './types';

/**
 * Uploads a guest's photo or video to a gallery, unchanged, in parts (so files
 * can be larger than one request allows), plus a JPEG thumbnail made in the
 * browser. Browser only.
 */

/** Parts sent at the same time. */
const CONCURRENT_PARTS = 3;
const ATTEMPTS = 3;

export interface UploadOptions {
	invitationId: string;
	galleryId: string;
	guestId: string;
	file: File;
	/** Fraction uploaded, from 0 to 1. */
	onProgress?: (fraction: number) => void;
	/** Called with the thumbnail as soon as it is ready, to preview the upload. */
	onThumbnail?: (thumbnail: Blob) => void;
}

/** Sends one part with XMLHttpRequest, which (unlike fetch) reports upload progress. */
function putPart(url: string, body: Blob, onProgress: (loaded: number) => void): Promise<string> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.open('PUT', url);
		request.setRequestHeader('accept', MEDIA_TYPE);
		request.upload.onprogress = (event) => onProgress(event.loaded);
		request.onerror = () => reject(new TypeError('Network error'));
		request.onload = () => {
			let doc: { meta?: { etag?: string }; errors?: ApiErrorObject[] } = {};
			try {
				doc = JSON.parse(request.responseText);
			} catch {
				// Not JSON:API
			}
			if (request.status === 200 && doc.meta?.etag) resolve(doc.meta.etag);
			else reject(new ApiRequestError(request.status, doc.errors ?? [{ title: `Upload failed (${request.status})` }]));
		};
		request.send(body);
	});
}

/** Retries network failures and server errors; client errors are final. */
async function withRetries<T>(task: () => Promise<T>): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await task();
		} catch (err) {
			const retryable = !(err instanceof ApiRequestError) || err.status >= 500 || err.status === 0;
			if (!retryable || attempt >= ATTEMPTS) throw err;
			await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
		}
	}
}

export async function uploadMedia(options: UploadOptions): Promise<Media> {
	const { invitationId, galleryId, guestId, file } = options;
	const base = `/invitations/${invitationId}/media`;
	const thumbnail = makeThumbnail(file).then((blob) => {
		if (blob) options.onThumbnail?.(blob);
		return blob;
	});

	const created = await api(fetch, base, {
		method: 'POST',
		body: {
			data: {
				type: 'media',
				attributes: { fileName: file.name, contentType: file.type, size: file.size, guestId },
				relationships: { gallery: { data: { type: 'galleries', id: galleryId } } }
			}
		}
	});
	const mediaId = one(created).id;
	const partSize = Number(created?.meta?.partSize);
	const partCount = Number(created?.meta?.partCount);

	try {
		const loaded = Array.from({ length: partCount }, () => 0);
		const report = () => options.onProgress?.(loaded.reduce((a, b) => a + b, 0) / file.size);
		const parts: { partNumber: number; etag: string }[] = [];
		let next = 1;
		async function worker() {
			while (next <= partCount) {
				const partNumber = next++;
				const start = (partNumber - 1) * partSize;
				const body = file.slice(start, Math.min(start + partSize, file.size));
				const etag = await withRetries(() =>
					putPart(`${BASE_PATH}/api${base}/${mediaId}/parts/${partNumber}`, body, (bytes) => {
						loaded[partNumber - 1] = bytes;
						report();
					})
				);
				loaded[partNumber - 1] = body.size;
				report();
				parts.push({ partNumber, etag });
			}
		}
		await Promise.all(Array.from({ length: Math.min(CONCURRENT_PARTS, partCount) }, worker));

		// The thumbnail is optional: upload it if it was made, and carry on if it fails.
		const jpeg = await thumbnail;
		if (jpeg) {
			await fetch(`${BASE_PATH}/api${base}/${mediaId}/thumbnail`, {
				method: 'PUT',
				headers: { 'content-type': 'image/jpeg', accept: MEDIA_TYPE },
				body: jpeg
			}).catch(() => undefined);
		}

		const completed = await withRetries(() =>
			api(fetch, `${base}/${mediaId}/complete`, { method: 'POST', body: { meta: { parts } } })
		);
		return toMedia(one(completed));
	} catch (err) {
		// Don't leave a half-uploaded file behind.
		api(fetch, `${base}/${mediaId}`, { method: 'DELETE' }).catch(() => undefined);
		throw err;
	}
}

export async function deleteUpload(invitationId: string, mediaId: string): Promise<void> {
	await api(fetch, `/invitations/${invitationId}/media/${mediaId}`, { method: 'DELETE' });
}
