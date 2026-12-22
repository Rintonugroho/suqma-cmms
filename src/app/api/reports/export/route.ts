import { spanMinutes, downtimeMinutes } from '@/lib/spk-time';
import { canViewAllCmms } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { report, productionDay } from '@/lib/availability';

function parseDateParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function fmtDate(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(val);
  }
  return String(val).slice(0, 10);
}

function fmtDateTimeWib(val: unknown): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function isUtilityGroup(groupName: string): boolean {
  const g = groupName.trim().toUpperCase();
  return g === 'UTILITY & KELISTRIKAN' || g.includes('UTILITY') || g.includes('KELISTRIKAN');
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
    }

    const q = req.nextUrl.searchParams;
    const type = (q.get('type') || 'handover').trim().toLowerCase();
    const isAdmin = canViewAllCmms(user.role_akses);
    const today = getTodayWib();

    const wb = new ExcelJS.Workbook();
    let filename = `SUQMA_Laporan_${today}.xlsx`;

    if (type === 'handover') {
      filename = `SUQMA_Serah_Terima_Shift_${today}.xlsx`;
      const [stopped, unassigned, pending] = await Promise.all([
        sql`
          SELECT no_spk, equipment, sub_equipment, stop_at, masalah, teknisi, action, status
          FROM spk_corrective
          WHERE stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP)
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY stop_at ASC
        `,
        sql`
          SELECT no_spk, tanggal, jam_kejadian, shift, equipment, sub_equipment, kondisi_mesin_saat_lapor, masalah
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) = 'OPEN' AND NULLIF(TRIM(teknisi), '') IS NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY no_spk DESC
        `,
        sql`
          SELECT no_spk, tanggal, equipment, sub_equipment, teknisi, sparepart_dipakai, action, status
          FROM spk_corrective
          WHERE UPPER(TRIM(status)) <> 'CLOSED'
            AND (UPPER(TRIM(status)) = 'PENDING PART' OR UPPER(TRIM(COALESCE(apakah_menunggu_part, 'T'))) = 'Y')
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (
              ${isAdmin}
              OR NULLIF(TRIM(teknisi), '') IS NULL
              OR EXISTS (
                SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
              )
            )
          ORDER BY no_spk DESC
        `,
      ]);

      const ws1 = wb.addWorksheet('Mesin Masih Stop');
      ws1.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Mulai Stop (WIB)', key: 'stop_at', width: 20 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Masalah', key: 'masalah', width: 35 },
        { header: 'Tindakan Terakhir', key: 'action', width: 35 },
      ];
      stopped.forEach((r) =>
        ws1.addRow({ ...r, stop_at: fmtDateTimeWib(r.stop_at), teknisi: r.teknisi || '-' })
      );

      const ws2 = wb.addWorksheet('SPK Tanpa PIC');
      ws2.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Jam', key: 'jam_kejadian', width: 10 },
        { header: 'Shift', key: 'shift', width: 10 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kondisi', key: 'kondisi_mesin_saat_lapor', width: 24 },
        { header: 'Masalah', key: 'masalah', width: 35 },
      ];
      unassigned.forEach((r) => ws2.addRow({ ...r, tanggal: fmtDate(r.tanggal) }));

      const ws3 = wb.addWorksheet('Pending Part');
      ws3.columns = [
        { header: 'No SPK', key: 'no_spk', width: 12 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Sparepart', key: 'sparepart_dipakai', width: 24 },
        { header: 'Tindakan / Tindak Lanjut', key: 'action', width: 35 },
        { header: 'Status', key: 'status', width: 16 },
      ];
      pending.forEach((r) => ws3.addRow({ ...r, tanggal: fmtDate(r.tanggal) }));
    } else if (type === 'spk') {
      const fromDate = parseDateParam(q.get('from'));
      const toDate = parseDateParam(q.get('to'));
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
      filename = `SUQMA_Rekap_SPK_${fromDate || 'all'}_${toDate || today}.xlsx`;

      const rows = await sql`
        SELECT
          no_spk, tanggal, jam_kejadian, shift, grup_equipment, equipment, sub_equipment,
          kondisi_mesin_saat_lapor, masalah, teknisi, action, sparepart_dipakai,
          status, timestamp_input, stop_at, ready_at, start_perbaikan, selesai_perbaikan
        FROM spk_corrective
        WHERE COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          AND (${status} = 'ALL' OR UPPER(TRIM(status)) = ${status})
          AND (${fromDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) >= (${fromDate}::date + time '08:00'))
          AND (${toDate}::date IS NULL OR (tanggal + coalesce(jam_kejadian, time '08:00')) < (${toDate}::date + 1 + time '08:00'))
          AND (
            ${scope} = 'ALL'
            OR (${scope} = 'UTILITY' AND UPPER(COALESCE(grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)')
            OR (${scope} = 'PRODUCTION' AND NOT (UPPER(COALESCE(grup_equipment, '')) ~ '(UTILITY|KELISTRIKAN)'))
          )
          AND (
            ${isAdmin}
            OR NULLIF(TRIM(teknisi), '') IS NULL
            OR EXISTS (
              SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
              WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
            )
          )
        ORDER BY no_spk DESC
        LIMIT 5000
      `;

      const ws = wb.addWorksheet('Rekap SPK');
      ws.columns = [
        { header: 'No SPK', key: 'no_spk', width: 10 },
        { header: 'Tanggal', key: 'tanggal', width: 14 },
        { header: 'Jam kejadian (WIB)', key: 'jam_kejadian', width: 10 },
        { header: 'Shift', key: 'shift', width: 10 },
        { header: 'Grup', key: 'grup_equipment', width: 20 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kondisi', key: 'kondisi_mesin_saat_lapor', width: 24 },
        { header: 'Masalah', key: 'masalah', width: 32 },
        { header: 'Teknisi', key: 'teknisi', width: 20 },
        { header: 'Tindakan', key: 'action', width: 32 },
        { header: 'Sparepart', key: 'sparepart_dipakai', width: 22 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Laporan diterima (WIB)', key: 'timestamp_input', width: 23 },
        { header: 'Mesin stop (WIB)', key: 'stop_at', width: 23 },
        { header: 'Siap produksi (WIB)', key: 'ready_at', width: 23 },
        { header: 'Mulai perbaikan (WIB)', key: 'start_perbaikan', width: 23 },
        { header: 'Selesai perbaikan (WIB)', key: 'selesai_perbaikan', width: 23 },
        { header: 'Durasi perbaikan (menit)', key: 'repair', width: 22 },
        { header: 'Downtime tiket (Menit)', key: 'total_downtime_menit', width: 18 },
      ];
      rows.forEach((r) => ws.addRow({ ...r, tanggal: fmtDate(r.tanggal), timestamp_input: fmtDateTimeWib(r.timestamp_input), stop_at: fmtDateTimeWib(r.stop_at), ready_at: fmtDateTimeWib(r.ready_at), start_perbaikan: fmtDateTimeWib(r.start_perbaikan), selesai_perbaikan: fmtDateTimeWib(r.selesai_perbaikan), repair: spanMinutes(r.start_perbaikan, r.selesai_perbaikan), total_downtime_menit: downtimeMinutes(r) }));
    } else if (type === 'pm') {
      const fromDate = parseDateParam(q.get('from')) || today;
      const toDate = parseDateParam(q.get('to')) || fromDate;
      const freq = (q.get('freq') || 'ALL').trim().toUpperCase();
      const status = (q.get('status') || 'ALL').trim().toUpperCase();
      const requestedPic = (q.get('pic') || 'ALL').trim();
      const effectivePic = isAdmin ? requestedPic : user.nama_panggilan;
      filename = `SUQMA_Realisasi_PM_${fromDate}_${toDate}.xlsx`;

      const rows = await sql`
        SELECT
          date, week_no, kode_equipment, equipment, sub_equipment, kode_task,
          maintenance_task, frequency, responsible_party, status,
          executed_at, executed_by, nilai_aktual, satuan_aktual, hasil_eval
        FROM jadwal_pm
        WHERE date >= ${fromDate}::date
          AND date <= ${toDate}::date
          AND (${effectivePic} = 'ALL' OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${effectivePic}))
          AND (
            ${freq} = 'ALL'
            OR (${freq} = 'NON_HARIAN' AND LOWER(frequency) <> 'harian')
            OR (${freq} = 'HARIAN' AND LOWER(frequency) = 'harian')
            OR UPPER(frequency) = ${freq}
          )
          AND (
            ${status} = 'ALL'
            OR (${status} = 'OPEN' AND LOWER(COALESCE(status, 'open')) = 'open')
            OR (${status} = 'DONE' AND LOWER(COALESCE(status, 'open')) <> 'open')
            OR (${status} = 'NG' AND (UPPER(COALESCE(status, '')) LIKE '%NG%' OR UPPER(COALESCE(hasil_eval, '')) = 'NG'))
            OR UPPER(COALESCE(status, '')) = ${status}
          )
        ORDER BY date ASC, kode_equipment ASC, kode_task ASC
        LIMIT 5000
      `;

      const ws = wb.addWorksheet('Realisasi PM');
      ws.columns = [
        { header: 'Tanggal', key: 'date', width: 14 },
        { header: 'Week', key: 'week_no', width: 12 },
        { header: 'Kode Mesin', key: 'kode_equipment', width: 14 },
        { header: 'Mesin', key: 'equipment', width: 24 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Kode Task', key: 'kode_task', width: 18 },
        { header: 'Aktivitas PM', key: 'maintenance_task', width: 38 },
        { header: 'Frekuensi', key: 'frequency', width: 14 },
        { header: 'PIC', key: 'responsible_party', width: 16 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Waktu Eksekusi (WIB)', key: 'executed_at', width: 20 },
        { header: 'Dieksekusi Oleh', key: 'executed_by', width: 18 },
        { header: 'Nilai Aktual', key: 'nilai_aktual', width: 14 },
        { header: 'Satuan', key: 'satuan_aktual', width: 12 },
        { header: 'Evaluasi', key: 'hasil_eval', width: 14 },
        { header: 'Klasifikasi', key: 'klasifikasi', width: 14 },
      ];
      rows.forEach((r) => {
        const stUpper = String(r.status || 'Open').trim().toUpperCase();
        const evUpper = String(r.hasil_eval || '').trim().toUpperCase();
        const klasifikasi = stUpper.includes('NG') || evUpper === 'NG' ? 'NG' : stUpper === 'OPEN' ? 'Open' : 'OK';
        ws.addRow({
          ...r,
          date: fmtDate(r.date),
          executed_at: fmtDateTimeWib(r.executed_at),
          klasifikasi,
        });
      });
    } else if (type === 'availability') {
      const days = [1, 7, 30].includes(Number(q.get('days'))) ? Number(q.get('days')) : 7;
      const shift = [0, 1, 2, 3].includes(Number(q.get('shift'))) ? Number(q.get('shift')) : 0;
      const scope = (q.get('scope') || 'ALL').trim().toUpperCase();
      filename = `SUQMA_Availability_${scope}_${days}Hari_${today}.xlsx`;

      const now = Date.now();
      const fromIso = new Date(productionDay(now) - (Math.max(7, days) - 1) * 86400000).toISOString();

      const [masterRows, rows, tracking] = await Promise.all([
        sql`
          SELECT DISTINCT
            UPPER(TRIM(equipment)) AS machine,
            COALESCE(NULLIF(TRIM(grup_equipment), ''), '') AS grup_equipment
          FROM master_equipment_sub
          WHERE NULLIF(TRIM(equipment), '') IS NOT NULL
          ORDER BY 1
        `,
        sql`
          SELECT
            UPPER(TRIM(equipment)) AS machine, no_spk, stop_at, ready_at,
            UPPER(TRIM(status)) <> 'CLOSED' AS active
          FROM spk_corrective
          WHERE stop_at IS NOT NULL
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            AND (ready_at IS NULL OR ready_at >= ${fromIso}::timestamptz OR UPPER(TRIM(status)) <> 'CLOSED')
        `,
        sql`SELECT started_at FROM availability_tracking WHERE singleton LIMIT 1`,
      ]);

      const scopedMachines = masterRows
        .filter((r) => {
          const grp = String(r.grup_equipment || '');
          if (scope === 'UTILITY') return isUtilityGroup(grp);
          if (scope === 'PRODUCTION') return !isUtilityGroup(grp);
          return true;
        })
        .map((r) => String(r.machine));

      const allowed = new Set(scopedMachines);
      const events = rows
        .filter((r) => allowed.has(String(r.machine)))
        .map((r) => ({
          machine: String(r.machine),
          ticket: String(r.no_spk),
          start: new Date(r.stop_at).getTime(),
          end: r.ready_at ? new Date(r.ready_at).getTime() : null,
          active: Boolean(r.active),
        }));

      const sinceMs = tracking[0]?.started_at ? new Date(tracking[0].started_at).getTime() : now;
      const res = report(scopedMachines, events, days, now, sinceMs, shift);

      const ws1 = wb.addWorksheet('Tren Availability');
      ws1.columns = [
        { header: 'Tanggal Produksi', key: 'day', width: 18 },
        { header: 'Availability (%)', key: 'value', width: 18 },
      ];
      res.trend.forEach((t) =>
        ws1.addRow({ day: t.day, value: t.value === null ? 'Belum ada data' : Number(t.value.toFixed(2)) })
      );

      const ws2 = wb.addWorksheet('Top Downtime');
      ws2.columns = [
        { header: 'Mesin', key: 'machine', width: 28 },
        { header: 'Downtime (Menit)', key: 'minutes', width: 18 },
      ];
      res.ranking.forEach(([m, ms]) => ws2.addRow({ machine: m, minutes: Math.round(ms / 60000) }));
    } else {
      return NextResponse.json({ error: 'Tipe ekspor tidak valid.' }, { status: 400 });
    }

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Excel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
