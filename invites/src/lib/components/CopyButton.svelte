<script lang="ts">
	let { text, label = 'Copy link' }: { text: string; label?: string } = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 2000);
		} catch {
			window.prompt('Copy this link:', text);
		}
	}
</script>

<button type="button" class="btn-secondary px-3 py-1.5" onclick={copy} aria-live="polite">
	{copied ? 'Copied' : label}
</button>
