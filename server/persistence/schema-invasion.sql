-- Migration 5: the Invasion career record (operations, waves, units). Existing careers start without one.
ALTER TABLE vb_careers ADD COLUMN IF NOT EXISTS invasion jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(invasion) = 'object');
