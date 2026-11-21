<script lang="ts">
	/**
	 * "Attending?" as three toggle buttons: Yes (true), Maybe (null), No (false).
	 * Pass `name` to submit the choice in a form as "yes", "maybe", or "no".
	 */
	let {
		value = $bindable(null),
		name,
		id
	}: {
		value?: boolean | null;
		name?: string;
		/** Unique per toggle, so each radio group is separate. */
		id: string;
	} = $props();

	// Checked colors per option. Full class names, so Tailwind generates them.
	const options = [
		{
			label: 'Yes',
			key: 'yes',
			value: true,
			checked:
				'has-checked:border-lime-700 has-checked:bg-lime-700 has-focus-visible:outline-lime-700',
			text: 'group-has-checked:text-white'
		},
		{
			label: 'Maybe',
			key: 'maybe',
			value: null,
			checked:
				'has-checked:border-slate-200 has-checked:bg-slate-200 has-focus-visible:outline-slate-400',
			text: 'group-has-checked:text-slate-900'
		},
		{
			label: 'No',
			key: 'no',
			value: false,
			checked:
				'has-checked:border-stone-600 has-checked:bg-stone-600 has-focus-visible:outline-stone-600',
			text: 'group-has-checked:text-white'
		}
	] as const;
</script>

<fieldset>
	<legend class="label">Attending?</legend>
	<div class="mt-2 grid grid-cols-3 gap-2">
		{#each options as option (option.key)}
			<label
				class="group relative flex cursor-pointer items-center justify-center rounded-lg border border-stone-300 bg-white p-2.5 transition-colors hover:border-stone-400 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-stone-500 {option.checked}"
			>
				<input
					type="radio"
					name={name ?? id}
					value={option.key}
					checked={value === option.value}
					onchange={() => (value = option.value)}
					class="absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0 focus:ring-0 focus:outline-none"
				/>
				<span
					class="text-sm font-semibold text-stone-800 dark:text-stone-100 {option.text}"
				>
					{option.label}
				</span>
			</label>
		{/each}
	</div>
</fieldset>
