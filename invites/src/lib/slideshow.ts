/**
 * The public gallery slide show, in the browser. Photos slowly zoom and pan
 * (a Ken Burns effect) for the gallery's photo duration, then dissolve into
 * the next item. Videos play muted, dissolving out over their last 2 seconds.
 * Items come in a random order,
 * and none repeats until every item has been shown (a shuffled "bag" per round).
 *
 * Elements are created and animated directly (Web Animations API), which the
 * site's content security policy allows, unlike inline style attributes.
 */

/** One photo or video in a slide show. */
export interface SlideItem {
	id: string;
	/** Where to load the original file */
	url: string;
	video: boolean;
	/** The uploader's name */
	guestName: string;
}

export interface SlideshowListener {
	/** A new item started showing, or null when there is nothing to show. */
	onShow(item: SlideItem | null): void;
}

/** How long one item dissolves into the next. */
export const DISSOLVE_MS = 2000;
/** How long a file may take to load before it is skipped. */
const LOAD_TIMEOUT_MS = 30_000;
/** How long past its length a video may run (for buffering) before the show moves on. */
const VIDEO_GRACE_MS = 15_000;
/** A file that failed to load is tried again after this long (it may have been the network). */
const RETRY_BROKEN_MS = 10 * 60_000;
/** How far the Ken Burns effect zooms. */
const ZOOM = 1.15;

interface Slide {
	item: SlideItem;
	element: HTMLImageElement | HTMLVideoElement;
}

/** A timeout that can be cancelled. */
class Timer {
	private readonly handle: ReturnType<typeof setTimeout>;

	constructor(ms: number, callback: () => void) {
		this.handle = setTimeout(callback, Math.max(0, ms));
	}

	cancel() {
		clearTimeout(this.handle);
	}
}

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			onTimeout();
			reject(new Error('Timed out'));
		}, ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(err) => {
				clearTimeout(timer);
				reject(err);
			}
		);
	});
}

/** Loads and decodes a photo. Fails when the browser cannot display it (HEIC outside Safari). */
function loadImage(url: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.decoding = 'async';
	image.alt = '';
	image.src = url;
	return withTimeout(
		image.decode().then(() => image),
		LOAD_TIMEOUT_MS,
		() => image.removeAttribute('src')
	);
}

/** Loads a video's first frame. Fails when the browser cannot play it, or plays only its sound. */
function loadVideo(url: string): Promise<HTMLVideoElement> {
	const video = document.createElement('video');
	video.muted = true;
	video.defaultMuted = true;
	video.playsInline = true;
	video.preload = 'auto';
	video.setAttribute('muted', '');
	video.setAttribute('playsinline', '');
	const loaded = new Promise<HTMLVideoElement>((resolve, reject) => {
		video.addEventListener(
			'loadeddata',
			() => (video.videoWidth > 0 ? resolve(video) : reject(new Error('No picture'))),
			{ once: true }
		);
		video.addEventListener('error', () => reject(video.error), { once: true });
	});
	video.src = url;
	return withTimeout(loaded, LOAD_TIMEOUT_MS, () => dispose(video));
}

/** Stops and removes an element, and lets the browser free its file. */
function dispose(element: HTMLImageElement | HTMLVideoElement) {
	for (const animation of element.getAnimations()) animation.cancel();
	if (element instanceof HTMLVideoElement) {
		element.pause();
		element.removeAttribute('src');
		element.load();
	}
	element.remove();
}

