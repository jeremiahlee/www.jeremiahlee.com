-- Each guest's "attending" becomes true (yes), null (maybe), or false (no), and
-- the invitation counts come straight from those: attending_count = yes,
-- pending_count = maybe, not_attending_count = no.
--
-- Rewrite stored guests to match:
--   - Invitations without a response: every guest becomes maybe (null). Their
--     stored false/true was only a form default, not an answer.
--   - Answered invitations: keep true/false; a missing flag (saved before the
--     flag existed) meant attending, so it becomes true.
UPDATE invitations SET guests = (
	SELECT json_group_array(json(guest))
	FROM (
		SELECT json_set(
			value,
			'$.attending',
			CASE
				WHEN invitations.responded_at IS NULL THEN json('null')
				WHEN json_type(value, '$.attending') = 'false' THEN json('false')
				ELSE json('true')
			END
		) AS guest
		FROM json_each(invitations.guests)
		ORDER BY key
	)
);

UPDATE invitations SET
	attending_count = (SELECT count(*) FROM json_each(guests) WHERE json_type(value, '$.attending') = 'true'),
	not_attending_count = (SELECT count(*) FROM json_each(guests) WHERE json_type(value, '$.attending') = 'false'),
	pending_count = (SELECT count(*) FROM json_each(guests) WHERE json_type(value, '$.attending') = 'null');
