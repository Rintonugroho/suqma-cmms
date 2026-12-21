-- ============================================================================
-- SUQMA CMMS — Additive Schema Expansion for Work Order Analytics Precision
-- Non-destructive: hanya menambahkan kolom & tabel baru, tanpa mengubah/menghapus
-- data historis existing dan tanpa mengisi estimasi waktu palsu.
-- ============================================================================

BEGIN;

-- 1. Tambah kolom resmi closed_at, failure_category, dan root_cause pada spk_corrective
ALTER TABLE spk_corrective
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_category VARCHAR(80),
  ADD COLUMN IF NOT EXISTS root_cause TEXT;

-- Index pendukung kueri analitik closed_at & repeat breakdown
CREATE INDEX IF NOT EXISTS idx_spk_corrective_closed_at
  ON spk_corrective (closed_at)
  WHERE closed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_spk_corrective_failure_cat
  ON spk_corrective (equipment, sub_equipment, failure_category)
  WHERE failure_category IS NOT NULL;

-- 2. Tabel riwayat transisi status SPK (untuk Historical Backlog & Waiting Part Time)
CREATE TABLE IF NOT EXISTS spk_status_history (
  id BIGSERIAL PRIMARY KEY,
  id_spk INTEGER NOT NULL REFERENCES spk_corrective(id_spk) ON DELETE CASCADE,
  from_status VARCHAR(30),
  to_status VARCHAR(30) NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_by VARCHAR(100),
  note TEXT
);

CREATE INDEX IF NOT EXISTS idx_spk_status_history_spk_time
  ON spk_status_history (id_spk, changed_at ASC);

CREATE INDEX IF NOT EXISTS idx_spk_status_history_changed_at
  ON spk_status_history (changed_at DESC);

COMMIT;

-- ============================================================================
-- ROLLBACK PLAN (Jalankan hanya jika ingin membatalkan ekspansi skema ini)
-- ============================================================================
-- BEGIN;
-- DROP TABLE IF EXISTS spk_status_history;
-- DROP INDEX IF EXISTS idx_spk_corrective_failure_cat;
-- DROP INDEX IF EXISTS idx_spk_corrective_closed_at;
-- ALTER TABLE spk_corrective
--   DROP COLUMN IF EXISTS root_cause,
--   DROP COLUMN IF EXISTS failure_category,
--   DROP COLUMN IF EXISTS closed_at;
-- COMMIT;
