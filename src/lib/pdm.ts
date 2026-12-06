export type PdmEvalStatus = 'NORMAL' | 'WARNING' | 'NG';

export interface PdmThresholdConfig {
  aturan_eval?: string | null;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  satuan_ukur?: string | null;
}

function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function evaluatePdmValue(value: number, cfg: PdmThresholdConfig): PdmEvalStatus {
  const mode = String(cfg.aturan_eval || 'MAX_ONLY').toUpperCase();
  const minVal = toNum(cfg.batas_min);
  const warnVal = toNum(cfg.batas_warning);
  const maxVal = toNum(cfg.batas_max);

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

  // Default: MAX_ONLY
  if (maxVal !== null && value > maxVal) return 'NG';
  if (warnVal !== null && value > warnVal) return 'WARNING';
  return 'NORMAL';
}

export function formatThresholdLabel(cfg: PdmThresholdConfig): string {
  const unit = cfg.satuan_ukur ? ` ${cfg.satuan_ukur}` : '';
  const mode = String(cfg.aturan_eval || 'MAX_ONLY').toUpperCase();
  const minVal = toNum(cfg.batas_min);
  const warnVal = toNum(cfg.batas_warning);
  const maxVal = toNum(cfg.batas_max);

  if (mode === 'RANGE' && minVal !== null && maxVal !== null) {
    return `Normal: ${minVal} – ${maxVal}${unit}`;
  }
  if (mode === 'MIN_ONLY') {
    const parts: string[] = [];
    if (warnVal !== null) parts.push(`Normal ≥ ${warnVal}${unit}`);
    if (minVal !== null) parts.push(`NG di bawah ${minVal}${unit}`);
    return parts.join(' | ');
  }
  const parts: string[] = [];
  if (warnVal !== null) parts.push(`Warn di atas ${warnVal}${unit}`);
  if (maxVal !== null) parts.push(`NG di atas ${maxVal}${unit}`);
  return parts.join(' | ');
}