function shuffle<T>(values: T[]): T[] {
	const result = [...values];
	for (let i = result.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	return result;
}

export class Slideshow {
	private items = new Map<string, SlideItem>();
	/** Items not yet shown this round. The next one is taken from the end. */
	private bag: string[] = [];
	/** Items that failed to load, and when. */
	private broken = new Map<string, number>();
	private current: Slide | null = null;
	/** The next item, loading while the current one shows. */
	private upcoming: { item: SlideItem; ready: Promise<Slide | null> } | null = null;
	private timer: Timer | null = null;
	/** Changes on every advance, so a slower earlier advance knows it was overtaken. */
	private generation = 0;
	private running = false;

	constructor(
		private readonly stage: HTMLElement,
		private readonly photoMs: number,
		private readonly listener: SlideshowListener
	) {}

	/** Sets the items to show. Call again with the latest list; new items join the current round. */
	setItems(list: SlideItem[]) {
		const ids = new Set(list.map((item) => item.id));
		for (const id of this.items.keys()) if (!ids.has(id)) this.items.delete(id);
		const added = list.filter((item) => !this.items.has(item.id));
		for (const item of list) this.items.set(item.id, item);

		this.bag = this.bag.filter((id) => this.items.has(id));
		if (this.running) {
			for (const item of added) {
				this.bag.splice(Math.floor(Math.random() * (this.bag.length + 1)), 0, item.id);
			}
		}
		if (this.upcoming && !this.items.has(this.upcoming.item.id)) this.discardUpcoming();
		// Waiting for uploads, and some arrived.
		if (this.running && !this.current && added.length > 0) void this.advance();
	}

	start() {
		if (this.running) return;
		this.running = true;
		void this.advance();
	}

	destroy() {
		this.running = false;
		this.generation++;
		this.timer?.cancel();
		this.discardUpcoming();
		for (const element of this.stage.querySelectorAll('img, video')) {
			dispose(element as HTMLImageElement | HTMLVideoElement);
		}
		this.current = null;
	}

	private isBroken(id: string): boolean {
		const failedAt = this.broken.get(id);
		return failedAt !== undefined && Date.now() - failedAt < RETRY_BROKEN_MS;
	}

	/** Takes the next item from this round's bag, starting a new shuffled round when it is empty. */
	private pick(): SlideItem | null {
		const available = [...this.items.keys()].filter((id) => !this.isBroken(id));
		if (available.length === 0) return null;
		this.bag = this.bag.filter((id) => this.items.has(id) && !this.isBroken(id));
		if (this.bag.length === 0) {
			this.bag = shuffle(available);
			// A new round never starts with the item on screen.
			const last = this.bag.length - 1;
			if (last > 0 && this.bag[last] === this.current?.item.id) {
				[this.bag[0], this.bag[last]] = [this.bag[last], this.bag[0]];
			}
		}
		return this.items.get(this.bag.pop() as string) ?? null;
	}

	private async load(item: SlideItem): Promise<Slide | null> {
		try {
			const element = item.video ? await loadVideo(item.url) : await loadImage(item.url);
			element.className = 'absolute inset-0 size-full object-contain';
			element.style.opacity = '0';
			return { item, element };
		} catch {
			this.broken.set(item.id, Date.now());
			return null;
		}
	}

	private prepare() {
		const item = this.pick();
		return item ? { item, ready: this.load(item) } : null;
	}

	private discardUpcoming() {
		this.upcoming?.ready.then((slide) => slide && dispose(slide.element));
		this.upcoming = null;
	}

	/** The next item that loads, skipping ones that fail. */
	private async nextSlide(): Promise<Slide | null> {
		for (let attempt = 0; attempt < 25; attempt++) {
			const upcoming = this.upcoming ?? this.prepare();
			this.upcoming = null;
			if (!upcoming) return null;
			const slide = await upcoming.ready;
			if (slide && this.items.has(slide.item.id)) return slide;
			if (slide) dispose(slide.element);
		}
		return null;
	}

	/** Shows the next item, dissolving from the one on screen. */
	private async advance() {
		const generation = ++this.generation;
		this.timer?.cancel();
		this.timer = null;

		const slide = await this.nextSlide();
		if (generation !== this.generation || !this.running) {
			if (slide) dispose(slide.element);
			return;
		}
		if (!slide) {
			// Nothing loaded: keep what is on screen (or the empty message) and try again later.
			if (!this.current) this.listener.onShow(null);
			this.timer = new Timer(this.current ? this.photoMs : 60_000, () => this.advance());
			return;
		}

		this.show(slide);
		if (!this.upcoming) this.upcoming = this.prepare();
	}

	private show(slide: Slide) {
		const previous = this.current;
		this.current = slide;
		const { element } = slide;
		const fade = { duration: DISSOLVE_MS, easing: 'ease-in-out', fill: 'forwards' } as const;

		this.stage.appendChild(element);
		element.animate([{ opacity: 0 }, { opacity: 1 }], fade);
		if (previous) {
			const out = previous.element.animate([{ opacity: 1 }, { opacity: 0 }], fade);
			const remove = () => dispose(previous.element);
			out.finished.then(remove, remove);
		}
		this.listener.onShow(slide.item);

		if (element instanceof HTMLVideoElement) this.playVideo(element);
		else this.kenBurns(element);
	}

	/** Slowly zooms in or out and pans, through the photo's time on screen and its dissolve out. */
	private kenBurns(image: HTMLImageElement) {
		// The furthest the zoomed photo can move (in % of its size) without its edge coming into view.
		const reach = ((ZOOM - 1) / 2 / ZOOM) * 100;
		const pan = () => `${((Math.random() * 2 - 1) * reach).toFixed(2)}%`;
		const wide = 'scale(1) translate(0, 0)';
		const close = `scale(${ZOOM}) translate(${pan()}, ${pan()})`;
		const zoomIn = Math.random() < 0.5;
		image.animate([{ transform: zoomIn ? wide : close }, { transform: zoomIn ? close : wide }], {
			duration: this.photoMs + DISSOLVE_MS,
			easing: 'linear',
			fill: 'forwards'
		});
		this.timer = new Timer(this.photoMs, () => this.advance());
	}

	/**
	 * Plays a video from the start. The dissolve to the next item starts when the
	 * video has as long left as the dissolve takes, so the video finishes as it
	 * fades out (it keeps playing during the dissolve). The dissolve never starts
	 * before the video has fully faded in, so a clip shorter than two dissolves
	 * moves on at its end instead.
	 */
	private playVideo(video: HTMLVideoElement) {
		const isCurrent = () => this.current?.element === video;
		let leaving = false;
		// Several triggers can fire close together; move on only once.
		const moveOn = () => {
			if (leaving || !isCurrent()) return;
			leaving = true;
			void this.advance();
		};
		// Playback time is reported only about 4 times a second, so once the dissolve
		// is near, a timer starts it on time.
		const dissolveSeconds = DISSOLVE_MS / 1000;
		let soon: ReturnType<typeof setTimeout> | undefined;
		video.addEventListener('timeupdate', () => {
			if (soon !== undefined || video.paused) return;
			const delay = Math.max(
				video.duration - video.currentTime - dissolveSeconds,
				dissolveSeconds - video.currentTime
			);
			if (delay > 0.5) return;
			soon = setTimeout(() => {
				soon = undefined;
				if (!video.paused) moveOn();
			}, Math.max(0, delay) * 1000);
		});
		// If the browser pauses the video, the timer is cancelled; playback reports its time again when resumed.
		video.addEventListener('pause', () => {
			clearTimeout(soon);
			soon = undefined;
		});
		video.addEventListener('ended', moveOn, { once: true });
		video.play().catch(() => {
			if (!isCurrent()) return;
			this.broken.set(this.current!.item.id, Date.now());
			moveOn();
		});
		// In case it stalls: move on a little after it should have ended.
		const length = Number.isFinite(video.duration) ? video.duration * 1000 : 10 * 60_000;
		this.timer = new Timer(length + VIDEO_GRACE_MS, moveOn);
	}
}
