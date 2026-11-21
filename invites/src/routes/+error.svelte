<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>{page.status === 404 ? 'Not found' : 'Something went wrong'} · Invites</title>
</svelte:head>

<main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16 text-center">
	<p class="text-sm font-semibold tracking-wide text-violet-700 uppercase dark:text-violet-300">
		{page.status}
	</p>
	<h1 class="mt-2 font-display text-3xl font-semibold">
		{page.status === 404 ? 'We couldn’t find that' : 'Something went wrong'}
	</h1>
	<p class="mt-4 text-stone-600 dark:text-stone-400">
		{#if page.status === 404}
			Check that you opened the full link from your invitation.
		{:else}
			Please try again in a moment.
		{/if}
	</p>
</main>
