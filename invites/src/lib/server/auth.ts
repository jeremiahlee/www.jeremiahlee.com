import { env } from 'cloudflare:workers';
import { ApiError, error } from './jsonapi';

export const REALM = 'Invites admin';
export const CHALLENGE = `Basic realm="${REALM}", charset="UTF-8"`;

const encoder = new TextEncoder();

async function digest(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

/** Compares two strings in time that does not depend on where they differ. */
async function safeEqual(a: string, b: string): Promise<boolean> {
	const [left, right] = await Promise.all([digest(a), digest(b)]);
	let diff = 0;
	for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
	return diff === 0;
}

/** True when the request carries the admin's HTTP Basic credentials. */
export async function isAdmin(request: Request): Promise<boolean> {
	const expectedUser = env.ADMIN_USERNAME;
	const expectedPassword = env.ADMIN_PASSWORD;
	if (!expectedUser || !expectedPassword) {
		console.error('ADMIN_USERNAME and ADMIN_PASSWORD must be set; admin access is disabled.');
		return false;
	}

	const header = request.headers.get('authorization');
	if (!header?.toLowerCase().startsWith('basic ')) return false;

	let decoded: string;
	try {
		const bytes = Uint8Array.from(atob(header.slice(6).trim()), (c) => c.charCodeAt(0));
		decoded = new TextDecoder().decode(bytes);
	} catch {
		return false;
	}

	const separator = decoded.indexOf(':');
	if (separator < 0) return false;

	const [userOk, passwordOk] = await Promise.all([
		safeEqual(decoded.slice(0, separator), expectedUser),
		safeEqual(decoded.slice(separator + 1), expectedPassword)
	]);
	return userOk && passwordOk;
}

/** Ends an API request with 401 unless it carries the admin's credentials. */
export async function requireAdmin(request: Request): Promise<void> {
	if (await isAdmin(request)) return;
	throw new ApiError(
		401,
		error(401, 'Unauthorized', 'This request requires the admin credentials (HTTP Basic).'),
		{ 'www-authenticate': CHALLENGE }
	);
}
