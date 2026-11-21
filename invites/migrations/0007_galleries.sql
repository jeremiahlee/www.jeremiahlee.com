-- Media galleries. An event has any number of galleries; guests upload photos
-- and videos to them. File bytes are stored in R2 (the MEDIA binding); these
-- tables hold what the app needs to list, show, and clean them up.

-- Guests get a permanent ID so their uploads stay with them when they are
-- renamed or reordered. 10 lowercase hex characters, like the app generates.
UPDATE invitations SET guests = (
	SELECT json_group_array(json(guest))
	FROM (
		SELECT CASE
			WHEN json_type(value, '$.id') = 'text' THEN value
			ELSE json_set(value, '$.id', lower(hex(randomblob(5))))
		END AS guest
		FROM json_each(invitations.guests)
		ORDER BY key
	)
);

-- `visibility`:
--   'invitation': guests see only the uploads of guests on their own invitation
--   'event':      guests see the uploads of every guest at the event
CREATE TABLE galleries (
	id TEXT PRIMARY KEY NOT NULL, -- ULID
	event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	description TEXT,
	visibility TEXT NOT NULL DEFAULT 'invitation' CHECK (visibility IN ('invitation', 'event')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX galleries_event_id ON galleries (event_id);

-- One row per uploaded file. `guest_id` is the `id` of a guest in the
-- invitation's guests JSON. While a file is uploading, `upload_id` holds the R2
-- multipart upload ID and `completed_at` is NULL; only completed files are shown.
CREATE TABLE media (
	id TEXT PRIMARY KEY NOT NULL, -- ULID
	gallery_id TEXT NOT NULL REFERENCES galleries (id) ON DELETE CASCADE,
	invitation_id TEXT NOT NULL REFERENCES invitations (id) ON DELETE CASCADE,
	guest_id TEXT NOT NULL,
	file_name TEXT NOT NULL,
	content_type TEXT NOT NULL,
	size INTEGER NOT NULL CHECK (size > 0),
	has_thumbnail INTEGER NOT NULL DEFAULT 0 CHECK (has_thumbnail IN (0, 1)),
	upload_id TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	completed_at TEXT
);

CREATE INDEX media_gallery_id ON media (gallery_id);
CREATE INDEX media_invitation_id ON media (invitation_id);
