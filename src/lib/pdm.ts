export type PdmEvalStatus = 'NORMAL' | 'WARNING' | 'NG' | 'INFO' | 'BELUM_DIEVALUASI' | 'NA';

export interface PdmThresholdConfig {
  aturan_eval?: string | null;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  satuan_ukur?: string | null;
}

export interface PmMeasurementPoint {
  id_point?: number;
  kode_task: string;
  point_key: string;
  point_label: string;
  group_label?: string | null;
  unit: string;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  aturan_eval?: string | null;
  is_primary: boolean;
  is_required: boolean;
  allow_na: boolean;
  sort_order: number;
}

export interface PmMeasurementRecord {
  point_key: string;
  point_label: string;
  group_label?: string | null;
  nilai_aktual: number | null;
  satuan: string;
  is_na: boolean;
  na_reason?: string | null;
  hasil_eval: PdmEvalStatus;
  measured_at?: string | null;
  measured_by?: string | null;
}

export interface PmMeasurementDraft {
  value: string;
  is_na: boolean;
  na_reason: string;
}

function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function hasApprovedThreshold(cfg: PdmThresholdConfig): boolean {
  return (
    toNum(cfg.batas_min) !== null ||
    toNum(cfg.batas_warning) !== null ||
    toNum(cfg.batas_max) !== null
  );
}

export function evaluatePdmValue(value: number, cfg: PdmThresholdConfig): PdmEvalStatus {
  const mode = String(cfg.aturan_eval || 'MAX_ONLY').toUpperCase();
  if (mode === 'INFO_ONLY') {
    return 'INFO';
  }

  const minVal = toNum(cfg.batas_min);
  const warnVal = toNum(cfg.batas_warning);
  const maxVal = toNum(cfg.batas_max);

  if (minVal === null && warnVal === null && maxVal === null) {
    return 'BELUM_DIEVALUASI';
  }

  if (mode === 'MIN_ONLY') {
    if (minVal !== null && value < minVal) return 'NG';
    if (warnVal !== null && value < warnVal) return 'WARNING';
    return 'NORMAL';
  }

  if (mode === 'RANGE') {
    if ((minVal !== null && value < minVal) || (maxVal !== null && value > maxVal)) {
      return 'NG';
    }
    return 'NORMAL';
  }

  if (maxVal !== null && value > maxVal) return 'NG';
  if (warnVal !== null && value > warnVal) return 'WARNING';
  return 'NORMAL';
}

export function formatThresholdLabel(cfg: PdmThresholdConfig): string {
  const mode = String(cfg.aturan_eval || 'MAX_ONLY').toUpperCase();
  if (mode === 'INFO_ONLY') {
    return 'Konteks operasi (tanpa batas alarm)';
  }

  const unit = cfg.satuan_ukur ? ` ${cfg.satuan_ukur}` : '';
  const minVal = toNum(cfg.batas_min);
  const warnVal = toNum(cfg.batas_warning);
  const maxVal = toNum(cfg.batas_max);

  if (minVal === null && warnVal === null && maxVal === null) {
    return 'Batas belum ditetapkan (Belum dievaluasi)';
  }

  if (mode === 'RANGE' && minVal !== null && maxVal !== null) {
    return `Normal: ${minVal} – ${maxVal}${unit}`;
  }
  if (mode === 'MIN_ONLY') {
    const parts: string[] = [];
    if (warnVal !== null) parts.push(`Normal ≥ ${warnVal}${unit}`);
    if (minVal !== null) parts.push(`NG < ${minVal}${unit}`);
    return parts.join(' | ');
  }
  const parts: string[] = [];
  if (warnVal !== null) parts.push(`Warn > ${warnVal}${unit}`);
  if (maxVal !== null) parts.push(`NG > ${maxVal}${unit}`);
  return parts.join(' | ');
}

export function formatEvalLabel(status: string | null | undefined): string {
  switch (String(status || '').toUpperCase()) {
    case 'NORMAL':
      return 'Normal';
    case 'WARNING':
      return 'Warning';
    case 'NG':
      return 'NG';
    case 'INFO':
      return 'Tercatat';
    case 'NA':
      return 'N/A';
    case 'BELUM_DIEVALUASI':
      return 'Belum dievaluasi';
    default:
      return status || '—';
  }
}
