import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

interface MultiHistoryValue {
  nilai_aktual: number;
  satuan: string;
  hasil_eval: string;
}

interface MultiHistoryEntry {
  id_jadwal: number;
  date: string;
  executed_by: string | null;
  executed_at: string | null;
  comment: string | null;
  rpm_context: number | null;
  values: Record<string, MultiHistoryValue>;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const kodeTask = String(searchParams.get('kode_task') || '').trim();
    const requestedPointKey = String(searchParams.get('point_key') || '').trim();
    if (!kodeTask) {
      return NextResponse.json({ error: 'Parameter kode_task wajib diisi.' }, { status: 400 });
    }

    const [metaRows, pointRows] = await Promise.all([
      sql`
        SELECT
          kode_task, equipment, sub_equipment, pekerjaan_pm,
          COALESCE(is_predictive, FALSE) AS is_predictive,
          parameter_ukur, satuan_ukur, batas_min, batas_warning, batas_max, aturan_eval
        FROM master_task_list
        WHERE kode_task = ${kodeTask}
        LIMIT 1
      `,
      sql`
        SELECT point_key, point_label, group_label, unit,
               batas_min, batas_warning, batas_max, aturan_eval, is_primary, sort_order
        FROM pm_measurement_points
        WHERE kode_task = ${kodeTask}
        ORDER BY sort_order ASC, id_point ASC
      `.catch(() => []),
    ]);

    const meta = metaRows[0] || null;
    const activePoint =
      pointRows.length > 0
        ? pointRows.find((p) => String(p.point_key) === requestedPointKey) ||
          pointRows.find((p) => Boolean(p.is_primary)) ||
          pointRows[0]
        : null;

    let historyRows: Array<Record<string, unknown>> = [];
    let multiHistory: MultiHistoryEntry[] = [];

    if (pointRows.length > 0) {
      const allMeasRows = await sql`
        WITH recent_jadwal AS (
          SELECT DISTINCT j.id_jadwal, j.date
          FROM jadwal_pm_measurements m
          JOIN jadwal_pm j ON j.id_jadwal = m.id_jadwal
          WHERE m.kode_task = ${kodeTask}
            AND m.is_na = FALSE
            AND m.nilai_aktual IS NOT NULL
          ORDER BY j.date DESC, j.id_jadwal DESC
          LIMIT 50
        )
        SELECT
          j.id_jadwal,
          j.date::text AS date,
          m.point_key,
          m.nilai_aktual::float8 AS nilai_aktual,
          m.satuan AS satuan_aktual,
          m.hasil_eval,
          COALESCE(m.measured_by, j.executed_by) AS executed_by,
          COALESCE(m.measured_at, j.executed_at) AS executed_at,
          j.comment
        FROM jadwal_pm_measurements m
        JOIN recent_jadwal rj ON rj.id_jadwal = m.id_jadwal
        JOIN jadwal_pm j ON j.id_jadwal = m.id_jadwal
        WHERE m.kode_task = ${kodeTask}
          AND m.is_na = FALSE
          AND m.nilai_aktual IS NOT NULL
        ORDER BY j.date ASC, j.id_jadwal ASC
      `.catch(() => []);

      const byJadwal = new Map<number, MultiHistoryEntry>();
      for (const r of allMeasRows) {
        const jid = Number(r.id_jadwal);
        let entry = byJadwal.get(jid);
        if (!entry) {
          entry = {
            id_jadwal: jid,
            date: String(r.date || '').slice(0, 10),
            executed_by: r.executed_by ? String(r.executed_by) : null,
            executed_at: r.executed_at ? String(r.executed_at) : null,
            comment: r.comment ? String(r.comment) : null,
            rpm_context: null,
            values: {},
          };
          byJadwal.set(jid, entry);
        }
        const pk = String(r.point_key || '');
        const numVal = Number(r.nilai_aktual);
        if (pk && Number.isFinite(numVal)) {
          entry.values[pk] = {
            nilai_aktual: numVal,
            satuan: String(r.satuan_aktual || ''),
            hasil_eval: String(r.hasil_eval || ''),
          };
          if (pk === 'ACTUAL_RPM') {
            entry.rpm_context = numVal;
          }
        }
      }

      multiHistory = Array.from(byJadwal.values()).sort(
        (a, b) => a.date.localeCompare(b.date) || a.id_jadwal - b.id_jadwal
      );

      if (activePoint) {
        const pk = String(activePoint.point_key);
        const pointHistory: Array<Record<string, unknown>> = multiHistory
          .filter((row) => row.values[pk] !== undefined)
          .map((row) => ({
            id_jadwal: row.id_jadwal,
            date: row.date,
            nilai_aktual: row.values[pk].nilai_aktual,
            satuan_aktual: row.values[pk].satuan,
            hasil_eval: row.values[pk].hasil_eval,
            executed_by: row.executed_by,
            executed_at: row.executed_at,
            comment: row.comment,
            rpm_context: row.rpm_context,
          }));

        historyRows = pointHistory;

        if (activePoint.is_primary && meta?.is_predictive) {
          const legacyRows = await sql`
            SELECT
              j.id_jadwal, j.date::text AS date,
              j.nilai_aktual::float8 AS nilai_aktual,
              COALESCE(j.satuan_aktual, ${String(activePoint.unit)}) AS satuan_aktual,
              j.hasil_eval, j.executed_by, j.executed_at, j.comment
            FROM jadwal_pm j
            WHERE j.kode_task = ${kodeTask}
              AND j.nilai_aktual IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM jadwal_pm_measurements m
                WHERE m.id_jadwal = j.id_jadwal AND m.point_key = ${pk}
              )
            ORDER BY j.date DESC, j.id_jadwal DESC
            LIMIT 50
          `;
          if (legacyRows.length > 0) {
            historyRows = [...legacyRows, ...pointHistory]
              .sort(
                (a, b) =>
                  String(a.date).localeCompare(String(b.date)) || Number(a.id_jadwal) - Number(b.id_jadwal)
              )
              .slice(-50);
          }
        }
      }
    } else {
      historyRows = await sql`
        SELECT * FROM (
          SELECT
            id_jadwal, date::text AS date, nilai_aktual::float8 AS nilai_aktual,
            satuan_aktual, hasil_eval, executed_by, executed_at, comment
          FROM jadwal_pm
          WHERE kode_task = ${kodeTask}
            AND nilai_aktual IS NOT NULL
          ORDER BY date DESC, id_jadwal DESC
          LIMIT 50
        ) sub
        ORDER BY sub.date ASC, sub.id_jadwal ASC
      `;
    }

    return NextResponse.json(
      {
        meta,
        points: pointRows,
        activePoint,
        history: historyRows,
        multiHistory,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat tren PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
