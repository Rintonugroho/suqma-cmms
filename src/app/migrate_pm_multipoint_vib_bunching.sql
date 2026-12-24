-- ============================================================================
-- MIGRASI PM MULTI-POINT:
-- 1. Perbaikan 2 parameter ukur Cooling Tower (SMP-CTA-EPA-T-01 & SMP-CTB-MCT-3B-01)
-- 2. Bunching 1-3 Harian (HMI): Actual RPM + Suhu Bearing CH1, CH2, CH3, CH4
-- 3. Vibrasi & Suhu Bearing Harian (-H-02) di Seluruh 49 Unit Mesin Berputar:
--    Actual RPM + DE (V, H, A, Suhu) + NDE (V, H, A, Suhu)
-- 4. Sinkronisasi 9 titik ukur pada task vibrasi Semester / 3 Bulanan existing
-- Non-destruktif & Idempotent (aman dijalankan ulang).
-- ============================================================================

-- BAGIAN 1: Perbaiki 2 bug parameter Cooling Tower pada master_task_list
UPDATE master_task_list
SET parameter_ukur = 'Selisih Suhu (Delta T)',
    satuan_ukur = '°C',
    batas_min = NULL,
    batas_warning = 10,
    batas_max = 15,
    aturan_eval = 'MAX_ONLY'
WHERE kode_task = 'SMP-CTA-EPA-T-01';

UPDATE master_task_list
SET parameter_ukur = 'Vibrasi Motor/Pompa',
    satuan_ukur = 'mm/s',
    batas_min = NULL,
    batas_warning = 2.8,
    batas_max = 4.5,
    aturan_eval = 'MAX_ONLY'
WHERE kode_task = 'SMP-CTB-MCT-3B-01';

-- BAGIAN 2: Multi-point Bunching 1, 2, 3 Harian (Actual RPM + CH1-CH4)
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  t.kode_task,
  p.point_key,
  p.point_label,
  p.group_label,
  p.unit,
  p.batas_min,
  p.batas_warning,
  p.batas_max,
  p.aturan_eval,
  p.is_primary,
  TRUE,
  TRUE,
  p.sort_order
FROM master_task_list t
CROSS JOIN (
  VALUES
    ('ACTUAL_RPM', 'Actual RPM',                 'Kondisi Operasi (HMI)',   'RPM', NULL::numeric, NULL::numeric, NULL::numeric, 'INFO_ONLY', FALSE, 10),
    ('TEMP_CH1',   'CH1 · Left Bearing (Left)',  'Suhu Main Bearing (HMI)', '°C',  NULL::numeric, 80::numeric,   90::numeric,   'MAX_ONLY',  TRUE,  20),
    ('TEMP_CH2',   'CH2 · Left Bearing (Right)', 'Suhu Main Bearing (HMI)', '°C',  NULL::numeric, 80::numeric,   90::numeric,   'MAX_ONLY',  TRUE,  30),
    ('TEMP_CH3',   'CH3 · Right Bearing (Left)', 'Suhu Main Bearing (HMI)', '°C',  NULL::numeric, 80::numeric,   90::numeric,   'MAX_ONLY',  TRUE,  40),
    ('TEMP_CH4',   'CH4 · Right Bearing (Right)','Suhu Main Bearing (HMI)', '°C',  NULL::numeric, 80::numeric,   90::numeric,   'MAX_ONLY',  TRUE,  50)
) AS p(point_key, point_label, group_label, unit, batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order)
WHERE t.kode_task IN ('SMP-BCA-DTB-H-01', 'SMP-BCB-DTB-H-01', 'SMP-BCC-DTB-H-01')
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label   = EXCLUDED.point_label,
  group_label   = EXCLUDED.group_label,
  unit          = EXCLUDED.unit,
  batas_min     = EXCLUDED.batas_min,
  batas_warning = EXCLUDED.batas_warning,
  batas_max     = EXCLUDED.batas_max,
  aturan_eval   = EXCLUDED.aturan_eval,
  is_primary    = EXCLUDED.is_primary,
  is_required   = EXCLUDED.is_required,
  allow_na      = EXCLUDED.allow_na,
  sort_order    = EXCLUDED.sort_order;

