-- ============================================================================
-- SUQMA CMMS — Migrasi Modul Laporan Maintenance (Next Improvement per SPK)
-- CATATAN: Jalankan manual setelah persetujuan. Tidak mengubah kolom/data
-- corrective action existing pada tabel spk_corrective.
-- ============================================================================

CREATE TABLE IF NOT EXISTS spk_next_improvements (
  id_spk INTEGER PRIMARY KEY REFERENCES spk_corrective(id_spk) ON DELETE CASCADE,
  next_improvement TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_by_id INTEGER NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_spk_next_improvements_updated_at
  ON spk_next_improvements (updated_at DESC);

-- Audit trail opsional agar setiap revisi Next Improvement tercatat aman dalam transaksi
CREATE TABLE IF NOT EXISTS spk_next_improvement_logs (
  id_log BIGSERIAL PRIMARY KEY,
  id_spk INTEGER NOT NULL REFERENCES spk_corrective(id_spk) ON DELETE CASCADE,
  previous_value TEXT NOT NULL DEFAULT '',
  new_value TEXT NOT NULL DEFAULT '',
  changed_by TEXT NOT NULL,
  changed_by_id INTEGER NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_spk_next_improvement_logs_spk
  ON spk_next_improvement_logs (id_spk, changed_at DESC);

-- ============================================================================
-- ROLLBACK (hanya jika diperlukan):
-- DROP TABLE IF EXISTS spk_next_improvement_logs;
-- DROP TABLE IF EXISTS spk_next_improvements;
-- ============================================================================
