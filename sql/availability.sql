BEGIN;
ALTER TABLE spk_corrective ADD COLUMN IF NOT EXISTS stop_at timestamptz, ADD COLUMN IF NOT EXISTS ready_at timestamptz;
CREATE TABLE IF NOT EXISTS availability_tracking (singleton boolean PRIMARY KEY CHECK (singleton), started_at timestamptz NOT NULL DEFAULT now());
INSERT INTO availability_tracking (singleton) VALUES (TRUE) ON CONFLICT DO NOTHING;
COMMIT;
