import { shiftWib, wibInstant, spanMinutes } from './spk-time';

export const timeKeys = ['stop_at', 'ready_at', 'start_perbaikan', 'selesai_perbaikan', 'waktu_datang_part', 'selesai_pasang_part'] as const;
type TimeKey = typeof timeKeys[number];
type Stored = Record<string, unknown>;

function asIso(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const s = String(value).trim();
  const hasTz = /(?:Z|[+-]\d\d(?::?\d\d)?)$/i.test(s);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && !hasTz) {
    return wibInstant(s.replace(/(\.\d{3})\d+$/, '$1'));
  }
  if (!/^\d{4}-\d{2}-\d{2}[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d(?::?\d\d)?)$/i.test(s)) return null;
  if (!wibInstant(s.slice(0, 16).replace(' ', 'T'))) return null;
  const normalizedTz = s
    .replace(' ', 'T')
    .replace(/([+-]\d\d)$/, '$1:00')
    .replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  const ms = Date.parse(normalizedTz);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function prepareSpkTimes(row: Stored, body: Stored, admin: boolean, now = Date.now()) {
  const times = {} as Record<TimeKey, string | null>;
  const corrections: Record<string, { before: unknown; after: unknown }> = {};
  const changed = new Set<string>();
  for (const key of timeKeys) {
    const before = asIso(row[key]);
    times[key] = before;
    // Older clients send null for fields they did not edit.
    if (body[key] === '' && body.koreksi === true && before) {
      times[key] = null;
      changed.add(key);
      corrections[key] = { before, after: null };
      continue;
    }
    if (body[key] == null || body[key] === '') continue;
    const after = asIso(body[key]);
    if (!after) throw new Error('Format waktu tidak valid: ' + key);
    if (after === before) continue;
    if (Date.parse(after) > now) throw new Error('Waktu aktual masih di masa depan: ' + key);
    changed.add(key);
    times[key] = after;
    if (before || row.status === 'CLOSED') corrections[key] = { before, after };
  }
  let date =
    row.tanggal instanceof Date
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(row.tanggal)
      : String(row.tanggal).slice(0, 10);
  let clock = String(row.jam_kejadian || '');
  let shift = row.shift;
  if (body.kejadian_wib != null) {
    const value = String(body.kejadian_wib);
    const stamp = wibInstant(value);
    if (!stamp || Date.parse(stamp) > now) throw new Error('Waktu kejadian harus valid dan sudah terjadi.');
    const received = asIso(row.timestamp_input);
    if (received && stamp > received) throw new Error('Kejadian mendahului atau bertepatan dengan laporan diterima.');
    corrections.kejadian = { before: date + 'T' + clock, after: value };
    date = value.slice(0, 10);
    clock = value.slice(11);
    shift = shiftWib(clock);
    changed.add('kejadian');
  }
  if (Object.keys(corrections).length && (!admin || !String(body.alasan_koreksi || '').trim())) throw new Error('Koreksi waktu tersimpan memerlukan admin dan alasan dari log shift.');
  const closing = row.status !== 'CLOSED' && body.status === 'CLOSED';
  const corrective = row.jenis_spk !== 'PREVENTIVE';
  function sequence(first: TimeKey, last: TimeKey, message: string) {
    if (!(closing || changed.has(first) || changed.has(last))) return;
    if (times[last] && (!times[first] || times[last]! < times[first]!)) throw new Error(message);
  }
  sequence('start_perbaikan', 'selesai_perbaikan', 'Periksa urutan mulai dan selesai perbaikan.');
  sequence('stop_at', 'ready_at', 'Siap produksi memerlukan waktu stop sebelumnya.');
  sequence('waktu_datang_part', 'selesai_pasang_part', 'Periksa urutan kedatangan dan pemasangan part.');
  const normalizedClock = clock.trim().replace(/^\d:/, '0$&').replace(/\.\d+$/, '');
  const event = wibInstant(date + 'T' + normalizedClock);
  if (event && times.start_perbaikan && (closing || changed.has('kejadian') || changed.has('start_perbaikan')) && times.start_perbaikan < event) throw new Error('Mulai perbaikan mendahului kejadian.');
  if ((closing || (row.status === 'CLOSED' && (changed.has('start_perbaikan') || changed.has('selesai_perbaikan')))) && corrective && (!times.start_perbaikan || !times.selesai_perbaikan)) throw new Error('Isi waktu mulai dan selesai perbaikan sebelum menutup SPK.');
  if ((closing || (row.status === 'CLOSED' && (changed.has('stop_at') || changed.has('ready_at')))) && corrective && (times.stop_at || row.kondisi_mesin_saat_lapor === 'BREAKDOWN / STOP TOTAL') && !times.ready_at) throw new Error('Catat waktu siap produksi sebelum menutup SPK mesin stop.');
  return { times, changed: [...changed], corrections, date: date === 'null' ? null : date, clock, shift, repair: spanMinutes(times.start_perbaikan, times.selesai_perbaikan), part: spanMinutes(times.waktu_datang_part, times.selesai_pasang_part), down: spanMinutes(times.stop_at, times.ready_at) };
}
