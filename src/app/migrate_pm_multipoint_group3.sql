-- ============================================================================
-- MIGRASI PM MULTI-POINT GRUP 3 (11 Task, 26 Titik Ukur — Tanpa Jadwal Baru):
-- 1. Compressor Meiji 1 & 2 (Harian)        : Tekanan Discharge + Suhu Discharge
-- 2. Air Dryer 1 & 2 (Harian)               : Pressure Dew Point + Delta P Filter
-- 3. RBD 1 & 2 (Bulanan)                    : Konsentrasi Emulsi Brix + pH
-- 4. Trafo 1 (Tahunan)                      : Megger HV-LV/HV-G/LV-G + Grounding
-- 5. Fine Bunching (Harian)                 : Actual RPM + Suhu Bearing Rotor/Bow
-- 6. Extruder 100NS Caterpillar (Bulanan)   : Suhu Bearing Pulley Atas & Bawah
-- 7. Pompa Booster Office 1 & 2 (Harian)    : Tekanan Header + Suhu Casing Motor
-- Non-destruktif & Idempotent (aman dijalankan ulang).
-- ============================================================================

-- Aktifkan & selaraskan metadata master_task_list
UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Tekanan & Suhu Discharge',
    satuan_ukur = 'bar',
    batas_min = 7.0,
    batas_warning = NULL,
    batas_max = 10.0,
    aturan_eval = 'RANGE'
WHERE kode_task IN ('SMP-CPA-MKM-H-01', 'SMP-CPB-MKM-H-01');

UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Pressure Dew Point & ΔP Filter',
    satuan_ukur = '°C',
    batas_min = 2.0,
    batas_warning = NULL,
    batas_max = 10.0,
    aturan_eval = 'RANGE'
WHERE kode_task IN ('SMP-DRA-ADW-H-01', 'SMP-DRB-ADQ-H-01');

UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Konsentrasi Emulsi (Brix) & pH',
    satuan_ukur = '%',
    batas_min = 5.0,
    batas_warning = NULL,
    batas_max = 8.0,
    aturan_eval = 'RANGE'
WHERE kode_task IN ('SMP-RBA-ICO-B-02', 'SMP-RBB-ICO-B-02');

UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Suhu Bearing Rotor/Bow',
    satuan_ukur = '°C',
    batas_min = NULL,
    batas_warning = 70.0,
    batas_max = 75.0,
    aturan_eval = 'MAX_ONLY'
WHERE kode_task = 'SMP-FBC-UNT-H-01';

UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Suhu Bearing Pulley Caterpillar',
    satuan_ukur = '°C',
    batas_min = NULL,
    batas_warning = 60.0,
    batas_max = 70.0,
    aturan_eval = 'MAX_ONLY'
WHERE kode_task = 'SMP-EXB-CHS-B-02';

UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Tekanan Header & Suhu Motor',
    satuan_ukur = 'bar',
    batas_min = 2.0,
    batas_warning = NULL,
    batas_max = 3.5,
    aturan_eval = 'RANGE'
WHERE kode_task IN ('SMP-PBA-PBO-H-01', 'SMP-PBA-PB2-H-01');

