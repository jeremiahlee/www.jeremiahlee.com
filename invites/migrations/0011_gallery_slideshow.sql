-- Public slide shows of a gallery at /invites/{event slug}/galleries/{gallery slug}/.
--   slug:             the gallery's handle in that URL, unique within its event
--   photo_seconds:    how long each photo shows before dissolving to the next
--   slideshow_public: 1 when anyone with the link may watch; 0 (default) hides it
ALTER TABLE galleries ADD COLUMN slug TEXT;
ALTER TABLE galleries ADD COLUMN photo_seconds INTEGER NOT NULL DEFAULT 8 CHECK (photo_seconds BETWEEN 3 AND 120);
ALTER TABLE galleries ADD COLUMN slideshow_public INTEGER NOT NULL DEFAULT 0 CHECK (slideshow_public IN (0, 1));

-- Give existing galleries a slug made from their name: lowercase, with spaces
-- and common punctuation turned into single hyphens.
UPDATE galleries SET slug = substr(trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(lower(trim(name)), ' ', '-'), '_', '-'), '.', '-'), ',', '-'), '!', '-'), '?', '-'), ':', '-'), ';', '-'), '/', '-'), '&', '-'), '(', '-'), ')', '-'), '''', '-'), '"', '-'), '’', '-'), '‘', '-'), '“', '-'), '”', '-'), '–', '-'), '—', '-'), '#', '-'), '+', '-'), '--', '-'), '--', '-'), '--', '-'), '--', '-'), '-'), 1, 100);

-- Names with other characters (accents, emoji, …) get a generic slug instead.
UPDATE galleries SET slug = 'gallery-' || lower(substr(id, -6))
WHERE slug = '' OR slug GLOB '*[^a-z0-9-]*' OR slug GLOB '*--*' OR slug GLOB '-*' OR slug GLOB '*-';

-- Two galleries of one event with the same name: the later one gets a suffix.
UPDATE galleries SET slug = substr(slug, 1, 93) || '-' || lower(substr(id, -6))
WHERE EXISTS (
	SELECT 1 FROM galleries AS earlier
	WHERE earlier.event_id = galleries.event_id AND earlier.slug = galleries.slug AND earlier.id < galleries.id
);

CREATE UNIQUE INDEX galleries_event_slug ON galleries (event_id, slug);
