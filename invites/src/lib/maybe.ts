import type { Invitation } from './types';

/**
 * The Maybe count as a range, e.g. "2–6". The low end is the guests marked
 * maybe. The high end assumes every invitation without a response fills its
 * `maxGuests`, plus the maybes on invitations that have responded.
 * Shows one number when both ends are equal.
 * Reasoning: add the maximum guests of every invitation without a response to the Maybe guests on invitations that have responded. Otherwise, an invitation that responded with only Maybes would otherwise give something like "2–0".
 */
export function maybeRange(invitations: Invitation[]): string {
	const low = invitations.reduce((sum, i) => sum + i.pendingCount, 0);
	const high = invitations.reduce(
		(sum, i) => sum + (i.respondedAt === null ? i.maxGuests : i.pendingCount),
		0
	);
	return high > low ? `${low}–${high}` : String(low);
}
