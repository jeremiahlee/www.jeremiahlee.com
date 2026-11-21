import { env } from 'cloudflare:workers';

/**
 * Sends email through Fastmail's JMAP API (RFC 8620, RFC 8621), with the API
 * token in the `fastmail_jmap_send` secret. The token needs the "Email
 * submission" scope and read/write access to mail, and the From address must
 * be one of the account's sending identities.
 */

const SESSION_URL = 'https://api.fastmail.com/jmap/session';

const USING = [
	'urn:ietf:params:jmap:core',
	'urn:ietf:params:jmap:mail',
	'urn:ietf:params:jmap:submission'
];

/** A failure to send, with a message fit for the admin's history log. */
export class EmailError extends Error {}

export interface Address {
	name: string;
	email: string;
}

export interface OutgoingEmail {
	from: Address;
	to: Address;
	subject: string;
	/** Plain text body */
	text: string;
	attachment: {
		/** Letters, digits, dots, and hyphens only; it is written into headers unescaped. */
		fileName: string;
		/** The media type, e.g. text/calendar */
		contentType: string;
		/** Content-Type parameters besides charset (always UTF-8) and name, e.g. { method: 'PUBLISH' } */
		parameters?: Record<string, string>;
		content: string;
	};
}

interface Session {
	apiUrl: string;
	uploadUrl: string;
	primaryAccounts: Record<string, string>;
}

type Invocation = [name: string, args: Record<string, unknown>, callId: string];

/** The API token, ignoring surrounding whitespace or quotes and a pasted "Bearer " prefix. */
function token(): string {
	const value = (env.fastmail_jmap_send ?? '')
		.trim()
		.replace(/^["']|["']$/g, '')
		.replace(/^bearer\s+/i, '')
		.trim();
	if (!value) throw new EmailError('The fastmail_jmap_send secret is not set.');
	return value;
}

async function request(url: string, init: RequestInit): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(url, {
			...init,
			headers: { authorization: `Bearer ${token()}`, ...init.headers }
		});
	} catch (err) {
		if (err instanceof EmailError) throw err;
		throw new EmailError(`Could not reach Fastmail (${err instanceof Error ? err.message : String(err)}).`);
	}
	if (!response.ok) {
		const body = (await response.text().catch(() => '')).slice(0, 300);
		if (response.status === 401) {
			throw new EmailError(
				`Fastmail did not accept the fastmail_jmap_send token${body ? ` (${body.trim()})` : ''}. Set it to a Fastmail API token, which starts with "fmu1-", with Email and Email submission access.`
			);
		}
		throw new EmailError(
			`Fastmail responded ${response.status} ${response.statusText}${body ? `: ${body}` : ''}`.trim()
		);
	}
	return response.json();
}

/**
 * Makes one JMAP API request. Returns a lookup of its method responses by
 * method name and call ID: one call can get more than one response with the
 * same ID (EmailSubmission/set with onSuccessUpdateEmail is followed by an
 * Email/set response with the submission's ID).
 */
async function call(
	session: Session,
	methodCalls: Invocation[]
): Promise<(name: string, callId: string) => Invocation | undefined> {
	const body = (await request(session.apiUrl, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ using: USING, methodCalls })
	})) as { methodResponses: Invocation[] };
	const responses = new Map<string, Invocation>();
	for (const response of body.methodResponses) {
		const [name, args, id] = response;
		if (name === 'error') {
			// An error after a method's own response is from its implicit follow-up
			// (moving a sent email to Sent): the method itself succeeded.
			if ([...responses.values()].some((earlier) => earlier[2] === id)) continue;
			throw new EmailError(
				`Fastmail rejected ${methodCalls.find((c) => c[2] === id)?.[0] ?? 'a request'}: ${describe(args)}`
			);
		}
		responses.set(`${name} ${id}`, response);
	}
	return (name, callId) => responses.get(`${name} ${callId}`);
}

/** A JMAP error or SetError as text, e.g. "forbiddenFrom (The From address is not allowed)". */
function describe(error: Record<string, unknown>): string {
	return [error.type, error.description ? `(${error.description})` : ''].filter(Boolean).join(' ');
}

