import { LIMITS } from './types';

/** Makes a URL slug from a title, e.g. "Winter Solstice Dinner!" → "winter-solstice-dinner". */
export function slugify(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, LIMITS.slug)
		.replace(/-+$/, '');
}
