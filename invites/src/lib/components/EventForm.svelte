<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { browserOffsetFor, toLocalInput, UTC_OFFSETS } from '#lib/datetime.ts';
	import { slugify } from '#lib/slug.ts';
	import { LIMITS, type InviteEvent } from '#lib/types.ts';

	let {
		action,
		event,
		values,
		errors = {},
		message,
		submitLabel
	}: {
		action: string;
		/** The event being edited; omit to create one. */
		event?: InviteEvent;
		/** Submitted values echoed back after a failed submission without JavaScript. */
		values?: Record<string, string>;
		errors?: Record<string, string>;
		message?: string;
		submitLabel: string;
	} = $props();

	const initial = untrack(() => {
		const start = event ? toLocalInput(event.dateStart) : null;
		const end = event ? toLocalInput(event.dateEnd) : null;
		return {
			title: values?.title ?? event?.title ?? '',
			slug: values?.slug ?? event?.slug ?? '',
			dateStart: values?.dateStart ?? start?.local ?? '',
			dateEnd: values?.dateEnd ?? end?.local ?? '',
			offset: values?.offset ?? start?.offset ?? '+00:00',
			location: values?.location ?? event?.location ?? '',
			whenNotes: values?.whenNotes ?? event?.whenNotes ?? '',
			whereNotes: values?.whereNotes ?? event?.whereNotes ?? '',
			notes: values?.notes ?? event?.notes ?? '',
			playlistLink: values?.playlistLink ?? event?.playlistLink ?? '',
			spotifyEmbedCode: values?.spotifyEmbedCode ?? event?.spotifyEmbedCode ?? '',
			backgroundLink: values?.backgroundLink ?? event?.backgroundLink ?? '',
			previewImageLink: values?.previewImageLink ?? event?.previewImageLink ?? '',
			creating: !event,
			offsetGiven: values?.offset !== undefined
		};
	});

	let title = $state(initial.title);
	let slug = $state(initial.slug);
	let dateStart = $state(initial.dateStart);
	let dateEnd = $state(initial.dateEnd);
	let offset = $state(initial.offset);

	// When creating, follow the title and the browser's time zone until the admin edits them.
	let slugTouched = $state(!initial.creating || initial.slug !== '');
	let offsetTouched = $state(!initial.creating || initial.offsetGiven);
	let mounted = $state(false);
	onMount(() => (mounted = true));

	$effect(() => {
		if (!slugTouched) slug = slugify(title);
	});
	$effect(() => {
		if (mounted && !offsetTouched) offset = browserOffsetFor(dateStart);
	});

	const offsets = $derived(UTC_OFFSETS.includes(offset) ? UTC_OFFSETS : [...UTC_OFFSETS, offset]);
	const id = $props.id();
	let submitting = $state(false);
</script>

<form
	method="POST"
	{action}
	class="grid gap-5"
	use:enhance={() => {
		submitting = true;
		return async ({ update }) => {
			await update({ reset: false });
			submitting = false;
		};
	}}
