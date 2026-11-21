<script lang="ts">
	import { isVideo } from '#lib/thumbnail.ts';
	import type { Media } from '#lib/types.ts';

	/**
	 * A square thumbnail that opens the original in a new tab. With `ondelete`,
	 * a round × button asks for confirmation before deleting.
	 */
	let {
		media,
		ondelete
	}: {
		media: Pick<Media, 'fileName' | 'contentType' | 'fileUrl' | 'thumbnailUrl'>;
		ondelete?: () => Promise<void> | void;
	} = $props();

	let deleting = $state(false);
	const video = $derived(isVideo(media.contentType, media.fileName));
	const extension = $derived(media.fileName.split('.').pop()?.toUpperCase() ?? '');

	async function remove() {
		if (!ondelete || !confirm(`Delete ${media.fileName}? This cannot be undone.`)) return;
		deleting = true;
		try {
			await ondelete();
		} finally {
			deleting = false;
		}
	}
</script>

<div class="relative size-24 shrink-0 sm:size-28 {deleting ? 'opacity-40' : ''}">
	<a
		href={media.fileUrl}
		target="_blank"
		rel="noopener"
		class="block size-full overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200 dark:bg-stone-800 dark:ring-stone-700"
		title={media.fileName}
	>
		{#if media.thumbnailUrl}
			<img src={media.thumbnailUrl} alt={media.fileName} loading="lazy" class="size-full object-cover" />
		{:else}
			<span
				class="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-stone-600 dark:text-stone-300"
			>
				<span class="font-semibold">{extension}</span>
				<span class="line-clamp-2 break-all">{media.fileName}</span>
			</span>
		{/if}
		{#if video}
			<span
				class="absolute bottom-1.5 left-1.5 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
				aria-label="Video"
			>
				<svg viewBox="0 0 16 16" class="ml-0.5 size-3" fill="currentColor" aria-hidden="true">
					<path d="M4 2.5v11l9-5.5z" />
				</svg>
			</span>
		{/if}
	</a>
	{#if ondelete}
		<button
			type="button"
			class="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full bg-white text-stone-700 shadow-sm ring-1 ring-stone-300 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed dark:bg-stone-900 dark:text-stone-200 dark:ring-stone-600 dark:hover:bg-red-950 dark:hover:text-red-400"
			aria-label="Delete {media.fileName}"
			title="Delete"
			disabled={deleting}
			onclick={remove}
		>
			<svg viewBox="0 0 16 16" class="size-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
				<path d="M4 4l8 8M12 4l-8 8" />
			</svg>
		</button>
	{/if}
</div>
