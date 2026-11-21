<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { slugify } from '#lib/slug.ts';
	import { DEFAULT_PHOTO_SECONDS, LIMITS, type Gallery } from '#lib/types.ts';

	/** The admin's form to create or edit a gallery. */
	let {
		action,
		idPrefix,
		gallery,
		submitLabel,
		values,
		errors = {},
		message
	}: {
		action: string;
		idPrefix: string;
		gallery?: Gallery;
		submitLabel: string;
		/** Submitted values, to refill the form after a failed submission. */
		values?: Record<string, string>;
		errors?: Record<string, string>;
		message?: string;
	} = $props();

	let saving = $state(false);
	const value = (key: 'description' | 'visibility') =>
		values?.[key] ?? gallery?.[key] ?? (key === 'visibility' ? 'invitation' : '');

	let name = $state(untrack(() => values?.name ?? gallery?.name ?? ''));
	let slug = $state(untrack(() => values?.slug ?? gallery?.slug ?? ''));
	// When creating, the slug follows the name until the admin edits it.
	let slugTouched = $state(untrack(() => !!gallery || slug !== ''));
	$effect(() => {
		if (!slugTouched) slug = slugify(name);
	});

	const photoSeconds = $derived(
		values?.photoSeconds ?? String(gallery?.photoSeconds ?? DEFAULT_PHOTO_SECONDS)
	);
	// A failed submission without the checkbox means it was unchecked.
	const slideshowPublic = $derived(
		values ? values.slideshowPublic === 'on' : (gallery?.slideshowPublic ?? false)
	);
</script>

<form
	method="POST"
	{action}
	class="grid gap-4"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			await update({ reset: !gallery });
			if (!gallery && result.type === 'success') {
				name = '';
				slug = '';
				slugTouched = false;
			}
			saving = false;
		};
	}}
>
	{#if gallery}<input type="hidden" name="id" value={gallery.id} />{/if}
	<div>
		<label class="label" for="{idPrefix}-name">Name</label>
		<input
			id="{idPrefix}-name"
			name="name"
			class="input"
			required
			maxlength={LIMITS.galleryName}
			bind:value={name}
			placeholder="Photos from the night"
			aria-invalid={errors.name ? 'true' : undefined}
		/>
		{#if errors.name}<p class="field-error">{errors.name}</p>{/if}
	</div>
	<div>
		<label class="label" for="{idPrefix}-description">
			Description <span class="font-normal text-stone-500">(optional)</span>
		</label>
		<textarea
			id="{idPrefix}-description"
			name="description"
			class="input"
			rows="2"
			maxlength={LIMITS.galleryDescription}
			aria-invalid={errors.description ? 'true' : undefined}>{value('description')}</textarea
		>
		{#if errors.description}<p class="field-error">{errors.description}</p>{/if}
	</div>
	<div>
		<label class="label" for="{idPrefix}-slug">Slug</label>
		<input
			id="{idPrefix}-slug"
			name="slug"
			class="input font-mono text-sm"
			required
			pattern="[a-z0-9]+(-[a-z0-9]+)*"
			maxlength={LIMITS.slug}
			bind:value={slug}
			oninput={() => (slugTouched = true)}
			aria-invalid={errors.slug ? 'true' : undefined}
		/>
		<p class="hint">
			Used in the slide show URL; changing it breaks links already shared. Lowercase letters,
			digits, and hyphens.
		</p>
		{#if errors.slug}<p class="field-error">{errors.slug}</p>{/if}
	</div>
	<fieldset>
		<legend class="label">Guests can see</legend>
		<div class="mt-2 grid gap-2">
			<label class="flex items-start gap-2">
				<input
					type="radio"
					name="visibility"
					value="invitation"
					class="mt-1 text-violet-700"
					checked={value('visibility') === 'invitation'}
				/>
				<span>
					Only their invitation’s uploads
					<span class="hint block">Each guest uploads in their response form.</span>
				</span>
			</label>
			<label class="flex items-start gap-2">
				<input
					type="radio"
					name="visibility"
					value="event"
					class="mt-1 text-violet-700"
					checked={value('visibility') === 'event'}
				/>
				<span>
					Everyone’s uploads
					<span class="hint block">Shown with the event details and in its own section.</span>
				</span>
			</label>
		</div>
		{#if errors.visibility}<p class="field-error">{errors.visibility}</p>{/if}
	</fieldset>
	<fieldset class="grid gap-3">
		<legend class="label">Slide show</legend>
		<label class="flex items-start gap-2">
			<input
				type="checkbox"
				name="slideshowPublic"
				class="mt-1 rounded text-violet-700"
				checked={slideshowPublic}
			/>
			<span>
				Public slide show
				<span class="hint block">
					Anyone with the link can watch every upload in this gallery, with the uploader’s name.
				</span>
			</span>
		</label>
		{#if errors.slideshowPublic}<p class="field-error">{errors.slideshowPublic}</p>{/if}
		<div>
			<label class="label" for="{idPrefix}-photo-seconds">Seconds per photo</label>
			<input
				id="{idPrefix}-photo-seconds"
				name="photoSeconds"
				type="number"
				class="input w-24"
				required
				min={LIMITS.photoSecondsMin}
				max={LIMITS.photoSecondsMax}
				value={photoSeconds}
				aria-invalid={errors.photoSeconds ? 'true' : undefined}
			/>
			<p class="hint">Each photo slowly zooms for this long, then dissolves. Videos play to the end.</p>
			{#if errors.photoSeconds}<p class="field-error">{errors.photoSeconds}</p>{/if}
		</div>
	</fieldset>
	<div class="flex flex-wrap items-center gap-3">
		<button type="submit" class={gallery ? 'btn-secondary' : 'btn-primary'} disabled={saving}>
			{saving ? 'Saving…' : submitLabel}
		</button>
		{#if message && Object.keys(errors).length === 0}
			<p class="field-error mt-0" role="alert">{message}</p>
		{/if}
	</div>
</form>