>
	<div>
		<label class="label" for="{id}-title">Title</label>
		<input
			id="{id}-title"
			name="title"
			class="input"
			required
			maxlength={LIMITS.title}
			bind:value={title}
			aria-invalid={errors.title ? 'true' : undefined}
		/>
		{#if errors.title}<p class="field-error">{errors.title}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-slug">Slug</label>
		<input
			id="{id}-slug"
			name="slug"
			class="input font-mono text-sm"
			required
			pattern="[a-z0-9]+(-[a-z0-9]+)*"
			maxlength={LIMITS.slug}
			bind:value={slug}
			oninput={() => (slugTouched = true)}
			aria-invalid={errors.slug ? 'true' : undefined}
		/>
		<p class="hint">Used in API URLs. Lowercase letters, digits, and hyphens.</p>
		{#if errors.slug}<p class="field-error">{errors.slug}</p>{/if}
	</div>

	<div class="grid gap-5 sm:grid-cols-[1fr_1fr_auto]">
		<div>
			<label class="label" for="{id}-start">Starts</label>
			<input
				id="{id}-start"
				name="dateStart"
				type="datetime-local"
				class="input"
				required
				bind:value={dateStart}
				aria-invalid={errors.dateStart ? 'true' : undefined}
			/>
			{#if errors.dateStart}<p class="field-error">{errors.dateStart}</p>{/if}
		</div>
		<div>
			<label class="label" for="{id}-end">Ends</label>
			<input
				id="{id}-end"
				name="dateEnd"
				type="datetime-local"
				class="input"
				required
				min={dateStart || undefined}
				bind:value={dateEnd}
				aria-invalid={errors.dateEnd ? 'true' : undefined}
			/>
			{#if errors.dateEnd}<p class="field-error">{errors.dateEnd}</p>{/if}
		</div>
		<div>
			<label class="label" for="{id}-offset">UTC offset</label>
			<select
				id="{id}-offset"
				name="offset"
				class="input"
				bind:value={offset}
				onchange={() => (offsetTouched = true)}
			>
				{#each offsets as option (option)}
					<option value={option}>UTC{option}</option>
				{/each}
			</select>
		</div>
	</div>

	<div>
		<label class="label" for="{id}-when-notes">
			When notes <span class="font-normal text-stone-500">(optional)</span>
		</label>
		<textarea
			id="{id}-when-notes"
			name="whenNotes"
			class="input"
			rows="2"
			maxlength={LIMITS.whenNotes}
			value={initial.whenNotes}
			aria-invalid={errors.whenNotes ? 'true' : undefined}
		></textarea>
		<p class="hint">Shown under the date and time, like “Dinner is served at 7.”</p>
		{#if errors.whenNotes}<p class="field-error">{errors.whenNotes}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-location">Location</label>
		<textarea
			id="{id}-location"
			name="location"
			class="input"
			rows="2"
			maxlength={LIMITS.location}
			value={initial.location}
		></textarea>
		{#if errors.location}<p class="field-error">{errors.location}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-where-notes">
			Where notes <span class="font-normal text-stone-500">(optional)</span>
		</label>
		<textarea
			id="{id}-where-notes"
			name="whereNotes"
			class="input"
			rows="2"
			maxlength={LIMITS.whereNotes}
			value={initial.whereNotes}
			aria-invalid={errors.whereNotes ? 'true' : undefined}
		></textarea>
		<p class="hint">Shown under the location, like “Ring the bell for apartment 3.”</p>
		{#if errors.whereNotes}<p class="field-error">{errors.whereNotes}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-notes">Notes</label>
		<textarea
			id="{id}-notes"
			name="notes"
			class="input"
			rows="4"
			maxlength={LIMITS.notes}
			value={initial.notes}
		></textarea>
		{#if errors.notes}<p class="field-error">{errors.notes}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-playlist">Playlist link</label>
		<input
			id="{id}-playlist"
			name="playlistLink"
			type="url"
			class="input"
			placeholder="https://"
			maxlength={LIMITS.playlistLink}
			value={initial.playlistLink}
			aria-invalid={errors.playlistLink ? 'true' : undefined}
		/>
		<p class="hint">Shown as “Add songs to our dinner playlist” below the player.</p>
		{#if errors.playlistLink}<p class="field-error">{errors.playlistLink}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-spotify">
			Spotify embed code <span class="font-normal text-stone-500">(optional)</span>
		</label>
		<textarea
			id="{id}-spotify"
			name="spotifyEmbedCode"
			class="input font-mono text-xs"
			rows="3"
			maxlength={LIMITS.spotifyEmbedCode}
			placeholder={'<iframe src="https://open.spotify.com/embed/playlist/…"></iframe>'}
			value={initial.spotifyEmbedCode}
			aria-invalid={errors.spotifyEmbedCode ? 'true' : undefined}
		></textarea>
		<p class="hint">In Spotify, open the playlist, then Share → Embed playlist → Copy.</p>
		{#if errors.spotifyEmbedCode}<p class="field-error">{errors.spotifyEmbedCode}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-background">Background image link</label>
		<input
			id="{id}-background"
			name="backgroundLink"
			type="url"
			class="input"
			placeholder="https://"
			maxlength={LIMITS.backgroundLink}
			value={initial.backgroundLink}
			aria-invalid={errors.backgroundLink ? 'true' : undefined}
		/>
		<p class="hint">Shown behind the guest response page, centered and scaled to cover.</p>
		{#if errors.backgroundLink}<p class="field-error">{errors.backgroundLink}</p>{/if}
	</div>

	<div>
		<label class="label" for="{id}-preview">Preview image link</label>
		<input
			id="{id}-preview"
			name="previewImageLink"
			type="url"
			class="input"
			placeholder="https://"
			maxlength={LIMITS.previewImageLink}
			value={initial.previewImageLink}
			aria-invalid={errors.previewImageLink ? 'true' : undefined}
		/>
		<p class="hint">
			Shown when an invitation link is shared in chat apps and social media. 1200×630 works best.
		</p>
		{#if errors.previewImageLink}<p class="field-error">{errors.previewImageLink}</p>{/if}
	</div>

	{#if message && Object.keys(errors).length === 0}
		<p class="field-error" role="alert">{message}</p>
	{/if}

	<div>
		<button type="submit" class="btn-primary" disabled={submitting}>
			{submitting ? 'Saving…' : submitLabel}
		</button>
	</div>
</form>
