'use client';

import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';

interface ParsedPmRow {
  rowNum: number;
  week_no: string;
  date: string;
  day: string;
  grup_equipment: string;
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  kondisi_mesin: string;
  durasi_menit: string;
  responsible_party: string;
  comment: string;
  status: string;
}

interface PmExcelImporterProps {
  onImported: (firstDate: string | null) => void;
  onBanner: (msg: string) => void;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', januari: '01', january: '01',
  feb: '02', februari: '02', february: '02',
  mar: '03', maret: '03', march: '03',
  apr: '04', april: '04',
  mei: '05', may: '05',
  jun: '06', juni: '06', june: '06',
  jul: '07', juli: '07', july: '07',
  agu: '08', ags: '08', agustus: '08', aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  okt: '10', oktober: '10', oct: '10', october: '10',
  nov: '11', nop: '11', november: '11',
  des: '12', desember: '12', dec: '12', december: '12',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeDateCell(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';

  if (typeof val === 'number' && Number.isFinite(val)) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y >= 2000 && parsed.y <= 2100) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
    return '';
  }

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${val.getFullYear()}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
  }

  const str = String(val).trim();
  if (!str) return '';

  const iso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;

  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}`;

  const named = str.match(/^(\d{1,2})[\s-]+([a-zA-Z]+)[\s-]+(\d{4})$/);
  if (named) {
    const mm = MONTH_MAP[named[2].toLowerCase()];
    if (mm) return `${named[3]}-${mm}-${pad2(Number(named[1]))}`;
  }

  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`;
  }

  return str;
}