/** The first error in a /set response's notCreated, or null. */
function notCreated(response: Invocation | undefined): string | null {
	const failures = response?.[1].notCreated as Record<string, Record<string, unknown>> | null | undefined;
	const first = failures && Object.values(failures)[0];
	return first ? describe(first) : null;
}

export async function sendEmail(email: OutgoingEmail): Promise<void> {
	const session = (await request(SESSION_URL, { method: 'GET' })) as Session;
	const accountId = session.primaryAccounts?.['urn:ietf:params:jmap:mail'];
	if (!accountId) throw new EmailError('The Fastmail token has no access to mail.');

	// Who sends, and where the draft and the sent message go.
	const lookup = await call(session, [
		['Identity/get', { accountId, ids: null }, 'identities'],
		['Mailbox/query', { accountId, filter: { role: 'drafts' } }, 'drafts'],
		['Mailbox/query', { accountId, filter: { role: 'sent' } }, 'sent']
	]);
	const identities = (lookup('Identity/get', 'identities')?.[1].list ?? []) as { id: string; email: string }[];
	const identity = identities.find(
		(candidate) => candidate.email.toLowerCase() === email.from.email.toLowerCase()
	);
	if (!identity) throw new EmailError(`${email.from.email} is not a sending identity in Fastmail.`);
	const draftsId = (lookup('Mailbox/query', 'drafts')?.[1].ids as string[] | undefined)?.[0];
	const sentId = (lookup('Mailbox/query', 'sent')?.[1].ids as string[] | undefined)?.[0];
	if (!draftsId || !sentId) throw new EmailError('Fastmail has no Drafts or Sent mailbox.');

	// The attachment's Content-Type and Content-Disposition, set as raw header
	// values so the Content-Type can carry parameters such as method=PUBLISH.
	// JMAP's type, charset, disposition, and name properties describe the same
	// headers, so the part must not use them too.
	const { attachment } = email;
	if (!/^[\w.-]+$/.test(attachment.fileName)) {
		throw new EmailError(`The attachment name "${attachment.fileName}" cannot be used.`);
	}
	const mediaType = [
		attachment.contentType,
		...Object.entries(attachment.parameters ?? {}).map(([name, value]) => `${name}=${value}`),
		'charset=utf-8'
	].join('; ');

	// Upload the attachment.
	const uploaded = (await request(session.uploadUrl.replace('{accountId}', encodeURIComponent(accountId)), {
		method: 'POST',
		headers: { 'content-type': mediaType },
		body: attachment.content
	})) as { blobId: string };

	// Create the message as a draft and submit it. Once sent, it moves to Sent.
	const sent = await call(session, [
		[
			'Email/set',
			{
				accountId,
				create: {
					message: {
						mailboxIds: { [draftsId]: true },
						keywords: { $draft: true, $seen: true },
						from: [email.from],
						to: [email.to],
						subject: email.subject,
						bodyStructure: {
							type: 'multipart/mixed',
							subParts: [
								{ partId: 'body', type: 'text/plain' },
								{
									blobId: uploaded.blobId,
									// Fastmail adds the space after the colon itself.
									'header:Content-Type': `${mediaType}; name="${attachment.fileName}"`,
									'header:Content-Disposition': `attachment; filename="${attachment.fileName}"`
								}
							]
						},
						bodyValues: { body: { value: email.text } }
					}
				}
			},
			'email'
		],
		[
			'EmailSubmission/set',
			{
				accountId,
				create: { submission: { identityId: identity.id, emailId: '#message' } },
				onSuccessUpdateEmail: {
					'#submission': {
						[`mailboxIds/${draftsId}`]: null,
						[`mailboxIds/${sentId}`]: true,
						'keywords/$draft': null
					}
				}
			},
			'submission'
		]
	]);

	const failure = notCreated(sent('Email/set', 'email')) ?? notCreated(sent('EmailSubmission/set', 'submission'));
	if (failure) throw new EmailError(`Fastmail did not send the email: ${failure}`);
	const created = sent('EmailSubmission/set', 'submission')?.[1].created as Record<string, unknown> | null | undefined;
	if (!created?.submission) throw new EmailError('Fastmail did not confirm the email was sent.');
}
