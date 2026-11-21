<script lang="ts">
	import { deserialize, enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AdminGuestFields from '#lib/components/AdminGuestFields.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import EventForm from '#lib/components/EventForm.svelte';
	import GalleryForm from '#lib/components/GalleryForm.svelte';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import MediaTile from '#lib/components/MediaTile.svelte';
	import { formatEventRange } from '#lib/datetime.ts';
	import { maybeRange } from '#lib/maybe.ts';
	import type { Guest, Invitation, Media } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const event = $derived(data.event);
	const invitations = $derived(data.invitations);
	const galleries = $derived(data.galleries);
	const media = $derived(data.media);
	const log = $derived(data.log);

	// Guest counts, from the counts stored on each invitation.
	const stats = $derived({
		attending: invitations.reduce((sum, i) => sum + i.attendingCount, 0),
		no: invitations.reduce((sum, i) => sum + i.notAttendingCount, 0),
		maybe: maybeRange(invitations)
	});


	const names = (invitation: Invitation) => invitation.guests.map((guest) => guest.name).join(', ');

	/** "none" (offered in the guest form's suggestions) is not a restriction. */
	const hasRestriction = (guest: Guest) =>
		!!guest.dietaryRestrictions && guest.dietaryRestrictions.trim().toLowerCase() !== 'none';

	const dietary = $derived(
		invitations
			.flatMap((i) => i.guests)
			.filter((guest) => guest.attending === true && hasRestriction(guest))
	);

	/** Guests who said yes, split by whether they gave an email address. */
	const attendingGuests = $derived(invitations.flatMap((i) => i.guests).filter((guest) => guest.attending === true));
	const attendingEmails = $derived([
		...new Map(
			attendingGuests
				.map((guest) => guest.email?.trim())
				.filter((email): email is string => !!email)
				.map((email) => [email.toLowerCase(), email])
		).values()
	]);
	const attendingWithoutEmail = $derived(attendingGuests.filter((guest) => !guest.email?.trim()));

	/** Addresses go in Bcc so guests do not see each other's email addresses. */
	const emailAttendingHref = $derived(
		`mailto:?bcc=${attendingEmails.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent(event.title)}`
	);

	const created = $derived(form?.form === 'createInvitation' && 'created' in form ? form.created : null);
	const failure = (name: string) =>
		form && form.form === name && 'message' in form
			? {
					errors: ('errors' in form ? form.errors : undefined) ?? {},
					message: form.message,
					values: ('values' in form ? form.values : undefined) ?? {},
					rows: 'rows' in form ? form.rows : undefined
				}
			: null;
	const deleteFailure = $derived(failure('deleteInvitation') ?? failure('deleteEvent'));
	const createFailure = $derived(failure('createInvitation'));
	let creating = $state(false);

	function confirmSubmit(message: string) {
		return (e: SubmitEvent) => {
			if (!confirm(message)) e.preventDefault();
		};
	}

	/** For forms with `use:enhance`, which ignores preventDefault(): cancels unless confirmed. */
	function confirmEnhanced(message: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(message)) cancel();
		};
	}

	const logOf = (invitation: Invitation) => log.filter((entry) => entry.invitationId === invitation.id);

	/** True once a guest has been sent the calendar file successfully. */
	const wasEmailed = (invitation: Invitation, guest: Guest) =>
		log.some(
			(entry) =>
				entry.invitationId === invitation.id &&
				entry.guestId === guest.id &&
				entry.kind === 'calendarEmailSent'
		);

	/** The result of the last calendar email sent from an invitation's card. */
	const sendResult = (invitation: Invitation) =>
		form && form.form === `sendCalendar:${invitation.id}` && 'message' in form
			? { ok: 'success' in form && form.success === true, message: form.message }
			: null;

	/** `${invitationId}/${guestId}` of the guest being emailed, if any. */
	let sending = $state<string | null>(null);

	/** Confirms, then emails a guest the calendar file. Reloads the log either way. */
	function sendCalendar(invitation: Invitation, guest: Guest): SubmitFunction {
		return ({ cancel }) => {
			if (!confirm(`Email the calendar file for “${event.title}” to ${guest.name} <${guest.email}>?`)) {
				cancel();
				return;
			}
			sending = `${invitation.id}/${guest.id}`;
			return async ({ result, update }) => {
				await update({ reset: false });
				// A failed send is logged too; failures do not reload the page data on their own.
				if (result.type === 'failure') await invalidateAll();
				sending = null;
			};
		};
	}

	const uploadsOf = (invitation: Invitation) => media.filter((m) => m.invitationId === invitation.id);

	/** Asks before saving an invitation edit that removes guests who uploaded files. */
	function confirmGuestRemoval(invitation: Invitation, form: FormData): boolean {
		const names = form.getAll('guestName').map(String);
		const emails = form.getAll('guestEmail').map(String);
		const kept = new Set(
			form
				.getAll('guestIndex')
				.map(String)
				.filter((index, row) => index !== '' && (names[row]?.trim() || emails[row]?.trim()))
		);
		const removed = invitation.guests.filter((_, g) => !kept.has(String(g)));
		const lost = uploadsOf(invitation).filter((m) => removed.some((guest) => guest.id === m.guestId));
		if (lost.length === 0) return true;
		return confirm(
			`Removing ${removed.map((guest) => guest.name).join(' and ')} also deletes ${lost.length} uploaded ${lost.length === 1 ? 'file' : 'files'}. Continue?`
		);
	}

	/** A gallery's uploads in a row per guest, in invitation order. */
	function uploadRows(galleryId: string) {
		return invitations.flatMap((invitation) =>
			invitation.guests
				.map((guest) => ({
					key: `${invitation.id}/${guest.id}`,
					guest: guest.name,
					invitation: invitation.guests.length > 1 ? names(invitation) : null,
					media: media.filter(
						(m) => m.galleryId === galleryId && m.invitationId === invitation.id && m.guestId === guest.id
					)
				}))
				.filter((row) => row.media.length > 0)
		);
	}

	const bytes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
	function formatSize(size: number): string {
		if (size >= 1e9) return `${bytes.format(size / 1e9)} GB`;
		if (size >= 1e6) return `${bytes.format(size / 1e6)} MB`;
		return `${bytes.format(Math.max(size, 1) / 1e3)} KB`;
	}

	let mediaError = $state('');
	async function deleteMedia(item: Media) {
		mediaError = '';
		const body = new FormData();
		body.set('id', item.id);
		const response = await fetch('?/deleteMedia', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type === 'failure' || result.type === 'error') {
			mediaError = `${item.fileName} could not be deleted.`;
		}
		await invalidateAll();
	}