-- 1. Compressor Meiji 1 & 2 (Harian)
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('DISCHARGE_PRESSURE', 'Tekanan Kerja (Discharge)',   'Parameter Operasi Kompresor', 'bar', 7.0::numeric,  NULL::numeric, 10.0::numeric,  'RANGE',    TRUE,  10),
    ('DISCHARGE_TEMP',     'Suhu Udara Keluar (Discharge)','Parameter Operasi Kompresor','°C',  NULL::numeric, 95.0::numeric, 105.0::numeric, 'MAX_ONLY', FALSE, 20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task IN ('SMP-CPA-MKM-H-01', 'SMP-CPB-MKM-H-01')
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 2. Air Dryer 1 & 2 (Harian)
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('DEW_POINT', 'Pressure Dew Point',           'Parameter Operasi Air Dryer', '°C',  2.0::numeric,  NULL::numeric, 10.0::numeric, 'RANGE',    TRUE,  10),
    ('DP_FILTER', 'Selisih Tekanan (ΔP) Filter',  'Parameter Operasi Air Dryer', 'bar', NULL::numeric, 0.2::numeric,  0.5::numeric,  'MAX_ONLY', FALSE, 20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task IN ('SMP-DRA-ADW-H-01', 'SMP-DRB-ADQ-H-01')
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 3. RBD 1 & 2 Emulsi Drawing (Bulanan)
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('EMULSION_BRIX', 'Konsentrasi Emulsi (Brix)', 'Kualitas Cairan Pendingin', '%',  5.0::numeric, NULL::numeric, 8.0::numeric, 'RANGE', TRUE,  10),
    ('EMULSION_PH',   'pH Cairan Pendingin',       'Kualitas Cairan Pendingin', 'pH', 7.5::numeric, NULL::numeric, 9.0::numeric, 'RANGE', FALSE, 20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task IN ('SMP-RBA-ICO-B-02', 'SMP-RBB-ICO-B-02')
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 4. Trafo 1 (Tahunan) — Megger 3 Jalur + Grounding
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('MEGGER_HV_LV',  'Megger HV – LV',       'Tahanan Isolasi Belitan (Megger)', 'MΩ', 50.0::numeric, 100.0::numeric, NULL::numeric, 'MIN_ONLY', FALSE, 10),
    ('MEGGER_HV_GND', 'Megger HV – Ground',   'Tahanan Isolasi Belitan (Megger)', 'MΩ', 50.0::numeric, 100.0::numeric, NULL::numeric, 'MIN_ONLY', FALSE, 20),
    ('MEGGER_LV_GND', 'Megger LV – Ground',   'Tahanan Isolasi Belitan (Megger)', 'MΩ', 50.0::numeric, 100.0::numeric, NULL::numeric, 'MIN_ONLY', FALSE, 30),
    ('GROUNDING_OHM', 'Resistansi Grounding', 'Sistem Pentanahan (Grounding)',    'Ω',  NULL::numeric, 1.0::numeric,   5.0::numeric,  'MAX_ONLY', TRUE,  40)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task = 'SMP-TRF-TKV-T-02'
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 5. Fine Bunching (Harian) — Actual RPM + Suhu Bearing
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('ACTUAL_RPM',   'Actual RPM',              'Kondisi Operasi (HMI)', 'RPM', NULL::numeric, NULL::numeric, NULL::numeric, 'INFO_ONLY', FALSE, 10),
    ('BEARING_TEMP', 'Suhu Bearing Rotor/Bow',  'Suhu Bearing (HMI)',    '°C',  NULL::numeric, 70.0::numeric, 75.0::numeric, 'MAX_ONLY',  TRUE,  20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task = 'SMP-FBC-UNT-H-01'
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 6. Extruder 100NS Caterpillar High Speed (Bulanan) — Suhu Bearing Pulley Atas & Bawah
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('PULLEY_TEMP_UPPER', 'Suhu Bearing Pulley Atas',  'Suhu Bearing Pulley Caterpillar', '°C', NULL::numeric, 60.0::numeric, 70.0::numeric, 'MAX_ONLY', TRUE, 10),
    ('PULLEY_TEMP_LOWER', 'Suhu Bearing Pulley Bawah', 'Suhu Bearing Pulley Caterpillar', '°C', NULL::numeric, 60.0::numeric, 70.0::numeric, 'MAX_ONLY', TRUE, 20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task = 'SMP-EXB-CHS-B-02'
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;

-- 7. Pompa Booster Office 1 & 2 (Harian) — Tekanan Header + Suhu Casing Motor
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task, p.point_key, p.point_label, p.group_label, p.unit,
  p.batas_min, p.batas_warning, p.batas_max, p.aturan_eval,
  p.is_primary, TRUE, TRUE, p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('HEADER_PRESSURE', 'Tekanan Header (Cut-in/Out)', 'Parameter Operasi Pompa', 'bar', 2.0::numeric,  NULL::numeric, 3.5::numeric,  'RANGE',    TRUE,  10),
    ('MOTOR_TEMP',      'Suhu Casing Motor',           'Parameter Operasi Pompa', '°C',  NULL::numeric, 60.0::numeric, 65.0::numeric, 'MAX_ONLY', FALSE, 20)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task IN ('SMP-PBA-PBO-H-01', 'SMP-PBA-PB2-H-01')
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label = EXCLUDED.point_label, group_label = EXCLUDED.group_label, unit = EXCLUDED.unit,
  batas_min = EXCLUDED.batas_min, batas_warning = EXCLUDED.batas_warning, batas_max = EXCLUDED.batas_max,
  aturan_eval = EXCLUDED.aturan_eval, is_primary = EXCLUDED.is_primary, sort_order = EXCLUDED.sort_order;
