import type { RequestEvent } from '@sveltejs/kit';

/** JSON:API 1.1 helpers: media type negotiation, documents, and error objects. */

export const MEDIA_TYPE = 'application/vnd.api+json';

export interface ErrorObject {
	status: string;
	code?: string;
	title: string;
	detail?: string;
	source?: { pointer?: string; parameter?: string; header?: string };
}

/** Throw to end a request with a JSON:API error document. */
export class ApiError extends Error {
	readonly status: number;
	readonly errors: ErrorObject[];
	readonly headers: Record<string, string>;

	constructor(
		status: number,
		errors: ErrorObject | ErrorObject[],
		headers: Record<string, string> = {}
	) {
		const list = Array.isArray(errors) ? errors : [errors];
		super(list[0]?.title ?? 'Error');
		this.status = status;
		this.errors = list;
		this.headers = headers;
	}
}

export function error(
	status: number,
	title: string,
	detail?: string,
	source?: ErrorObject['source'],
	code?: string
): ErrorObject {
	return {
		status: String(status),
		...(code ? { code } : {}),
		title,
		...(detail ? { detail } : {}),
		...(source ? { source } : {})
	};
}

export function document(body: Record<string, unknown>, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set('content-type', MEDIA_TYPE);
	headers.set('cache-control', 'private, no-store');
	headers.set('vary', 'authorization, accept');
	return new Response(JSON.stringify({ jsonapi: { version: '1.1' }, ...body }), {
		...init,
		headers
	});
}

export function noContent(): Response {
	return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

export function errorResponse(err: ApiError): Response {
	return document({ errors: err.errors }, { status: err.status, headers: err.headers });
}

/**
 * Parses a media type list (Content-Type or Accept) into entries of
 * `{ type, params }`. Parameter names are lowercased.
 */
function parseMediaTypes(header: string): { type: string; params: Record<string, string> }[] {
	return header
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => {
			const [type, ...rest] = part.split(';').map((piece) => piece.trim());
			const params: Record<string, string> = {};
			for (const param of rest) {
				const eq = param.indexOf('=');
				if (eq > 0) params[param.slice(0, eq).trim().toLowerCase()] = param.slice(eq + 1).trim();
			}
			return { type: type.toLowerCase(), params };
		});
}

/** JSON:API allows only the `ext` and `profile` media type parameters. */
function hasOnlyAllowedParams(params: Record<string, string>, ignore: string[] = []): boolean {
	return Object.keys(params).every((name) => ['ext', 'profile', ...ignore].includes(name));
}

/**
 * Enforces JSON:API content negotiation:
 * - 406 when every JSON:API media type in Accept has unsupported parameters
 * - 415 when a request body is not sent as the JSON:API media type
 */
export function negotiate(request: Request): void {
	const accept = request.headers.get('accept');
	if (accept) {
		const jsonApiTypes = parseMediaTypes(accept).filter((entry) => entry.type === MEDIA_TYPE);
		// `q` is the Accept header's own quality parameter, not a media type parameter.
		if (
			jsonApiTypes.length > 0 &&
			jsonApiTypes.every((entry) => !hasOnlyAllowedParams(entry.params, ['q']))
		) {
			throw new ApiError(
				406,
				error(
					406,
					'Not Acceptable',
					`Accept must include ${MEDIA_TYPE} without parameters other than "ext" or "profile".`,
					{ header: 'Accept' }
				)
			);
		}
	}

	if (request.method === 'POST' || request.method === 'PATCH') {
		const contentType = request.headers.get('content-type');
		const [entry] = contentType ? parseMediaTypes(contentType) : [];
		if (!entry || entry.type !== MEDIA_TYPE || !hasOnlyAllowedParams(entry.params)) {
			throw new ApiError(
				415,
				error(
					415,
					'Unsupported Media Type',
					`Send request bodies with "Content-Type: ${MEDIA_TYPE}".`,
					{ header: 'Content-Type' }
				)
			);
		}
	}
}

