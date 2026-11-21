-- Spotify embed code (the <iframe> from Share → Embed) for the playlist section
-- of the guest response page. The page renders its own iframe from its URL.
ALTER TABLE events ADD COLUMN spotify_embed_code TEXT;
