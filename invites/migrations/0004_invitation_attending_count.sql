-- invitations.attending changes from a yes/no flag (NULL = no response) to the
-- number of guests marked attending, default 0. responded_at records when the
-- invitee responded, so "no response yet" (NULL) stays distinct from "No" (0).
-- SQLite cannot change a column's type or CHECK constraint, so rebuild the table.

PRAGMA defer_foreign_keys = true;

CREATE TABLE invitations_new (
	id TEXT PRIMARY KEY NOT NULL,
	event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
	attending INTEGER NOT NULL DEFAULT 0 CHECK (attending >= 0),
	responded_at TEXT,
	comment TEXT,
	guests TEXT NOT NULL CHECK (json_valid(guests) AND json_array_length(guests) >= 1),
	max_guests INTEGER NOT NULL DEFAULT 2 CHECK (max_guests >= 1),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO invitations_new (id, event_id, attending, responded_at, comment, guests, max_guests, created_at, updated_at)
SELECT
	id,
	event_id,
	-- Yes: count guests not marked "attending": false (a missing flag meant attending).
	CASE
		WHEN attending = 1 THEN (
			SELECT count(*) FROM json_each(invitations.guests)
			WHERE coalesce(json_extract(value, '$.attending'), 1) = 1
		)
		ELSE 0
	END,
	CASE WHEN attending IS NULL THEN NULL ELSE updated_at END,
	comment,
	guests,
	max_guests,
	created_at,
	updated_at
FROM invitations;

DROP TABLE invitations;
ALTER TABLE invitations_new RENAME TO invitations;
CREATE INDEX invitations_event_id ON invitations (event_id);