export interface QueryOptions {
	include?: readonly string[];
	sort?: readonly string[];
}

export interface ParsedQuery {
	include: Set<string>;
	sort: { field: string; descending: boolean }[];
}

/**
 * Validates query parameters. Every parameter this API does not support,
 * including the JSON:API families `fields`, `filter`, and `page`, is a 400.
 */
export function parseQuery(url: URL, options: QueryOptions = {}): ParsedQuery {
	const parsed: ParsedQuery = { include: new Set(), sort: [] };

	for (const [name, value] of url.searchParams) {
		if (name === 'include' && options.include) {
			for (const path of value.split(',').filter(Boolean)) {
				if (!options.include.includes(path)) {
					throw new ApiError(
						400,
						error(400, 'Unsupported include', `"${path}" cannot be included here.`, {
							parameter: 'include'
						})
					);
				}
				parsed.include.add(path);
			}
		} else if (name === 'sort' && options.sort) {
			for (const key of value.split(',').filter(Boolean)) {
				const descending = key.startsWith('-');
				const field = descending ? key.slice(1) : key;
				if (!options.sort.includes(field)) {
					throw new ApiError(
						400,
						error(400, 'Unsupported sort', `Cannot sort by "${field}".`, { parameter: 'sort' })
					);
				}
				parsed.sort.push({ field, descending });
			}
		} else {
			throw new ApiError(
				400,
				error(400, 'Unsupported query parameter', `"${name}" is not supported here.`, {
					parameter: name
				})
			);
		}
	}

	return parsed;
}

export interface ResourceObject {
	type: string;
	id?: string;
	lid?: string;
	attributes?: Record<string, unknown>;
	relationships?: Record<string, { data?: unknown }>;
}

/** Reads the request body and returns its primary data as a single resource object. */
export async function readResource(
	request: Request,
	type: string,
	expectedId?: string
): Promise<ResourceObject> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw new ApiError(400, error(400, 'Invalid JSON', 'The request body is not valid JSON.'));
	}

	if (!isObject(body) || !isObject(body.data)) {
		throw new ApiError(
			400,
			error(400, 'Invalid document', 'The document must contain a "data" resource object.', {
				pointer: '/data'
			})
		);
	}

	const data = body.data as Record<string, unknown>;

	if (data.type !== type) {
		throw new ApiError(
			409,
			error(409, 'Type mismatch', `Expected resource type "${type}".`, { pointer: '/data/type' })
		);
	}

	if (expectedId === undefined && data.id !== undefined) {
		throw new ApiError(
			403,
			error(403, 'Client-generated IDs are not supported', 'Omit "id"; the server assigns it.', {
				pointer: '/data/id'
			})
		);
	}

	if (expectedId !== undefined && data.id !== expectedId) {
		throw new ApiError(
			409,
			error(409, 'ID mismatch', `"id" must be "${expectedId}" for this URL.`, {
				pointer: '/data/id'
			})
		);
	}

	if (data.attributes !== undefined && !isObject(data.attributes)) {
		throw new ApiError(
			400,
			error(400, 'Invalid attributes', '"attributes" must be an object.', {
				pointer: '/data/attributes'
			})
		);
	}

	if (data.relationships !== undefined && !isObject(data.relationships)) {
		throw new ApiError(
			400,
			error(400, 'Invalid relationships', '"relationships" must be an object.', {
				pointer: '/data/relationships'
			})
		);
	}

	return data as unknown as ResourceObject;
}

export function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Wraps a request handler with content negotiation and JSON:API error handling.
 */
export function endpoint<E extends RequestEvent>(
	fn: (event: E) => Promise<Response>
): (event: E) => Promise<Response> {
	return async (event) => {
		try {
			negotiate(event.request);
			return await fn(event);
		} catch (err) {
			if (err instanceof ApiError) return errorResponse(err);
			console.error(err);
			return errorResponse(
				new ApiError(500, error(500, 'Internal Server Error', 'Something went wrong.'))
			);
		}
	};
}
