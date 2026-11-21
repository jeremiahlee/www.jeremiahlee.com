-- Events: one row per event. `id` is a ULID; `slug` is the public handle used in URLs.
CREATE TABLE events (
	id TEXT PRIMARY KEY NOT NULL,
	slug TEXT NOT NULL UNIQUE,
	title TEXT NOT NULL,
	date_start TEXT NOT NULL, -- ISO 8601 with UTC offset, as entered
	date_end TEXT NOT NULL, -- ISO 8601 with UTC offset, as entered
	location TEXT,
	notes TEXT,
	playlist_link TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Invitations: one row per invitation link. `id` is a 6-character Nano ID and is
-- the guest's only credential. Guests are embedded as a JSON array.
CREATE TABLE invitations (
	id TEXT PRIMARY KEY NOT NULL,
	event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
	attending INTEGER CHECK (attending IN (0, 1)), -- NULL until the guest responds
	comment TEXT,
	guests TEXT NOT NULL CHECK (json_valid(guests) AND json_array_length(guests) >= 1),
	max_guests INTEGER NOT NULL DEFAULT 2 CHECK (max_guests >= 1),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX invitations_event_id ON invitations (event_id);
