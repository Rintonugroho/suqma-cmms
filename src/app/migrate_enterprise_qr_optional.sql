-- ============================================================================
-- SUQMA CMMS — Optional Additive Migration for Enterprise QR & PdM Expansion
-- STATUS: READY FOR REVIEW ONLY (DO NOT EXECUTE ON PRODUCTION WITHOUT APPROVAL)
-- ============================================================================
-- Catatan:
-- Seluruh fitur inti Phase 1–13 berjalan langsung di atas tabel Neon existing
-- tanpa memerlukan migrasi ini. File ini disiapkan secara aman & additive bila
-- manajemen ingin mengaktifkan:
--   1. Metadata manufaktur aset (manufacturer, model, serial_number, criticality)
--   2. Repositori Dokumen Teknis (Manual & Wiring Diagram per equipment)
--   3. Master Titik Inspeksi PdM & batas threshold terverifikasi manual mesin
--   4. Log stempel waktu verifikasi QR saat eksekusi PM
-- ============================================================================

BEGIN;

-- 1. Metadata teknis opsional per equipment (1 baris per kode_equipment)
CREATE TABLE IF NOT EXISTS equipment_technical_specs (
  kode_equipment VARCHAR(60) PRIMARY KEY,
  manufacturer VARCHAR(120),
  model VARCHAR(120),
  serial_number VARCHAR(120),
  criticality VARCHAR(20) DEFAULT 'MEDIUM',
  photo_url TEXT,
  updated_by VARCHAR(100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Repositori dokumen teknis (Operation Manual, Wiring Diagram, Datasheet)
CREATE TABLE IF NOT EXISTS equipment_documents (
  id_doc SERIAL PRIMARY KEY,
  kode_equipment VARCHAR(60) NOT NULL,
  doc_type VARCHAR(40) NOT NULL, -- MANUAL | WIRING | DATASHEET | SOP
  title VARCHAR(180) NOT NULL,
  file_url TEXT NOT NULL,
  version_label VARCHAR(30),
  uploaded_by VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_equipment_documents_kode
  ON equipment_documents (kode_equipment);

-- 3. Titik pengukuran PdM dengan batas threshold resmi (diisi dari manual / approval)
CREATE TABLE IF NOT EXISTS pdm_inspection_points (
  point_code VARCHAR(80) PRIMARY KEY,
  kode_equipment VARCHAR(60) NOT NULL,
  point_name VARCHAR(120) NOT NULL,
  parameter_name VARCHAR(60) NOT NULL, -- Temperature | Vibration | Current | Voltage | Pressure | Oil
  unit VARCHAR(20) NOT NULL,
  warning_min NUMERIC(12, 3),
  warning_max NUMERIC(12, 3),
  critical_min NUMERIC(12, 3),
  critical_max NUMERIC(12, 3),
  threshold_source VARCHAR(150),
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pdm_points_kode
  ON pdm_inspection_points (kode_equipment);

CREATE TABLE IF NOT EXISTS pdm_measurements (
  id_measurement BIGSERIAL PRIMARY KEY,
  point_code VARCHAR(80) NOT NULL REFERENCES pdm_inspection_points(point_code) ON DELETE RESTRICT,
  measured_value NUMERIC(12, 3) NOT NULL,
  status_flag VARCHAR(20) NOT NULL DEFAULT 'NORMAL', -- NORMAL | WARNING | CRITICAL
  note TEXT,
  follow_up_no_spk INT,
  measured_by VARCHAR(100) NOT NULL,
  scanned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pdm_measurements_point_time
  ON pdm_measurements (point_code, created_at DESC);

-- 4. Log verifikasi scan QR pada Preventive Maintenance (audit trail non-destruktif)
CREATE TABLE IF NOT EXISTS pm_qr_scan_logs (
  id_scan BIGSERIAL PRIMARY KEY,
  id_jadwal INT,
  kode_equipment VARCHAR(60) NOT NULL,
  technician_id INT NOT NULL,
  technician_name VARCHAR(100) NOT NULL,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pm_qr_scan_logs_eq
  ON pm_qr_scan_logs (kode_equipment, scanned_at DESC);

COMMIT;

-- ============================================================================
-- ROLLBACK PLAN (Jalankan hanya jika ingin membatalkan seluruh tabel opsional)
-- ============================================================================
-- BEGIN;
-- DROP TABLE IF EXISTS pm_qr_scan_logs;
-- DROP TABLE IF EXISTS pdm_measurements;
-- DROP TABLE IF EXISTS pdm_inspection_points;
-- DROP TABLE IF EXISTS equipment_documents;
-- DROP TABLE IF EXISTS equipment_technical_specs;
-- COMMIT;
