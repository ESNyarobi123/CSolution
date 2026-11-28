-- Record who changed a completed sale and when, so the sale can show an
-- "edited" badge. A voided sale stays for audit but is ignored by reporting.
ALTER TABLE sales ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES staff(id);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS edit_count integer NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS voided_at timestamptz;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES staff(id);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS void_reason text NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS sale_voided_lookup ON sales (voided_at) WHERE voided_at IS NOT NULL;
