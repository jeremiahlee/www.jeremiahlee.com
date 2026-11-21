<script lang="ts">
	import { resolve } from '$app/paths';
	import EventForm from '#lib/components/EventForm.svelte';
	import { formatEventRange } from '#lib/datetime.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const now = Date.now();
	const upcoming = $derived(data.events.filter((event) => Date.parse(event.dateEnd) >= now).reverse());
	const past = $derived(data.events.filter((event) => Date.parse(event.dateEnd) < now));
</script>

<svelte:head>
	<title>Events · Invites admin</title>
</svelte:head>

{#snippet eventList(events: typeof data.events)}
	<ul class="grid gap-3">
		{#each events as event (event.id)}
			<li>
				<a
					href={resolve('/admin/events/[slug]', { slug: event.slug })}
					class="card block p-5 transition-shadow hover:shadow-md hover:ring-violet-300 dark:hover:ring-violet-800"
				>
					<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
						<h3 class="font-display text-xl font-semibold">{event.title}</h3>
						<p class="text-sm text-stone-600 dark:text-stone-400">
							{formatEventRange(event.dateStart, event.dateEnd, 'short')}
						</p>
					</div>
					<p class="mt-2 text-sm text-stone-600 dark:text-stone-400">
						{event.stats.invitations}
						{event.stats.invitations === 1 ? 'invitation' : 'invitations'} ·
						<strong class="text-stone-900 dark:text-stone-100">{event.stats.attending} attending</strong> ·
						{event.stats.maybe} maybe · {event.stats.no} no
					</p>
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<main class="mx-auto max-w-4xl px-4 py-10">
	<h1 class="font-display text-4xl font-semibold">Events</h1>

	<section class="mt-8" aria-labelledby="upcoming">
		<h2 id="upcoming" class="text-sm font-semibold tracking-wide text-stone-500 uppercase">
			Upcoming
		</h2>
		<div class="mt-3">
			{#if upcoming.length > 0}
				{@render eventList(upcoming)}
			{:else}
				<p class="text-stone-600 dark:text-stone-400">No upcoming events. Create one below.</p>
			{/if}
		</div>
	</section>

	{#if past.length > 0}
		<section class="mt-10" aria-labelledby="past">
			<h2 id="past" class="text-sm font-semibold tracking-wide text-stone-500 uppercase">Past</h2>
			<div class="mt-3">{@render eventList(past)}</div>
		</section>
	{/if}

	<section class="card mt-12 p-6 sm:p-8" aria-labelledby="new-event">
		<h2 id="new-event" class="font-display text-2xl font-semibold">New event</h2>
		<div class="mt-6">
			<EventForm
				action="?/createEvent"
				submitLabel="Create event"
				values={form?.form === 'createEvent' ? form.values : undefined}
				errors={form?.form === 'createEvent' ? form.errors : {}}
				message={form?.form === 'createEvent' ? form.message : undefined}
			/>
		</div>
	</section>
</main>
