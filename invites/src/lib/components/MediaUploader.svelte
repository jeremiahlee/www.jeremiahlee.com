<script lang="ts">
	import { onDestroy } from 'svelte';
	import MediaTile from './MediaTile.svelte';
	import { ApiRequestError } from '#lib/jsonapi-client.ts';
	import { activeUploads } from '#lib/uploads.svelte.ts';
	import { deleteUpload, uploadMedia } from '#lib/upload.ts';
	import type { Media } from '#lib/types.ts';

	/**
	 * One guest's uploads in one gallery: thumbnails, then (when `editable`) a
	 * dashed + tile to add photos and videos. Files upload as soon as they are
	 * chosen, one after another.
	 */
	let {
		invitationId,
		galleryId,
		guestId,
		label,
		media,
		editable,
		onadd,
		ondelete
	}: {
		invitationId: string;
		galleryId: string;
		guestId: string;
		/** Accessible name of the + tile, e.g. "Add photos for Sam". */
		label: string;
		/** This guest's uploads in this gallery. */
		media: Media[];
		editable: boolean;
		onadd?: (media: Media) => void;
		ondelete?: (media: Media) => void;
	} = $props();

	interface Pending {
		key: number;
		file: File;
		progress: number;
		preview: string | null;
	}

	let input = $state<HTMLInputElement>();
	let pending = $state<Pending[]>([]);
	let errors = $state<string[]>([]);
	let nextKey = 0;
	let queue = Promise.resolve();

	function choose() {
		errors = [];
		input?.click();
	}

	function onchange() {
		const files = Array.from(input?.files ?? []);
		if (input) input.value = '';
		for (const file of files) {
			const item: Pending = { key: nextKey++, file, progress: 0, preview: null };
			pending.push(item);
			activeUploads.count++;
			queue = queue.then(() => upload(item));
		}
	}

	async function upload(item: Pending) {
		const find = () => pending.find((entry) => entry.key === item.key);
		try {
			const added = await uploadMedia({
				invitationId,
				galleryId,
				guestId,
				file: item.file,
				onProgress: (fraction) => {
					const entry = find();
					if (entry) entry.progress = fraction;
				},
				onThumbnail: (blob) => {
					const entry = find();
					if (entry) entry.preview = URL.createObjectURL(blob);
				}
			});
			onadd?.(added);
		} catch (err) {
			const reason =
				err instanceof ApiRequestError ? err.message : 'Check your connection and try again.';
			errors.push(`${item.file.name} could not be uploaded. ${reason}`);
		} finally {
			const entry = find();
			if (entry?.preview) URL.revokeObjectURL(entry.preview);
			pending = pending.filter((other) => other.key !== item.key);
			activeUploads.count--;
		}
	}

	async function remove(item: Media) {
		try {
			await deleteUpload(invitationId, item.id);
			ondelete?.(item);
		} catch (err) {
			errors = [
				`${item.fileName} could not be deleted. ${err instanceof ApiRequestError ? err.message : 'Check your connection and try again.'}`
			];
		}
	}

	onDestroy(() => {
		for (const item of pending) if (item.preview) URL.revokeObjectURL(item.preview);
	});
</script>

<div>
	<ul class="flex flex-wrap gap-3 pt-2 pr-2">
		{#each media as item (item.id)}
			<li>
				<MediaTile media={item} ondelete={editable ? () => remove(item) : undefined} />
			</li>
		{/each}
		{#each pending as item (item.key)}
			<li
				class="relative size-24 shrink-0 overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200 sm:size-28 dark:bg-stone-800 dark:ring-stone-700"
				aria-label="Uploading {item.file.name}"
			>
				{#if item.preview}
					<img src={item.preview} alt="" class="size-full object-cover opacity-60" />
				{:else}
					<span class="flex size-full items-center justify-center p-2 text-center text-xs break-all text-stone-500">
						{item.file.name}
					</span>
				{/if}
				<progress
					class="absolute inset-x-2 bottom-2 h-1.5 w-[calc(100%-1rem)] overflow-hidden rounded-full accent-violet-600"
					max="1"
					value={item.progress}
				>
					{Math.round(item.progress * 100)}%
				</progress>
			</li>
		{/each}
		{#if editable}
			<li>
				<button
					type="button"
					class="flex size-24 items-center justify-center rounded-xl border-2 border-dashed border-stone-300 text-stone-400 transition-colors hover:border-violet-500 hover:text-violet-600 sm:size-28 dark:border-stone-600 dark:text-stone-500 dark:hover:border-violet-400 dark:hover:text-violet-300"
					aria-label={label}
					title={label}
					onclick={choose}
				>
					<svg viewBox="0 0 24 24" class="size-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
						<path d="M12 5v14M5 12h14" />
					</svg>
				</button>
				<!--
					`accept` must keep `image/*`. Android opens its photo picker only when every type is an
					image or video type. iOS Safari keeps originals (HEIC) only when `accept` is empty or has
					`image/*`; without it, iOS may convert photos to JPEG.
				-->
				<input
					bind:this={input}
					type="file"
					accept="image/*,video/*"
					multiple
					class="hidden"
					tabindex="-1"
					{onchange}
				/>
			</li>
		{/if}
	</ul>
	{#each errors as message, i (i)}
		<p class="field-error" role="alert">{message}</p>
	{/each}
</div>
