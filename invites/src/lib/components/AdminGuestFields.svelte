<script lang="ts">
	import { tick, untrack } from 'svelte';
	import AttendingToggle from './AttendingToggle.svelte';
	import { LIMITS } from '#lib/types.ts';

	export interface GuestRow {
		/** Index of an existing guest, so the server keeps their other details; '' for new rows. */
		index: string;
		name: string;
		email: string;
		/** Yes (true), maybe (null), or no (false). */
		attending: boolean | null;
	}

	/**
	 * Guest name and email rows plus "Max guests" for the admin's invitation
	 * forms. Submits repeated `guestIndex`, `guestName`, and `guestEmail` fields,
	 * and `guestAttending.{row}` as yes/maybe/no.
	 * A row left with a blank name and email is dropped by the API.
	 */
	let {
		idPrefix,
		rows: initialRows,
		maxGuests: initialMax,
		errors = {}
	}: {
		idPrefix: string;
		rows: GuestRow[];
		maxGuests: number;
		errors?: Record<string, string>;
	} = $props();

	let rows = $state<GuestRow[]>(untrack(() => initialRows.map((row) => ({ ...row }))));
	let maxGuests = $state(untrack(() => initialMax));

	async function addGuest() {
		rows.push({ index: '', name: '', email: '', attending: null });
		// Keep room for everyone the host lists.
		if (rows.length > maxGuests) maxGuests = rows.length;
		await tick();
		document.getElementById(`${idPrefix}-name-${rows.length - 1}`)?.focus();
	}
</script>

<div class="grid gap-3">
	{#each rows as row, i (i)}
		<div class="grid items-start gap-3 sm:grid-cols-2">
			<input type="hidden" name="guestIndex" value={row.index} />
			<div>
				<label class="label" for="{idPrefix}-name-{i}">Guest {i + 1}</label>
				<input
					id="{idPrefix}-name-{i}"
					name="guestName"
					class="input"
					placeholder="Name"
					maxlength={LIMITS.guestName}
					required={i === 0 || row.email.trim() !== ''}
					bind:value={row.name}
					aria-invalid={errors[`guests.${i}.name`] ? 'true' : undefined}
				/>
				{#if errors[`guests.${i}.name`]}<p class="field-error">{errors[`guests.${i}.name`]}</p>{/if}
			</div>
			<div>
				<label class="label" for="{idPrefix}-email-{i}">
					Email <span class="font-normal text-stone-500">(optional)</span>
				</label>
				<input
					id="{idPrefix}-email-{i}"
					name="guestEmail"
					type="email"
					class="input"
					maxlength={LIMITS.email}
					bind:value={row.email}
					aria-invalid={errors[`guests.${i}.email`] ? 'true' : undefined}
				/>
				{#if errors[`guests.${i}.email`]}<p class="field-error">{errors[`guests.${i}.email`]}</p>{/if}
			</div>
			<div class="sm:col-span-2 sm:max-w-xs">
				<AttendingToggle
					id="{idPrefix}-attending-{i}"
					name="guestAttending.{i}"
					bind:value={row.attending}
				/>
			</div>
		</div>
	{/each}

	<div class="flex flex-wrap items-end gap-3">
		<button
			type="button"
			class="btn-secondary"
			onclick={addGuest}
			disabled={rows.length >= LIMITS.maxGuests}
		>
			Add guest
		</button>
		<div>
			<label class="label" for="{idPrefix}-max">Max guests</label>
			<input
				id="{idPrefix}-max"
				name="maxGuests"
				type="number"
				class="input w-24"
				min="1"
				max={LIMITS.maxGuests}
				required
				bind:value={maxGuests}
				aria-invalid={errors.maxGuests ? 'true' : undefined}
			/>
		</div>
	</div>
	{#if errors.maxGuests}<p class="field-error">{errors.maxGuests}</p>{/if}
	{#if errors.guests}<p class="field-error">{errors.guests}</p>{/if}
	<p class="hint mt-0">Clear a guest's name and email to remove them.</p>
</div>
