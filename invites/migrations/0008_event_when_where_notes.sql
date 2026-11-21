-- Optional notes shown under "When" and "Where" on the guest response page.
ALTER TABLE events ADD COLUMN when_notes TEXT;
ALTER TABLE events ADD COLUMN where_notes TEXT;