function normHeader(h: unknown): string {
  return String(h ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function findCol(headers: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias.toUpperCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

export default function PmExcelImporter({ onImported, onBanner }: PmExcelImporterProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  const [fileName, setFileName] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedPmRow[]>([]);
  const [dateRange, setDateRange] = useState<{ min: string; max: string } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{
    inserted: number;
    duplicates: number;
    failed: number;
    errors: string[];
    cancelled: boolean;
  } | null>(null);

  function resetState() {
    setFileName('');
    setSheetName('');
    setParsedRows([]);
    setDateRange(null);
    setParseError(null);
    setProgress(null);
    setSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsing(true);
    setParseError(null);
    setSummary(null);
    setParsedRows([]);
    setDateRange(null);
    setFileName(file.name);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', raw: true });

      const preferredSheet =
        wb.SheetNames.find((name) => /jadwal.*pm/i.test(name)) || wb.SheetNames[0];
      setSheetName(preferredSheet);

      const ws = wb.Sheets[preferredSheet];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: true,
        defval: '',
      });

      if (matrix.length < 2) {
        setParseError('File kosong atau hanya berisi 1 baris.');
        return;
      }

      // Cari baris header (mendukung jika ada judul di beberapa baris teratas)
      let headerRowIdx = -1;
      let colMap = {
        weekNo: -1,
        date: -1,
        day: -1,
        grup: -1,
        kodeEq: -1,
        eq: -1,
        kodeSub: -1,
        sub: -1,
        kodeTask: -1,
        task: -1,
        freq: -1,
        kondisi: -1,
        durasi: -1,
        pic: -1,
        comment: -1,
        status: -1,
      };

      const scanLimit = Math.min(matrix.length, 15);
      for (let r = 0; r < scanLimit; r++) {
        const headers = (matrix[r] || []).map(normHeader);
        const dateIdx = findCol(headers, ['DATE', 'TANGGAL', 'TANGGAL RENCANA']);
        const taskIdx = findCol(headers, ['KODE TASK', 'KODE_TASK', 'TASK ID', 'KODE PAKET PM']);
        if (dateIdx !== -1 && taskIdx !== -1) {
          headerRowIdx = r;
          colMap = {
            weekNo: findCol(headers, ['WEEK NO.', 'WEEK NO', 'WEEK_NO', 'WEEK']),
            date: dateIdx,
            day: findCol(headers, ['DAY', 'HARI']),
            grup: findCol(headers, ['GRUP EQUIPMENT', 'GRUP_EQUIPMENT', 'GROUP EQUIPMENT']),
            kodeEq: findCol(headers, ['KODE EQUIPMENT', 'KODE_EQUIPMENT', 'KODE MESIN']),
            eq: findCol(headers, ['EQUIPMENT', 'MESIN']),
            kodeSub: findCol(headers, ['KODE SUB-EQUIPMENT', 'KODE SUB EQUIPMENT', 'KODE_SUB_EQUIPMENT']),
            sub: findCol(headers, ['SUB-EQUIPMENT', 'SUB EQUIPMENT', 'SUB_EQUIPMENT']),
            kodeTask: taskIdx,
            task: findCol(headers, ['MAINTENANCE TASK', 'MAINTENANCE_TASK', 'PEKERJAAN / AKTIVITAS PM', 'PEKERJAAN_PM']),
            freq: findCol(headers, ['FREQUENCY', 'FREKUENSI']),
            kondisi: findCol(headers, ['KONDISI MESIN', 'KONDISI_MESIN']),
            durasi: findCol(headers, ['DURASI (MENIT)', 'DURASI_MENIT', 'DURASI']),
            pic: findCol(headers, ['RESPONSIBLE PARTY', 'RESPONSIBLE_PARTY', 'PIC', 'PIC TEKNISI', 'PELAKSANA USULAN']),
            comment: findCol(headers, ['COMMENT', 'CATATAN', 'KETERANGAN']),
            status: findCol(headers, ['STATUS', 'STATUS PM']),
          };
          break;
        }
      }

      if (headerRowIdx === -1) {
        setParseError(
          'Header wajib "Date" (atau "Tanggal") dan "Kode Task" tidak ditemukan pada 15 baris pertama. Unduh template untuk melihat format kolom.'
        );
        return;
      }

      const rows: ParsedPmRow[] = [];
      let minDate = '';
      let maxDate = '';

      for (let i = headerRowIdx + 1; i < matrix.length; i++) {
        const row = matrix[i] || [];
        const getVal = (idx: number) => (idx >= 0 ? row[idx] : '');
        const getStr = (idx: number) => String(getVal(idx) ?? '').trim();

        const rawDate = getVal(colMap.date);
        const kodeTask = getStr(colMap.kodeTask);
        if ((rawDate === '' || rawDate === null || rawDate === undefined) && !kodeTask) {
          continue;
        }

        const dateIso = normalizeDateCell(rawDate);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
          if (!minDate || dateIso < minDate) minDate = dateIso;
          if (!maxDate || dateIso > maxDate) maxDate = dateIso;
        }

        rows.push({
          rowNum: i + 1,
          week_no: getStr(colMap.weekNo),
          date: dateIso,
          day: getStr(colMap.day),
          grup_equipment: getStr(colMap.grup),
          kode_equipment: getStr(colMap.kodeEq),
          equipment: getStr(colMap.eq),
          kode_sub_equipment: getStr(colMap.kodeSub),
          sub_equipment: getStr(colMap.sub),
          kode_task: kodeTask,
          maintenance_task: getStr(colMap.task),
          frequency: getStr(colMap.freq),
          kondisi_mesin: getStr(colMap.kondisi),
          durasi_menit: getStr(colMap.durasi),
          responsible_party: getStr(colMap.pic),
          comment: getStr(colMap.comment),
          status: getStr(colMap.status) || 'Open',
        });
      }

      if (rows.length === 0) {
        setParseError('Tidak ada baris data jadwal PM yang terbaca di bawah header.');
        return;
      }

      setParsedRows(rows);
      if (minDate && maxDate) {
        setDateRange({ min: minDate, max: maxDate });
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.');
    } finally {
      setParsing(false);
    }
  }

  async function startImport() {
    if (parsedRows.length === 0) return;

    setImporting(true);
    cancelRef.current = false;
    setSummary(null);
    setProgress({ done: 0, total: parsedRows.length });

    const BATCH_SIZE = 500;
    let totalInserted = 0;
    let totalDuplicates = 0;
    let totalFailed = 0;
    const collectedErrors: string[] = [];

    try {
      for (let offset = 0; offset < parsedRows.length; offset += BATCH_SIZE) {
        if (cancelRef.current) break;

        const batch = parsedRows.slice(offset, offset + BATCH_SIZE);
        const batchLabel = `Batch baris ${batch[0].rowNum}-${batch[batch.length - 1].rowNum}`;
        try {
          const res = await fetch('/api/pm/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows: batch, skipDuplicates }),
          });

          let data: Record<string, unknown> = {};
          try {
            data = (await res.json()) as Record<string, unknown>;
          } catch {
            data = { error: `Respon server tidak valid (HTTP ${res.status})` };
          }

          if (!res.ok) {
            totalFailed += batch.length;
            if (collectedErrors.length < 30) {
              collectedErrors.push(
                `${batchLabel}: ${String(data.error || `Error server (HTTP ${res.status})`)}`
              );
            }
          } else {
            totalInserted += Number(data.inserted || 0);
            totalDuplicates += Number(data.duplicates || 0);
            totalFailed += Number(data.failed || 0);
            if (Array.isArray(data.errors)) {
              for (const errMsg of data.errors) {
                if (collectedErrors.length < 30) collectedErrors.push(String(errMsg));
              }
            }
          }
        } catch (batchErr) {
          totalFailed += batch.length;
          if (collectedErrors.length < 30) {
            const msg = batchErr instanceof Error ? batchErr.message : 'Koneksi terputus saat mengunggah batch.';
            collectedErrors.push(`${batchLabel}: ${msg}`);
          }
        }

        setProgress({
          done: Math.min(offset + batch.length, parsedRows.length),
          total: parsedRows.length,
        });
      }

      const wasCancelled = cancelRef.current;
      setSummary({
        inserted: totalInserted,
        duplicates: totalDuplicates,
        failed: totalFailed,
        errors: collectedErrors,
        cancelled: wasCancelled,
      });

      if (totalInserted > 0) {
        onBanner(
          totalFailed > 0
            ? `Impor Jadwal PM selesai sebagian: ${totalInserted.toLocaleString('id-ID')} baris masuk, ${totalDuplicates.toLocaleString('id-ID')} duplikat, ${totalFailed.toLocaleString('id-ID')} gagal.`
            : `Impor Jadwal PM selesai: ${totalInserted.toLocaleString('id-ID')} baris baru masuk ke Neon (${totalDuplicates.toLocaleString('id-ID')} duplikat dilewati).`
        );
        onImported(dateRange?.min || null);
      }
    } finally {
      setImporting(false);
    }
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-emerald-950">
            Impor Jadwal PM Multi-Tahun dari Excel / CSV (Khusus Admin)
          </p>
          <p className="text-[11px] text-emerald-800">
            Unggah file .xlsx, .xls, atau .csv untuk menambahkan jadwal PM tahun-tahun berikutnya langsung ke Neon.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/pm/template"
            className="rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            Download Template (.xlsx)
          </a>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
          >
            {open ? 'Tutup Panel Impor' : 'Impor Excel Jadwal PM'}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-emerald-200 pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={importing || parsing}
              onChange={handleFileChange}
              className="block w-full max-w-sm rounded-lg border border-emerald-300 bg-white p-1.5 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-emerald-700 file:px-3 file:py-1 file:text-xs file:font-bold file:text-white hover:file:bg-emerald-800"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={skipDuplicates}
                disabled={importing}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-700"
              />
              Lewati jadwal duplikat (Date + Kode Task sudah ada)
            </label>
          </div>

          {parsing && <p className="text-xs font-medium text-emerald-800">Membaca file Excel di browser...</p>}

          {parseError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
              {parseError}
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-2.5 rounded-lg border border-emerald-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <b>File:</b> {fileName} (Sheet: <code>{sheetName}</code>) •{' '}
                  <b>Total:</b> {parsedRows.length.toLocaleString('id-ID')} baris
                  {dateRange && (
                    <span>
                      {' '}
                      • <b>Periode:</b> {dateRange.min} s/d {dateRange.max}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  {!importing ? (
                    <>
                      <button
                        type="button"
                        onClick={resetState}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={startImport}
                        className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        Mulai Impor ke Neon
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        cancelRef.current = true;
                      }}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                    >
                      Batalkan
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b bg-slate-100 text-slate-700">
                      <th className="p-1.5">Baris</th>
                      <th className="p-1.5">Date</th>
                      <th className="p-1.5">Kode Task</th>
                      <th className="p-1.5">Equipment</th>
                      <th className="p-1.5">Frequency</th>
                      <th className="p-1.5">PIC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedRows.slice(0, 5).map((r) => (
                      <tr key={r.rowNum} className="border-b">
                        <td className="p-1.5 text-slate-500">{r.rowNum}</td>
                        <td className="p-1.5 font-mono">{r.date || '-'}</td>
                        <td className="p-1.5 font-semibold">{r.kode_task || '-'}</td>
                        <td className="p-1.5">{r.equipment || '(otomatis dari master)'}</td>
                        <td className="p-1.5">{r.frequency || '(otomatis)'}</td>
                        <td className="p-1.5">{r.responsible_party || '(otomatis)'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsedRows.length > 5 && (
                  <p className="mt-1 text-[10px] text-slate-400">
                    Menampilkan 5 pratinjau pertama dari {parsedRows.length.toLocaleString('id-ID')} baris.
                  </p>
                )}
              </div>

              {progress && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[11px] font-semibold text-emerald-900">
                    <span>
                      {importing ? 'Mengunggah batch ke Neon...' : 'Proses selesai'}
                    </span>
                    <span>
                      {progress.done.toLocaleString('id-ID')} / {progress.total.toLocaleString('id-ID')} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )}

              {summary && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1.5">
                  <p className="font-bold text-slate-900">
                    {summary.cancelled ? 'Impor Dibatalkan Sebagian:' : 'Ringkasan Hasil Impor:'}{' '}
                    <span className="text-emerald-700">
                      {summary.inserted.toLocaleString('id-ID')} masuk
                    </span>{' '}
                    •{' '}
                    <span className="text-amber-700">
                      {summary.duplicates.toLocaleString('id-ID')} duplikat dilewati
                    </span>{' '}
                    •{' '}
                    <span className="text-red-700">
                      {summary.failed.toLocaleString('id-ID')} gagal
                    </span>
                  </p>
                  {summary.errors.length > 0 && (
                    <ul className="max-h-32 list-disc space-y-0.5 overflow-y-auto pl-4 text-[11px] text-red-700">
                      {summary.errors.map((errMsg, i) => (
                        <li key={i}>{errMsg}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