</script>

<svelte:head>
	<title>{event.title} · Invites admin</title>
</svelte:head>

<main class="mx-auto max-w-4xl px-4 py-10">
	<a href={resolve('/admin')} class="link text-sm">← All events</a>

	<header class="mt-4">
		<h1 class="font-display text-4xl font-semibold text-balance">{event.title}</h1>
		<p class="mt-2 text-lg text-stone-700 dark:text-stone-300">
			{formatEventRange(event.dateStart, event.dateEnd)}
		</p>
		{#if event.location}
			<p class="mt-1 whitespace-pre-line text-stone-600 dark:text-stone-400">{event.location}</p>
		{/if}
	</header>

	<dl class="mt-6 grid grid-cols-3 gap-3">
		{#each [{ label: 'Attending', value: stats.attending, strong: true }, { label: 'Maybe', value: stats.maybe }, { label: 'No', value: stats.no }] as stat (stat.label)}
			<div class="card px-4 py-3">
				<dt class="text-sm text-stone-600 dark:text-stone-400">{stat.label}</dt>
				<dd
					class="mt-1 text-3xl font-semibold tabular-nums {stat.strong
						? 'text-violet-700 dark:text-violet-300'
						: ''}"
				>
					{stat.value}
				</dd>
			</div>
		{/each}
	</dl>

	{#if attendingEmails.length > 0}
		<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
			<a class="btn-secondary" href={emailAttendingHref}>
				Email {attendingEmails.length} attending {attendingEmails.length === 1 ? 'guest' : 'guests'}
			</a>
			{#if attendingWithoutEmail.length > 0}
				<span class="text-stone-500 dark:text-stone-400">
					No email address for {attendingWithoutEmail.map((guest) => guest.name).join(', ')}
				</span>
			{/if}
		</div>
	{/if}

	{#if dietary.length > 0}
		<section class="card mt-3 p-4" aria-labelledby="dietary">
			<h2 id="dietary" class="text-sm font-semibold text-stone-600 dark:text-stone-400">
				Dietary restrictions
			</h2>
			<ul class="mt-2 grid gap-1 text-sm">
				{#each dietary as guest, i (i)}
					<li><strong>{guest.name}:</strong> {guest.dietaryRestrictions}</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="card mt-8 p-6" aria-labelledby="invite">
		<h2 id="invite" class="font-display text-2xl font-semibold">Invite someone</h2>
		<form
			method="POST"
			action="?/createInvitation"
			class="mt-4 grid gap-4"
			use:enhance={() => {
				creating = true;
				return async ({ update }) => {
					await update();
					creating = false;
				};
			}}
		>
			{#key created?.id}
				<AdminGuestFields
					idPrefix="new"
					rows={createFailure?.rows ?? [{ index: '', name: '', email: '', attending: null }]}
					maxGuests={Number(createFailure?.values.maxGuests ?? 2)}
					errors={createFailure?.errors}
				/>
			{/key}
			<div>
				<button type="submit" class="btn-primary" disabled={creating}>
					{creating ? 'Creating…' : 'Create link'}
				</button>
			</div>
		</form>
		{#if createFailure?.message && Object.keys(createFailure.errors).length === 0}
			<p class="field-error" role="alert">{createFailure.message}</p>
		{/if}
		{#if created}
			<div
				class="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-green-50 p-4 text-green-900 dark:bg-green-950 dark:text-green-100"
				role="status"
			>
				<p class="grow">
					Invitation for <strong>{created.names}</strong>:
					<code class="ml-1 break-all">{created.rsvpUrl}</code>
				</p>
				<CopyButton text={created.rsvpUrl} />
			</div>
		{/if}
	</section>

	{#if deleteFailure}
		<p class="field-error mt-6" role="alert">{deleteFailure.message}</p>
	{/if}

	<section class="mt-10" aria-labelledby="responses">
		<h2 id="responses" class="font-display text-2xl font-semibold">
			Invitations <span class="text-stone-500">({invitations.length})</span>
		</h2>

		{#if invitations.length === 0}
			<p class="mt-3 text-stone-600 dark:text-stone-400">No invitations yet.</p>
		{/if}

		<ul class="mt-4 grid gap-3">
			{#each invitations as invitation (invitation.id)}
				{@const editFailure = failure(`updateInvitation:${invitation.id}`)}
				<li class="card p-5">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<h3 class="text-lg font-semibold">{names(invitation)}</h3>
						{#if invitation.respondedAt}
							<span class="rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800 dark:bg-green-950 dark:text-green-300">
								Responded · {invitation.attendingCount} attending
							</span>
						{:else}
							<span class="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
								No response yet
							</span>
						{/if}
					</div>

					<ul class="mt-2 grid gap-1 text-sm">
						{#each invitation.guests as guest, g (g)}
							<li
								class="flex flex-wrap gap-x-2 {guest.attending === false
									? 'text-stone-500 dark:text-stone-500'
									: ''}"
							>
								<span aria-hidden="true" class="w-3 text-center">
									{guest.attending === true ? '✓' : guest.attending === false ? '✗' : '?'}
								</span>
								<span class="font-medium">{guest.name}</span>
								{#if guest.attending === false}<span>(not coming)</span>{/if}
								{#if guest.attending === null}<span class="text-stone-500 dark:text-stone-400">(maybe)</span>{/if}
								{#if guest.email}
									<span class="text-stone-500 dark:text-stone-400">{guest.email}</span>
								{/if}
								{#if guest.attending === true && hasRestriction(guest)}
									<span>· {guest.dietaryRestrictions}</span>
								{/if}
								{#if guest.email && guest.id}
									<form
										method="POST"
										action="?/sendCalendar"
										class="contents"
										use:enhance={sendCalendar(invitation, guest)}
									>
										<input type="hidden" name="id" value={invitation.id} />
										<input type="hidden" name="guestId" value={guest.id} />
										<button
											type="submit"
											class="link text-stone-600 dark:text-stone-400"
											disabled={sending !== null}
										>
											{sending === `${invitation.id}/${guest.id}`
												? 'Emailing…'
												: wasEmailed(invitation, guest)
													? 'Resend calendar email'
													: 'Email calendar file'}
										</button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
					{#if sendResult(invitation)}
						{@const result = sendResult(invitation)}
						<p class={result?.ok ? 'mt-2 text-sm text-green-800 dark:text-green-300' : 'field-error'} role="status">
							{result?.message}
						</p>
					{/if}

					{#if invitation.comment}
						<blockquote
							class="mt-3 border-l-4 border-violet-200 pl-3 whitespace-pre-line text-stone-700 italic dark:border-violet-800 dark:text-stone-300"
						>
							{invitation.comment}
						</blockquote>
					{/if}

					<div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
						<code class="text-stone-600 dark:text-stone-400">{invitation.rsvpUrl}</code>
						<CopyButton text={invitation.rsvpUrl} />
						<span class="text-stone-500 dark:text-stone-400">
							Up to {invitation.maxGuests} ·
							{#if invitation.respondedAt}
								<LocalTime iso={invitation.respondedAt} prefix="Responded " />
							{:else}
								<LocalTime iso={invitation.createdAt} prefix="Created " />
							{/if}
						</span>
					</div>

					<details class="mt-3" open={!!editFailure}>
						<summary class="cursor-pointer text-sm font-medium text-stone-600 dark:text-stone-400">
							Edit
						</summary>
						<form
							method="POST"
							action="?/updateInvitation"
							class="mt-3 grid gap-4"
							use:enhance={({ formData, cancel }) => {
								if (!confirmGuestRemoval(invitation, formData)) {
									cancel();
									return;
								}
								return async ({ update }) => update({ reset: false });
							}}
						>
							<input type="hidden" name="id" value={invitation.id} />
							{#key invitation.updatedAt}
								<AdminGuestFields
									idPrefix="edit-{invitation.id}"
									rows={editFailure?.rows ??
										invitation.guests.map((guest, g) => ({
											index: String(g),
											name: guest.name,
											email: guest.email ?? '',
											attending: guest.attending
										}))}
									maxGuests={Number(editFailure?.values.maxGuests ?? invitation.maxGuests)}
									errors={editFailure?.errors}
								/>
							{/key}
							<div>
								<button type="submit" class="btn-secondary">Save</button>
							</div>
							{#if editFailure && Object.keys(editFailure.errors).length === 0}
								<p class="field-error" role="alert">{editFailure.message}</p>
							{/if}
						</form>
						{#if logOf(invitation).length > 0}
							<section class="mt-4" aria-labelledby="log-{invitation.id}">
								<h4 id="log-{invitation.id}" class="text-sm font-semibold text-stone-600 dark:text-stone-400">
									History
								</h4>
								<ol class="mt-1 grid gap-1 text-sm">
									{#each logOf(invitation) as entry (entry.id)}
										<li
											class={entry.kind === 'calendarEmailFailed'
												? 'text-red-700 dark:text-red-400'
												: 'text-stone-700 dark:text-stone-300'}
										>
											<span class="text-stone-500 dark:text-stone-400"><LocalTime iso={entry.createdAt} /></span>
											· {entry.message}
										</li>
									{/each}
								</ol>
							</section>
						{/if}
						<form
							method="POST"
							action="?/deleteInvitation"
							class="mt-3"
							use:enhance={confirmEnhanced(
								`Delete the invitation for ${names(invitation)}? Their link will stop working${uploadsOf(invitation).length > 0 ? ', and their uploads will be deleted' : ''}.`
							)}
						>
							<input type="hidden" name="id" value={invitation.id} />
							<button type="submit" class="btn-danger px-3 py-1.5">Delete invitation</button>
						</form>
					</details>
				</li>
			{/each}
		</ul>
	</section>

	<section class="mt-10" aria-labelledby="galleries">
		<h2 id="galleries" class="font-display text-2xl font-semibold">
			Galleries <span class="text-stone-500">({galleries.length})</span>
		</h2>
		<p class="hint">Guests upload photos and videos from their invitation page.</p>

		{#if failure('deleteGallery')}
			<p class="field-error" role="alert">{failure('deleteGallery')?.message}</p>
		{/if}
		{#if mediaError}<p class="field-error" role="alert">{mediaError}</p>{/if}

		<ul class="mt-4 grid gap-3">
			{#each galleries as gallery (gallery.id)}
				{@const editFailure = failure(`updateGallery:${gallery.id}`)}
				{@const rows = uploadRows(gallery.id)}
				{@const files = media.filter((m) => m.galleryId === gallery.id)}
				<li class="card p-5">
					<div class="flex flex-wrap items-start justify-between gap-3">
						<h3 class="text-lg font-semibold">{gallery.name}</h3>
						<span
							class="rounded-full bg-violet-100 px-3 py-1 text-sm font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-300"
						>
							{gallery.visibility === 'event' ? 'Everyone sees all uploads' : 'Each invitation sees its own'}
						</span>
					</div>
					{#if gallery.description}
						<p class="mt-1 whitespace-pre-line text-stone-700 dark:text-stone-300">{gallery.description}</p>
					{/if}

					<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
						<span class="text-stone-500 dark:text-stone-400">
							{files.length}
							{files.length === 1 ? 'file' : 'files'}
							{#if files.length > 0}· {formatSize(files.reduce((sum, m) => sum + m.size, 0))}{/if}
						</span>
						{#if files.length > 0 && gallery.downloadUrl}
							<a class="link" href={gallery.downloadUrl} download>Download zip</a>
						{/if}
					</div>
					{#if gallery.slideshowUrl}
						<div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
							<span class="text-stone-500 dark:text-stone-400">Public slide show:</span>
							<a class="link break-all" href={gallery.slideshowUrl} target="_blank" rel="noopener">
								{gallery.slideshowUrl}
							</a>
							<CopyButton text={gallery.slideshowUrl} />
						</div>
					{/if}

					{#if rows.length > 0}
						<div class="mt-4 grid gap-4">
							{#each rows as row (row.key)}
								<div>
									<h4 class="font-medium">
										{row.guest}
										{#if row.invitation}
											<span class="text-sm font-normal text-stone-500 dark:text-stone-400">
												· {row.invitation}
											</span>
										{/if}
									</h4>
									<ul class="flex flex-wrap gap-3 pt-2 pr-2">
										{#each row.media as item (item.id)}
											<li><MediaTile media={item} ondelete={() => deleteMedia(item)} /></li>
										{/each}
									</ul>
								</div>
							{/each}
						</div>
					{/if}

					<details class="mt-4" open={!!editFailure}>
						<summary class="cursor-pointer text-sm font-medium text-stone-600 dark:text-stone-400">
							Edit
						</summary>
						<div class="mt-3">
							{#key gallery.updatedAt}
								<GalleryForm
									action="?/updateGallery"
									idPrefix="gallery-{gallery.id}"
									{gallery}
									submitLabel="Save"
									values={editFailure?.values}
									errors={editFailure?.errors}
									message={editFailure?.message}
								/>
							{/key}
						</div>
						<form
							method="POST"
							action="?/deleteGallery"
							class="mt-3"
							use:enhance={confirmEnhanced(
								`Delete the gallery “${gallery.name}” and its ${files.length} ${files.length === 1 ? 'upload' : 'uploads'}? This cannot be undone.`
							)}
						>
							<input type="hidden" name="id" value={gallery.id} />
							<button type="submit" class="btn-danger px-3 py-1.5">Delete gallery</button>
						</form>
					</details>
				</li>
			{/each}
		</ul>

		<details class="card mt-3 p-5" open={!!failure('createGallery')}>
			<summary class="cursor-pointer font-semibold">New gallery</summary>
			<div class="mt-4">
				<GalleryForm
					action="?/createGallery"
					idPrefix="new-gallery"
					submitLabel="Create gallery"
					values={failure('createGallery')?.values}
					errors={failure('createGallery')?.errors}
					message={failure('createGallery')?.message}
				/>
			</div>
		</details>
	</section>

	<section class="card mt-10 p-6" aria-labelledby="edit-event">
		<details open={form?.form === 'updateEvent' && 'errors' in form}>
			<summary id="edit-event" class="cursor-pointer font-display text-2xl font-semibold">
				Edit event
			</summary>
			<div class="mt-6">
				{#key event.updatedAt}
					<EventForm
						action="?/updateEvent"
						{event}
						submitLabel="Save changes"
						values={form?.form === 'updateEvent' && 'values' in form ? form.values : undefined}
						errors={form?.form === 'updateEvent' && 'errors' in form ? form.errors : {}}
						message={form?.form === 'updateEvent' && 'message' in form ? form.message : undefined}
					/>
				{/key}
			</div>
			<form
				method="POST"
				action="?/deleteEvent"
				class="mt-8 border-t border-stone-200 pt-6 dark:border-stone-800"
				onsubmit={confirmSubmit(`Delete “${event.title}”, all ${invitations.length} invitations, and all ${media.length} uploads? This cannot be undone.`)}
			>
				<button type="submit" class="btn-danger">Delete event</button>
			</form>
		</details>
	</section>
</main>
