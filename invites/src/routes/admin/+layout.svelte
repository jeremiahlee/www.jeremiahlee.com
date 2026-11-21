<script lang="ts">
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<header class="border-b border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
	<div class="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
		<a href={resolve('/admin')} class="font-display text-lg font-semibold">Invites admin</a>
	</div>
</header>

{@render children()}