-- BAGIAN 3: Tambah Task Harian Vibrasi & Suhu Bearing (-H-02) ke master_task_list (49 unit)
WITH vib_targets(kode_sub_equipment, vib_warn, vib_max, temp_warn, temp_max) AS (
  VALUES
    -- Extrusion & Sheathing (11)
    ('SMP-EXA-ME1', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-EXA-EXT', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-EXB-ME1', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-EXC-EXT', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-EXC-HEX', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TEX-1ME', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TEX-2ME', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TEX-MEX', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TEX-SST', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TEX-WCS', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-SHT-NEX', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    -- Drawing & Stranding (20)
    ('SMP-RBA-MRB', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RBB-MRB', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-BCA-DTB', 4.5::numeric, 7.1::numeric, 80::numeric, 90::numeric),
    ('SMP-BCB-DTB', 4.5::numeric, 7.1::numeric, 80::numeric, 90::numeric),
    ('SMP-BCC-DTB', 4.5::numeric, 7.1::numeric, 80::numeric, 90::numeric),
    ('SMP-FBC-UNT', 2.8::numeric, 4.5::numeric, 70::numeric, 75::numeric),
    ('SMP-TBA-TCX', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-TBB-TCX', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGA-CAG', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGA-C12', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGA-C18', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGA-C24', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGB-1CA', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGB-18C', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGB-2CA', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-RGB-MMR', 4.5::numeric, 7.1::numeric, 65::numeric, 75::numeric),
    ('SMP-BWA-1BB', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-BWB-3BB', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-DRT-RTU', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    ('SMP-ARM-8CA', 4.5::numeric, 7.1::numeric, 75::numeric, 85::numeric),
    -- Coiling, Rewinding & Mixing (8)
    ('SMP-CLA-CAC', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CLB-CAC', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-TPA-PTU', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-TPB-PTU', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-PNL-PCT', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-RWA-HAX', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-RWB-HBX', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-MIX-MIX', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    -- Utility Berputar (10)
    ('SMP-CTA-MPC', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CTA-MC2', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CTA-MR1', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CTA-MR2', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CTA-MS1', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CTA-MS2', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CPA-MKM', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-CPB-MKM', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-PBA-PBO', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric),
    ('SMP-PBA-PB2', 2.8::numeric, 4.5::numeric, 65::numeric, 75::numeric)
),
base_meta AS (
  SELECT DISTINCT ON (t.kode_sub_equipment)
    t.kode_sub_equipment,
    t.kode_3_huruf,
    t.kode_equipment,
    t.equipment,
    t.sub_equipment,
    t.pelaksana_usulan
  FROM master_task_list t
  INNER JOIN vib_targets v ON v.kode_sub_equipment = t.kode_sub_equipment
  ORDER BY t.kode_sub_equipment, (CASE WHEN LOWER(t.frekuensi) = 'harian' THEN 0 ELSE 1 END), t.kode_task
)
INSERT INTO master_task_list (
  kode_task, kode_paket, kode_3_huruf, kode_equipment, equipment,
  kode_sub_equipment, sub_equipment, frekuensi, pekerjaan_pm,
  metode_pemeriksaan, kriteria_standar, kondisi_mesin, pelaksana_usulan,
  durasi_estimasi_menit, status_verifikasi, rujukan_kriteria,
  downtime_estimasi_menit, jumlah_personel, is_predictive,
  parameter_ukur, satuan_ukur, batas_min, batas_warning, batas_max, aturan_eval
)
SELECT
  b.kode_sub_equipment || '-H-02' AS kode_task,
  b.kode_sub_equipment || '-H'    AS kode_paket,
  b.kode_3_huruf,
  b.kode_equipment,
  b.equipment,
  b.kode_sub_equipment,
  b.sub_equipment,
  'Harian' AS frekuensi,
  'Ukur vibrasi motor/bearing DE & NDE (posisi V, H, A), suhu bearing DE & NDE, serta catat Actual RPM pada kondisi operasi stabil (' || b.sub_equipment || ')' AS pekerjaan_pm,
  'Vibration Meter (Velocity RMS mm/s) & Termometer IR dari titik akses aman sesuai IK; baca Actual RPM di HMI/Tachometer' AS metode_pemeriksaan,
  'Vibrasi DE/NDE (V, H, A) ≤ ' || v.vib_warn || ' mm/s (NG > ' || v.vib_max || ' mm/s); Suhu bearing DE/NDE ≤ ' || v.temp_warn || ' °C (NG > ' || v.temp_max || ' °C); catat Actual RPM sebagai konteks beban' AS kriteria_standar,
  'Running / pengukuran dari titik akses aman sesuai IK' AS kondisi_mesin,
  b.pelaksana_usulan,
  5 AS durasi_estimasi_menit,
  'Terverifikasi (Standar ISO 20816-3)' AS status_verifikasi,
  'ISO 10816-3 / ISO 20816-3 (DE & NDE: V, H, A + Suhu + RPM)' AS rujukan_kriteria,
  0 AS downtime_estimasi_menit,
  1 AS jumlah_personel,
  TRUE AS is_predictive,
  'Vibrasi Motor & Bearing (DE/NDE)' AS parameter_ukur,
  'mm/s' AS satuan_ukur,
  NULL::numeric AS batas_min,
  v.vib_warn AS batas_warning,
  v.vib_max AS batas_max,
  'MAX_ONLY' AS aturan_eval
FROM base_meta b
JOIN vib_targets v ON v.kode_sub_equipment = b.kode_sub_equipment
ON CONFLICT (kode_task) DO UPDATE SET
  pekerjaan_pm       = EXCLUDED.pekerjaan_pm,
  metode_pemeriksaan = EXCLUDED.metode_pemeriksaan,
  kriteria_standar   = EXCLUDED.kriteria_standar,
  kondisi_mesin      = EXCLUDED.kondisi_mesin,
  is_predictive      = TRUE,
  parameter_ukur     = EXCLUDED.parameter_ukur,
  satuan_ukur        = EXCLUDED.satuan_ukur,
  batas_warning      = EXCLUDED.batas_warning,
  batas_max          = EXCLUDED.batas_max,
  aturan_eval        = EXCLUDED.aturan_eval;

-- BAGIAN 4: Daftarkan 9 titik ukur ke pm_measurement_points (49 harian -H-02 + 29 Semester/3B)
WITH vib_task_limits AS (
  SELECT
    t.kode_task,
    COALESCE(t.batas_warning, 4.5)::numeric AS vib_warn,
    COALESCE(t.batas_max, 7.1)::numeric     AS vib_max,
    CASE
      WHEN t.kode_equipment IN ('SMP-BCA', 'SMP-BCB', 'SMP-BCC') THEN 80::numeric
      WHEN t.kode_equipment = 'SMP-FBC' THEN 70::numeric
      WHEN COALESCE(t.batas_warning, 4.5) <= 2.8 OR t.kode_sub_equipment = 'SMP-RGB-MMR' THEN 65::numeric
      ELSE 75::numeric
    END AS temp_warn,
    CASE
      WHEN t.kode_equipment IN ('SMP-BCA', 'SMP-BCB', 'SMP-BCC') THEN 90::numeric
      WHEN t.kode_equipment = 'SMP-FBC' THEN 75::numeric
      WHEN COALESCE(t.batas_warning, 4.5) <= 2.8 OR t.kode_sub_equipment = 'SMP-RGB-MMR' THEN 75::numeric
      ELSE 85::numeric
    END AS temp_max
  FROM master_task_list t
  WHERE t.kode_task LIKE '%-H-02'
    AND t.parameter_ukur = 'Vibrasi Motor & Bearing (DE/NDE)'

  UNION ALL

  SELECT
    t.kode_task,
    COALESCE(t.batas_warning, 4.5)::numeric AS vib_warn,
    COALESCE(t.batas_max, 7.1)::numeric     AS vib_max,
    CASE
      WHEN t.kode_equipment IN ('SMP-BCA', 'SMP-BCB', 'SMP-BCC') THEN 80::numeric
      WHEN t.kode_equipment = 'SMP-FBC' THEN 70::numeric
      WHEN COALESCE(t.batas_warning, 4.5) <= 2.8 OR t.kode_sub_equipment = 'SMP-RGB-MMR' THEN 65::numeric
      ELSE 75::numeric
    END AS temp_warn,
    CASE
      WHEN t.kode_equipment IN ('SMP-BCA', 'SMP-BCB', 'SMP-BCC') THEN 90::numeric
      WHEN t.kode_equipment = 'SMP-FBC' THEN 75::numeric
      WHEN COALESCE(t.batas_warning, 4.5) <= 2.8 OR t.kode_sub_equipment = 'SMP-RGB-MMR' THEN 75::numeric
      ELSE 85::numeric
    END AS temp_max
  FROM master_task_list t
  WHERE t.kode_task IN (
    'SMP-BCA-DTB-S-01', 'SMP-BCB-DTB-S-01', 'SMP-BCC-DTB-S-01',
    'SMP-FBC-UNT-S-01', 'SMP-BWA-1BB-S-01', 'SMP-BWB-3BB-S-01',
    'SMP-TBA-TCX-S-01', 'SMP-TBB-TCX-S-01',
    'SMP-RGA-CAG-S-01', 'SMP-RGA-C12-S-01', 'SMP-RGA-C18-S-01', 'SMP-RGA-C24-S-01',
    'SMP-RGB-1CA-S-01', 'SMP-RGB-18C-S-01', 'SMP-RGB-2CA-S-01', 'SMP-RGB-MMR-S-01',
    'SMP-TEX-SST-S-01', 'SMP-TEX-WCS-S-01', 'SMP-ARM-8CA-S-01', 'SMP-MIX-MIX-S-01',
    'SMP-CTA-MPC-3B-01', 'SMP-CTA-MC2-3B-01', 'SMP-CTA-MR1-3B-01',
    'SMP-CTA-MR2-3B-01', 'SMP-CTA-MS1-3B-01', 'SMP-CTA-MS2-3B-01',
    'SMP-CTB-MCT-3B-01', 'SMP-PBA-PBO-3B-01', 'SMP-PBA-PB2-3B-01'
  )
)
INSERT INTO pm_measurement_points (
  kode_task, point_key, point_label, group_label, unit,
  batas_min, batas_warning, batas_max, aturan_eval,
  is_primary, is_required, allow_na, sort_order
)
SELECT
  v.kode_task,
  p.point_key,
  p.point_label,
  p.group_label,
  p.unit,
  NULL::numeric AS batas_min,
  CASE p.limit_kind WHEN 'VIB' THEN v.vib_warn WHEN 'TEMP' THEN v.temp_warn ELSE NULL::numeric END,
  CASE p.limit_kind WHEN 'VIB' THEN v.vib_max  WHEN 'TEMP' THEN v.temp_max  ELSE NULL::numeric END,
  p.aturan_eval,
  p.is_primary,
  TRUE AS is_required,
  TRUE AS allow_na,
  p.sort_order
FROM vib_task_limits v
CROSS JOIN (
  VALUES
    ('ACTUAL_RPM', 'Actual RPM',           'Kondisi Operasi',     'RPM',  'NONE', 'INFO_ONLY', FALSE, 10),
    ('DE_V',       'DE · Vertical (V)',    'DE (Drive End)',      'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  20),
    ('DE_H',       'DE · Horizontal (H)',  'DE (Drive End)',      'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  30),
    ('DE_A',       'DE · Axial (A)',       'DE (Drive End)',      'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  40),
    ('DE_TEMP',    'DE · Suhu Bearing',    'DE (Drive End)',      '°C',   'TEMP', 'MAX_ONLY',  FALSE, 50),
    ('NDE_V',      'NDE · Vertical (V)',   'NDE (Non-Drive End)', 'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  60),
    ('NDE_H',      'NDE · Horizontal (H)', 'NDE (Non-Drive End)', 'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  70),
    ('NDE_A',      'NDE · Axial (A)',      'NDE (Non-Drive End)', 'mm/s', 'VIB',  'MAX_ONLY',  TRUE,  80),
    ('NDE_TEMP',   'NDE · Suhu Bearing',   'NDE (Non-Drive End)', '°C',   'TEMP', 'MAX_ONLY',  FALSE, 90)
) AS p(point_key, point_label, group_label, unit, limit_kind, aturan_eval, is_primary, sort_order)
ON CONFLICT (kode_task, point_key) DO UPDATE SET
  point_label   = EXCLUDED.point_label,
  group_label   = EXCLUDED.group_label,
  unit          = EXCLUDED.unit,
  batas_min     = EXCLUDED.batas_min,
  batas_warning = EXCLUDED.batas_warning,
  batas_max     = EXCLUDED.batas_max,
  aturan_eval   = EXCLUDED.aturan_eval,
  is_primary    = EXCLUDED.is_primary,
  is_required   = EXCLUDED.is_required,
  allow_na      = EXCLUDED.allow_na,
  sort_order    = EXCLUDED.sort_order;

-- Aktifkan is_predictive pada Pompa Booster 3-Bulanan
UPDATE master_task_list
SET is_predictive = TRUE,
    parameter_ukur = 'Vibrasi Motor/Pompa',
    satuan_ukur = 'mm/s',
    batas_warning = 2.8,
    batas_max = 4.5,
    aturan_eval = 'MAX_ONLY'
WHERE kode_task IN ('SMP-PBA-PBO-3B-01', 'SMP-PBA-PB2-3B-01');

-- BAGIAN 5: Generate jadwal harian (-H-02) ke jadwal_pm mengikuti kalender harian eksisting
WITH daily_cal AS (
  SELECT DISTINCT ON (date) date, week_no, day
  FROM jadwal_pm
  WHERE LOWER(frequency) = 'harian'
  ORDER BY date ASC
),
new_daily_tasks AS (
  SELECT
    t.kode_task,
    t.kode_equipment,
    t.equipment,
    t.kode_sub_equipment,
    t.sub_equipment,
    t.pekerjaan_pm,
    t.kondisi_mesin,
    t.durasi_estimasi_menit,
    t.pelaksana_usulan,
    COALESCE(me.grup_equipment, 'PRODUCTION') AS grup_equipment
  FROM master_task_list t
  LEFT JOIN master_equipment_sub me ON me.kode_sub_equipment = t.kode_sub_equipment
  WHERE t.kode_task LIKE '%-H-02'
    AND t.parameter_ukur = 'Vibrasi Motor & Bearing (DE/NDE)'
)
INSERT INTO jadwal_pm (
  week_no, date, day, grup_equipment, kode_equipment, equipment,
  kode_sub_equipment, sub_equipment, kode_task, maintenance_task,
  frequency, kondisi_mesin, durasi_menit, responsible_party, status
)
SELECT
  c.week_no,
  c.date,
  c.day,
  t.grup_equipment,
  t.kode_equipment,
  t.equipment,
  t.kode_sub_equipment,
  t.sub_equipment,
  t.kode_task,
  t.pekerjaan_pm,
  'Harian',
  t.kondisi_mesin,
  COALESCE(t.durasi_estimasi_menit, 5),
  t.pelaksana_usulan,
  'Open'
FROM new_daily_tasks t
CROSS JOIN daily_cal c
WHERE NOT EXISTS (
  SELECT 1 FROM jadwal_pm j
  WHERE j.kode_task = t.kode_task AND j.date = c.date
);
