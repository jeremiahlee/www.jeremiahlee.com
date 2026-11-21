-- Per-guest response counts. Before a response, every guest is pending; after,
-- each guest is attending or not attending. The three counts sum to the number
-- of guests and are recounted on every save.
ALTER TABLE invitations RENAME COLUMN attending TO attending_count;
ALTER TABLE invitations ADD COLUMN not_attending_count INTEGER NOT NULL DEFAULT 0 CHECK (not_attending_count >= 0);
ALTER TABLE invitations ADD COLUMN pending_count INTEGER NOT NULL DEFAULT 0 CHECK (pending_count >= 0);

-- Backfill. A guest without an "attending" flag was saved before the flag
-- existed and counts as attending, matching how the app reads them.
UPDATE invitations SET
	attending_count = CASE WHEN responded_at IS NULL THEN 0 ELSE (
		SELECT count(*) FROM json_each(invitations.guests)
		WHERE coalesce(json_extract(value, '$.attending'), 1) = 1
	) END,
	not_attending_count = CASE WHEN responded_at IS NULL THEN 0 ELSE (
		SELECT count(*) FROM json_each(invitations.guests)
		WHERE coalesce(json_extract(value, '$.attending'), 1) = 0
	) END,
	pending_count = CASE WHEN responded_at IS NULL THEN json_array_length(guests) ELSE 0 END;
