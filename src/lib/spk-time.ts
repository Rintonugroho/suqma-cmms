const minute = 60_000;
const offset = 7 * 60 * minute;

export function wibInput(value: Date | string | number = Date.now()) {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? new Date(ms + offset).toISOString().slice(0, 16) : '';
}

export function shiftWib(clock: string) {
  const hour = Number(clock.slice(0, 2));
  return hour < 8 ? '3' : hour < 16 ? '1' : '2';
}

export function wibInstant(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(value)) return null;
  const ms = Date.parse(value + '+07:00');
  return Number.isFinite(ms) && wibInput(ms) === value.slice(0, 16) ? new Date(ms).toISOString() : null;
}

export function spanMinutes(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  const diff = Date.parse(end) - Date.parse(start);
  return Number.isFinite(diff) && diff >= 0 ? Math.round(diff / minute) : null;
}

export type SpkClock = { stop_at?: string | Date | null; ready_at?: string | Date | null; kondisi_mesin_saat_lapor?: string | null };

export function downtimeMinutes(row: SpkClock, now = Date.now()) {
  if (!row.stop_at) return row.kondisi_mesin_saat_lapor === 'BREAKDOWN / STOP TOTAL' || row.ready_at ? null : 0;
  const start = new Date(row.stop_at).getTime();
  const end = row.ready_at ? new Date(row.ready_at).getTime() : now;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > now || end < start) return null;
  return Math.round((Math.min(end, now) - start) / minute);
}

export function labelWib(value?: string | null) {
  return value ? wibInput(value).replace('T', ' ') + ' WIB' : '—';
}

export function spkTimeWarnings(row: SpkClock & { start_perbaikan?: string | null; selesai_perbaikan?: string | null; status?: string }, now: number) {
  const warnings: string[] = [];
  if ([row.stop_at, row.ready_at, row.start_perbaikan, row.selesai_perbaikan].some(v => v && new Date(v).getTime() > now)) warnings.push('ada waktu aktual di masa depan');
  if (row.start_perbaikan && row.selesai_perbaikan && Date.parse(row.selesai_perbaikan) <= Date.parse(row.start_perbaikan)) warnings.push('waktu selesai sama dengan atau mendahului mulai perbaikan');
  if (row.kondisi_mesin_saat_lapor === 'BREAKDOWN / STOP TOTAL' && !row.stop_at) warnings.push('jam stop belum tercatat');
  if (row.stop_at && row.status === 'CLOSED' && !row.ready_at) warnings.push('SPK ditutup sebelum jam siap produksi tercatat');
  return warnings.join(', ');
}
