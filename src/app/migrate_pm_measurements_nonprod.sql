-- ============================================================================
-- MIGRASI NONPRODUKSI: MULTI-POINT PM MEASUREMENTS
-- Aman dijalankan berulang kali (IF NOT EXISTS & ON CONFLICT DO NOTHING)
-- ============================================================================

CREATE TABLE IF NOT EXISTS pm_measurement_points (
  id_point BIGSERIAL PRIMARY KEY,
  kode_task VARCHAR(60) NOT NULL REFERENCES master_task_list(kode_task) ON DELETE CASCADE,
  point_key VARCHAR(60) NOT NULL,
  point_label VARCHAR(120) NOT NULL,
  group_label VARCHAR(80),
  unit VARCHAR(20) NOT NULL,
  batas_min NUMERIC,
  batas_warning NUMERIC,
  batas_max NUMERIC,
  aturan_eval VARCHAR(20) NOT NULL DEFAULT 'MAX_ONLY',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  allow_na BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kode_task, point_key)
);

CREATE INDEX IF NOT EXISTS idx_pm_mp_task ON pm_measurement_points(kode_task, sort_order);

CREATE TABLE IF NOT EXISTS jadwal_pm_measurements (
  id_measurement BIGSERIAL PRIMARY KEY,
  id_jadwal BIGINT NOT NULL REFERENCES jadwal_pm(id_jadwal) ON DELETE CASCADE,
  kode_task VARCHAR(60) NOT NULL,
  point_key VARCHAR(60) NOT NULL,
  point_label VARCHAR(120) NOT NULL,
  group_label VARCHAR(80),
  nilai_aktual NUMERIC,
  satuan VARCHAR(20) NOT NULL,
  is_na BOOLEAN NOT NULL DEFAULT FALSE,
  na_reason TEXT,
  hasil_eval VARCHAR(30) NOT NULL DEFAULT 'BELUM_DIEVALUASI',
  measured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  measured_by VARCHAR(80),
  UNIQUE (id_jadwal, point_key)
);

CREATE INDEX IF NOT EXISTS idx_jpm_meas_jadwal ON jadwal_pm_measurements(id_jadwal);
CREATE INDEX IF NOT EXISTS idx_jpm_meas_task_point ON jadwal_pm_measurements(kode_task, point_key, measured_at DESC);
