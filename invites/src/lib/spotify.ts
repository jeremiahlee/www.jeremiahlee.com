/**
 * Reads the Spotify embed code the admin pastes (Share → Embed → Copy, an
 * <iframe>). The page never renders the pasted HTML: it builds its own iframe
 * from the embed URL found here, so only real Spotify players can appear.
 */

export interface SpotifyEmbed {
	src: string;
	height: number;
}

const EMBED_PATH = /^\/embed\/(playlist|album|track|artist|show|episode)\/[A-Za-z0-9]+\/?$/;
/** Query parameters Spotify's embed generator adds that change how the player looks. */
const KEPT_PARAMS = ['utm_source', 'theme'];
const DEFAULT_HEIGHT = 352;

export function parseSpotifyEmbed(code: string | null | undefined): SpotifyEmbed | null {
	if (!code) return null;
	const src = code.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
	if (!src) return null;

	let url: URL;
	try {
		url = new URL(src.replaceAll('&amp;', '&'));
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com' || !EMBED_PATH.test(url.pathname)) {
		return null;
	}

	const embed = new URL(url.pathname, 'https://open.spotify.com');
	for (const name of KEPT_PARAMS) {
		const value = url.searchParams.get(name);
		if (value !== null) embed.searchParams.set(name, value);
	}

	const height = Number(code.match(/\bheight\s*=\s*["']?(\d+)/i)?.[1]);
	return {
		src: embed.href,
		height: height >= 80 && height <= 1000 ? height : DEFAULT_HEIGHT
	};
}
