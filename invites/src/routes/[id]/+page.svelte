<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import AttendingToggle from '#lib/components/AttendingToggle.svelte';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import MediaUploader from '#lib/components/MediaUploader.svelte';
	import { formatEventDate, formatEventRange, formatEventTime } from '#lib/datetime.ts';
	import { parseSpotifyEmbed } from '#lib/spotify.ts';
	import { api, ApiRequestError, one, toInvitation } from '#lib/jsonapi-client.ts';
	import { LIMITS, type Guest, type Invitation, type Media } from '#lib/types.ts';
	import { activeUploads } from '#lib/uploads.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const DIETARY_OPTIONS = ['none', 'gluten allergy', 'milk allergy', 'nut allergy', 'plant-based'];

	const event = $derived(data.event);

	// Seed the form once from the loaded invitation.
	const initial = untrack(() => structuredClone(data.invitation));

	// The last version the server confirmed.
	let saved: Invitation = $state(initial);

	// Form state. Rows are the invitation's guests plus any the invitee adds.
	let guests = $state<Guest[]>(rowsFrom(initial));
	let comment = $state(initial.comment ?? '');

	let saving = $state(false);
	let message = $state('');
	let fieldErrors = $state<Record<string, string>>({});

	// Galleries. Uploads save on their own, separately from the response form.
	const invitationGalleries = $derived(data.galleries.filter((g) => g.visibility === 'invitation'));
	const eventGalleries = $derived(data.galleries.filter((g) => g.visibility === 'event'));
	let media = $state<Media[]>(untrack(() => data.media));

	/** One of this invitation's guests' uploads to a gallery. */
	const mediaOf = (galleryId: string, guestId: string) =>
		media.filter((m) => m.galleryId === galleryId && m.guestId === guestId && m.invitationId === saved.id);

	/** Guests on other invitations who uploaded to a gallery, in order of their first upload. */
	function otherUploaders(galleryId: string) {
		const byGuest = new Map<string, { guestId: string; name: string; media: Media[] }>();
		for (const m of media) {
			if (m.galleryId !== galleryId || m.invitationId === saved.id) continue;
			const uploader = byGuest.get(m.guestId) ?? { guestId: m.guestId, name: m.guestName, media: [] };
			uploader.media.push(m);
			byGuest.set(m.guestId, uploader);
		}
		return [...byGuest.values()];
	}

	const addMedia = (added: Media) => media.push(added);
	const removeMedia = (removed: Media) => (media = media.filter((m) => m.id !== removed.id));

	function rowsFrom(invitation: Invitation): Guest[] {
		return invitation.guests.map((guest) => ({ ...guest }));
	}

	function clean(value: string | null | undefined): string | null {
		const trimmed = (value ?? '').trim();
		return trimmed === '' ? null : trimmed;
	}

	/**
	 * A row the invitee added with no name and no email is removed on save.
	 * Guests the host invited are always sent; only the host can remove them.
	 */
	const isBlank = (guest: Guest) =>
		!guest.invitedByHost && !guest.name.trim() && !clean(guest.email);

	/**
	 * The attributes to send, normalized the way the server stores them, and the
	 * form row each sent guest came from (to place error messages).
	 */
	function attributesFrom(state: { guests: Guest[]; comment: string | null }) {
		const kept = state.guests
			.map((guest, row) => ({ guest, row }))
			.filter(({ guest }) => !isBlank(guest));
		return {
			rows: kept.map(({ row }) => row),
			attributes: {
				comment: clean(state.comment),
				guests: kept.map(({ guest }) => ({
					...(guest.id ? { id: guest.id } : {}),
					name: guest.name.trim(),
					email: clean(guest.email),
					dietaryRestrictions: clean(guest.dietaryRestrictions),
					attending: guest.attending,
					invitedByHost: guest.invitedByHost
				}))
			}
		};
	}

	const current = $derived(attributesFrom({ guests, comment }));
	const savedAttributes = $derived(attributesFrom(saved).attributes);
	const dirty = $derived(JSON.stringify(current.attributes) !== JSON.stringify(savedAttributes));
	const canAddGuest = $derived(guests.length < saved.maxGuests);

	async function addGuest() {
		// Someone the invitee adds is presumably coming.
		guests.push({
			id: '',
			name: '',
			email: null,
			dietaryRestrictions: null,
			attending: true,
			invitedByHost: false
		});
		await tick();
		document.getElementById(`guest-${guests.length - 1}-name`)?.focus();
	}

	/** Moves `guests.N.field` errors from the sent guest's index to its form row. */
	function toRowErrors(errors: Record<string, string>, rows: number[]) {
		const mapped: Record<string, string> = {};
		for (const [key, value] of Object.entries(errors)) {
			const match = key.match(/^guests\.(\d+)\.(.+)$/);
			mapped[match ? `guests.${rows[Number(match[1])]}.${match[2]}` : key] = value;
		}
		return mapped;
	}

	async function save(submitEvent: SubmitEvent) {
		submitEvent.preventDefault();
		const { rows, attributes } = current;

		// Removing a guest deletes their uploads.
		const keptIds = new Set(attributes.guests.map((guest) => guest.id));
		const removed = saved.guests.filter((guest) => !keptIds.has(guest.id));
		const lost = media.filter(
			(m) => m.invitationId === saved.id && removed.some((guest) => guest.id === m.guestId)
		);
		if (lost.length > 0) {
			const names = removed.map((guest) => guest.name).join(' and ');
			const files = lost.length === 1 ? '1 photo or video' : `${lost.length} photos and videos`;
			if (!confirm(`Removing ${names} also deletes the ${files} they uploaded. Continue?`)) return;
		}

		saving = true;
		message = '';
		fieldErrors = {};
		try {
			const doc = await api(fetch, `/invitations/${saved.id}`, {
				method: 'PATCH',
				body: { data: { type: 'invitations', id: saved.id, attributes } }
			});
			saved = toInvitation(one(doc));
			// Show what was stored, without the rows that were removed.
			guests = rowsFrom(saved);
			const savedIds = new Set(saved.guests.map((guest) => guest.id));
			media = media.filter((m) => m.invitationId !== saved.id || savedIds.has(m.guestId));
		} catch (err) {
			if (err instanceof ApiRequestError) {
				fieldErrors = toRowErrors(err.fieldErrors(), rows);
				message = err.message;
			} else {
				message = 'Your response could not be saved. Check your connection and try again.';
			}
		} finally {
			saving = false;
		}
	}

	// Warn before leaving with unsaved changes or unfinished uploads.
	onMount(() => {
		const warn = (e: BeforeUnloadEvent) => {
			if (dirty || activeUploads.count > 0) e.preventDefault();
		};
		window.addEventListener('beforeunload', warn);
		return () => window.removeEventListener('beforeunload', warn);
	});
	beforeNavigate((navigation) => {
		if (navigation.type === 'leave') return;
		const question = dirty
			? 'Leave without saving your response?'
			: activeUploads.count > 0
				? 'Leave before your uploads finish? They will be cancelled.'
				: null;
		if (question && !confirm(question)) navigation.cancel();
	});

	const spotify = $derived(parseSpotifyEmbed(event.spotifyEmbedCode));

	const mapsUrl = $derived(
		event.location
			? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`
			: null
	);
</script>

<svelte:head>
	<title>{event.title} · Invites</title>
	<meta property="og:title" content={event.title} />
	{#if event.previewImageLink}
		<meta property="og:image" content={event.previewImageLink} />
		<meta name="twitter:card" content="summary_large_image" />
	{/if}
</svelte:head>

{#if event.backgroundLink}
	<!-- An <img> rather than a CSS background: the CSP blocks inline style attributes. -->
	<img
		src={event.backgroundLink}
		alt=""
		aria-hidden="true"
		class="fixed inset-0 -z-10 h-full w-full object-cover object-center"
	/>
{/if}

<main class="mx-auto max-w-2xl px-4 py-10 sm:py-16">
	<header
		class="text-center {event.backgroundLink
			? 'rounded-2xl bg-white/85 px-6 py-6 shadow-sm backdrop-blur-sm dark:bg-stone-900/85'
			: ''}"
	>
		<p class="text-sm font-semibold tracking-widest text-violet-700 uppercase dark:text-violet-300">
			You’re invited
		</p>
		<h1 class="mt-3 font-display text-4xl font-semibold text-balance sm:text-5xl">{event.title}</h1>
	</header>

	<section class="card mt-8 p-6 sm:p-8" aria-label="Event details">
		{#if data.notesHtml.notes}
			<div class="markdown mb-6 border-b border-stone-200 pb-6 text-xl text-pretty dark:border-stone-800">
				<!-- Rendered on the server from the admin's Markdown, with raw HTML escaped. -->
				{@html data.notesHtml.notes}
			</div>
		{/if}
		<dl class="grid gap-5">
			<div>
				<dt class="label">When</dt>
				{#if formatEventDate(event.dateStart) === formatEventDate(event.dateEnd)}
					<dd class="mt-1 text-lg">{formatEventDate(event.dateStart)}</dd>
					<dd class="text-lg">{formatEventTime(event.dateStart)} – {formatEventTime(event.dateEnd)}</dd>
				{:else}
					<dd class="mt-1 text-lg">{formatEventRange(event.dateStart, event.dateEnd)}</dd>
				{/if}
				{#if data.notesHtml.whenNotes}
					<dd class="markdown mt-2 text-stone-600 dark:text-stone-400">{@html data.notesHtml.whenNotes}</dd>
				{/if}
			</div>
			{#if event.location || event.whereNotes}
				<div>
					<dt class="label">Where</dt>
					{#if event.location}
						<dd class="mt-1 text-lg whitespace-pre-line">{event.location}</dd>
					{/if}
					{#if data.notesHtml.whereNotes}
						<dd class="markdown mt-2 text-stone-600 dark:text-stone-400">{@html data.notesHtml.whereNotes}</dd>
					{/if}
					{#if mapsUrl}
						<dd class="mt-1">
							<a class="link text-sm" href={mapsUrl} target="_blank" rel="noopener noreferrer">
								Open in maps
							</a>
						</dd>
					{/if}
				</div>
			{/if}
		</dl>
	</section>

	<form class="card mt-6 p-6 sm:p-8" onsubmit={save}>
		<h2 class="font-display text-2xl font-semibold">Will you be able to attend?</h2>


		<div class="mt-4 grid gap-4">
			{#each guests as guest, i (i)}
				<fieldset class="rounded-xl border border-stone-200 p-4 dark:border-stone-700">
					<legend class="px-1 font-semibold">Guest {i + 1}</legend>
					<div class="grid gap-4 sm:grid-cols-2">
						<div>
							<label class="label" for="guest-{i}-name">Name</label>
							<input
								id="guest-{i}-name"
								class="input"
								autocomplete={i === 0 ? 'name' : 'off'}
								maxlength={LIMITS.guestName}
								required={guest.invitedByHost || !!clean(guest.email)}
								bind:value={guest.name}
								aria-invalid={fieldErrors[`guests.${i}.name`] ? 'true' : undefined}
							/>
							{#if fieldErrors[`guests.${i}.name`]}
								<p class="field-error">{fieldErrors[`guests.${i}.name`]}</p>
							{/if}
						</div>
						<div>
							<label class="label" for="guest-{i}-email">
								Email address <span class="font-normal text-stone-500">(optional)</span>
							</label>
							<input
								id="guest-{i}-email"
								class="input"
								type="email"
								autocomplete={i === 0 ? 'email' : 'off'}
								maxlength={LIMITS.email}
								bind:value={guest.email}
								aria-invalid={fieldErrors[`guests.${i}.email`] ? 'true' : undefined}
							/>
							{#if fieldErrors[`guests.${i}.email`]}
								<p class="field-error">{fieldErrors[`guests.${i}.email`]}</p>
							{/if}
						</div>
					</div>
					<div class="mt-4">
						<AttendingToggle id="guest-{i}-attending" bind:value={guest.attending} />
					</div>
					{#if guest.attending === true}
						<div class="mt-4">
							<label class="label" for="guest-{i}-diet">Dietary restrictions</label>
							<input
								id="guest-{i}-diet"
								class="input"
								maxlength={LIMITS.dietaryRestrictions}
								list="dietary-options"
								placeholder="None"
								bind:value={guest.dietaryRestrictions}
							/>
						</div>
					{/if}
					<!-- Shown like Dietary restrictions (to guests who said yes), and always once they have uploaded. -->
					{#each invitationGalleries as gallery (gallery.id)}
						{#if guest.attending === true || (guest.id && mediaOf(gallery.id, guest.id).length > 0)}
							<div class="mt-4">
								<p class="label">{gallery.name}</p>
								{#if gallery.description}
									<p class="hint whitespace-pre-line">{gallery.description}</p>
								{/if}
								{#if guest.id}
									{#key guest.id}
										<MediaUploader
											invitationId={saved.id}
											galleryId={gallery.id}
											guestId={guest.id}
											label="Add photos or videos for {guest.name || `Guest ${i + 1}`} to {gallery.name}"
											media={mediaOf(gallery.id, guest.id)}
											editable
											onadd={addMedia}
											ondelete={removeMedia}
										/>
									{/key}
								{:else}
									<p class="hint">Send your response, then add photos and videos for this guest.</p>
								{/if}
							</div>
						{/if}
					{/each}
				</fieldset>
			{/each}
		</div>

		<div class="mt-4 flex flex-wrap items-center gap-3">
			{#if canAddGuest}
				<button type="button" class="btn-secondary" onclick={addGuest}>Add guest</button>
			{/if}
			<p class="text-sm text-stone-500 dark:text-stone-400">
				This invitation is for up to {saved.maxGuests}
				{saved.maxGuests === 1 ? 'person' : 'people'}.
			</p>
		</div>
		{#if fieldErrors.guests}<p class="field-error">{fieldErrors.guests}</p>{/if}

		<div class="mt-6">
			<label class="label" for="comment">Comment <span class="font-normal text-stone-500">(optional)</span></label>
			<textarea
				id="comment"
				class="input"
				rows="3"
				maxlength={LIMITS.comment}
				bind:value={comment}
				aria-invalid={fieldErrors.comment ? 'true' : undefined}
			></textarea>
			{#if fieldErrors.comment}<p class="field-error">{fieldErrors.comment}</p>{/if}
		</div>

		<div class="mt-6 flex min-h-10 flex-wrap items-center justify-end gap-4" aria-live="polite">
			{#if dirty}
				<button type="submit" class="btn-primary px-6 py-2.5 text-base" disabled={saving}>
					{saving ? 'Sending…' : 'Send'}
				</button>
			{:else if saved.respondedAt !== null}
				<p class="text-sm text-stone-600 dark:text-stone-400">
					<span class="font-semibold text-lime-700 dark:text-lime-500">✓ Response sent</span>
					<LocalTime iso={saved.updatedAt} prefix="at " />
				</p>
			{/if}
			{#if message}
				<p class="field-error mt-0 w-full" role="alert">{message}</p>
			{/if}
		</div>
		<datalist id="dietary-options">
			{#each DIETARY_OPTIONS as option (option)}
				<option value={option}></option>
			{/each}
		</datalist>
	</form>

	{#if spotify || event.playlistLink}
		<section class="card mt-6 p-6 sm:p-8" aria-labelledby="playlist">
			<h2 id="playlist" class="font-display text-2xl font-semibold">Playlist</h2>
			{#if spotify}
				<iframe
					src={spotify.src}
					height={spotify.height}
					title="Spotify playlist"
					class="mt-4 w-full rounded-xl border-0"
					allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
					loading="lazy"
				></iframe>
			{/if}
			{#if event.playlistLink}
				<p class="mt-4">
					<a class="link" href={event.playlistLink} target="_blank" rel="noopener noreferrer">
						Add songs to our dinner playlist
					</a>
				</p>
			{/if}
		</section>
	{/if}

	{#each eventGalleries as gallery (gallery.id)}
		{@const others = otherUploaders(gallery.id)}
		<section
			id="gallery-{gallery.id}"
			class="card mt-6 scroll-mt-6 p-6 sm:p-8"
			aria-labelledby="gallery-{gallery.id}-title"
		>
			<h2 id="gallery-{gallery.id}-title" class="font-display text-2xl font-semibold">{gallery.name}</h2>
			{#if gallery.description}
				<p class="mt-2 text-pretty whitespace-pre-line text-stone-700 dark:text-stone-300">
					{gallery.description}
				</p>
			{/if}
			<div class="mt-6 grid gap-6">
				{#each saved.guests as guest (guest.id)}
					<div>
						<h3 class="font-semibold">{guest.name}</h3>
						<MediaUploader
							invitationId={saved.id}
							galleryId={gallery.id}
							guestId={guest.id}
							label="Add photos or videos for {guest.name} to {gallery.name}"
							media={mediaOf(gallery.id, guest.id)}
							editable
							onadd={addMedia}
							ondelete={removeMedia}
						/>
					</div>
				{/each}
				{#if others.length > 0}
					<div class="grid gap-6 border-t border-stone-200 pt-6 dark:border-stone-800">
						{#each others as uploader (uploader.guestId)}
							<div>
								<h3 class="font-semibold">{uploader.name}</h3>
								<MediaUploader
									invitationId={saved.id}
									galleryId={gallery.id}
									guestId={uploader.guestId}
									label=""
									media={uploader.media}
									editable={false}
								/>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</section>
	{/each}
</main>
