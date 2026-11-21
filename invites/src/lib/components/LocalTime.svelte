<script lang="ts">
	import { onMount } from 'svelte';

	/** Shows a UTC timestamp in the viewer's own time zone and locale, in 24-hour time. */
	let { iso, prefix = '' }: { iso: string; prefix?: string } = $props();

	// The server cannot know the viewer's time zone, so render only in the browser.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});

	const formatted = $derived(
		new Intl.DateTimeFormat(undefined, {
			dateStyle: 'medium',
			timeStyle: 'short',
			hourCycle: 'h23'
		}).format(new Date(iso))
	);
</script>

{#if mounted}
	<time datetime={iso}>{prefix}{formatted}</time>
{/if}
