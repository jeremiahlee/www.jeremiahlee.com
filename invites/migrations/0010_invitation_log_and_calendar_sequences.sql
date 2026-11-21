-- History log for each invitation, shown to the admin. One row per entry.
-- `kind` says what happened; `message` is the line the admin reads.
--   'calendarEmailSent':   a guest was emailed the event's calendar file
--   'calendarEmailFailed': emailing a guest the calendar file failed
CREATE TABLE invitation_log (
	id TEXT PRIMARY KEY NOT NULL, -- ULID
	invitation_id TEXT NOT NULL REFERENCES invitations (id) ON DELETE CASCADE,
	guest_id TEXT, -- the `id` of the guest the entry is about, if any
	kind TEXT NOT NULL CHECK (kind IN ('calendarEmailSent', 'calendarEmailFailed')),
	message TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX invitation_log_invitation_id ON invitation_log (invitation_id, created_at);

-- The iCalendar SEQUENCE for the next calendar email to each guest. A guest
-- with no row gets 0. It goes up by one after each email Fastmail accepts, so
-- calendar apps treat a later email as an update of the same event (same UID).
CREATE TABLE calendar_sequences (
	invitation_id TEXT NOT NULL REFERENCES invitations (id) ON DELETE CASCADE,
	guest_id TEXT NOT NULL,
	next_sequence INTEGER NOT NULL DEFAULT 0 CHECK (next_sequence >= 0),
	PRIMARY KEY (invitation_id, guest_id)
);
