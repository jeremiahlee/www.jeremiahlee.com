/**
 * Makes a small JPEG preview of a photo or video in the browser, so the
 * original can be uploaded untouched. Returns null when the browser cannot
 * decode the file (for example, HEIC outside Safari); the gallery then shows
 * the file type instead.
 */

const MAX_EDGE = 640;
const QUALITY = 0.82;
const TIMEOUT_MS = 15_000;

interface Frame {
	image: CanvasImageSource;
	width: number;
	height: number;
	cleanup: () => void;
}

export function isVideo(contentType: string, fileName: string): boolean {
	return contentType.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(fileName);
}

export async function makeThumbnail(file: File): Promise<Blob | null> {
	let frame: Frame | null = null;
	try {
		frame = isVideo(file.type, file.name) ? await videoFrame(file) : await imageFrame(file);
		return await toJpeg(frame);
	} catch {
		return null;
	} finally {
		frame?.cleanup();
	}
}

function waitFor(target: EventTarget, event: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => done(new Error(`Timed out waiting for ${event}`)), TIMEOUT_MS);
		const onEvent = () => done();
		const onError = () => done(new Error(`Could not load the file (${event})`));
		function done(error?: Error) {
			clearTimeout(timer);
			target.removeEventListener(event, onEvent);
			target.removeEventListener('error', onError);
			if (error) reject(error);
			else resolve();
		}
		target.addEventListener(event, onEvent, { once: true });
		target.addEventListener('error', onError, { once: true });
	});
}

async function imageFrame(file: File): Promise<Frame> {
	try {
		const bitmap = await createImageBitmap(file);
		return { image: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
	} catch {
		// Safari decodes HEIC in an <img> even where createImageBitmap cannot.
		const url = URL.createObjectURL(file);
		const image = new Image();
		image.src = url;
		try {
			await image.decode();
		} catch (err) {
			URL.revokeObjectURL(url);
			throw err;
		}
		return {
			image,
			width: image.naturalWidth,
			height: image.naturalHeight,
			cleanup: () => URL.revokeObjectURL(url)
		};
	}
}

async function videoFrame(file: File): Promise<Frame> {
	const url = URL.createObjectURL(file);
	const video = document.createElement('video');
	const cleanup = () => {
		video.removeAttribute('src');
		video.load();
		URL.revokeObjectURL(url);
	};
	try {
		video.muted = true;
		video.playsInline = true;
		video.preload = 'auto';
		const loaded = waitFor(video, 'loadeddata');
		video.src = url;
		video.load();
		await loaded;
		// A moment in, to skip a black first frame.
		const seeked = waitFor(video, 'seeked');
		video.currentTime = Math.min(1, (video.duration || 0) / 2);
		await seeked;
		return { image: video, width: video.videoWidth, height: video.videoHeight, cleanup };
	} catch (err) {
		cleanup();
		throw err;
	}
}

function toJpeg(frame: Frame): Promise<Blob | null> {
	if (!frame.width || !frame.height) return Promise.resolve(null);
	const scale = Math.min(1, MAX_EDGE / Math.max(frame.width, frame.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(frame.width * scale);
	canvas.height = Math.round(frame.height * scale);
	const context = canvas.getContext('2d');
	if (!context) return Promise.resolve(null);
	context.imageSmoothingQuality = 'high';
	context.drawImage(frame.image, 0, 0, canvas.width, canvas.height);
	return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
}
