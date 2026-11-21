<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { DISSOLVE_MS, Slideshow, type SlideItem } from '#lib/slideshow.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let stage = $state<HTMLDivElement>();
	let startButton = $state<HTMLButtonElement>();
	let show: Slideshow | null = null;
	let started = $state(false);
	let current = $state<SlideItem | null>(null);
	let empty = $state(false);
	let wakeLock: WakeLockSentinel | null = null;

	/** Re-reads the uploads, so new ones join and deleted ones leave. */
	async function refresh() {
		try {
			const response = await fetch(`${location.pathname.replace(/\/?$/, '/')}media`, {
				headers: { accept: 'application/json' },
				cache: 'no-store'
			});
			// 404: the admin turned the slide show off.
			if (response.ok || response.status === 404) {
				show?.setItems(((await response.json()) as { items: SlideItem[] }).items);
			}
		} catch {
			// Offline for a moment: keep showing what is loaded.
		}
	}

	async function keepAwake() {
		try {
			wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
		} catch {
			// Not supported, or not allowed right now.
		}
	}

	function start() {
		if (started) return;
		// Full screen must be requested right away, while the click or OK press still counts.
		if (!document.fullscreenElement) {
			document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
		}
		started = true;
		startButton?.blur();
		show?.start();
		void keepAwake();
	}

	onMount(() => {
		show = new Slideshow(stage as HTMLDivElement, data.photoSeconds * 1000, {
			onShow: (item) => {
				current = item;
				empty = item === null;
			}
		});
		show.setItems(data.items);
		startButton?.focus();

		const poll = setInterval(refresh, 60_000);
		// The screen wake lock ends when the page is hidden; take it again on return.
		const onVisibility = () => {
			if (started && document.visibilityState === 'visible') void keepAwake();
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			clearInterval(poll);
			document.removeEventListener('visibilitychange', onVisibility);
			show?.destroy();
			void wakeLock?.release();
		};
	});
</script>

<svelte:head>
	<title>{data.galleryName} · {data.eventTitle}</title>
</svelte:head>

<div class="fixed inset-0 overflow-hidden bg-black text-white {started ? 'cursor-none' : ''}">
	<div bind:this={stage} class="absolute inset-0"></div>

	{#if started && current?.guestName}
		{#key current.id}
			<p
				class="absolute right-[5%] bottom-[5%] max-w-[60%] rounded-full bg-black/50 px-6 py-2 text-right text-2xl font-medium sm:text-3xl lg:px-8 lg:py-3 lg:text-4xl"
				transition:fade={{ duration: DISSOLVE_MS }}
			>
				Shared by {current.guestName}
			</p>
		{/key}
	{/if}

	{#if started && empty}
		<div class="absolute inset-0 grid place-items-center p-[5%] text-center">
			<p class="text-2xl text-stone-300 lg:text-4xl">
				No photos or videos yet.<br />New uploads appear here automatically.
			</p>
		</div>
	{/if}

	{#if !started}
		<div class="absolute inset-0 grid place-items-center p-[5%] text-center">
			<div class="grid justify-items-center gap-6">
				<p class="text-xl text-stone-400 lg:text-2xl">{data.eventTitle}</p>
				<h1 class="font-display text-5xl font-semibold text-balance lg:text-7xl">{data.galleryName}</h1>
				<p class="text-lg text-stone-400 lg:text-xl">
					{data.items.length}
					{data.items.length === 1 ? 'photo or video' : 'photos and videos'} so far
				</p>
				<button
					bind:this={startButton}
					type="button"
					class="btn-primary mt-4 px-10 py-4 text-2xl lg:text-3xl"
					onclick={start}
				>
					Start slide show
				</button>
			</div>
		</div>
	{/if}
</div>
