import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canAccessPurchaseRequest } from '@/lib/roles';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { kode } = await params;
    const kodeNorm = decodeURIComponent(kode || '').trim().toUpperCase();
    if (!kodeNorm) {
      return NextResponse.json({ error: 'Kode equipment tidak valid.' }, { status: 400 });
    }

    const eqRows = await sql`
      SELECT
        TRIM(kode_equipment) AS kode_equipment,
        TRIM(equipment) AS equipment
      FROM master_equipment_sub
      WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
      LIMIT 1
    `;

    if (!eqRows[0]) {
      return NextResponse.json({ error: 'Equipment tidak ditemukan.' }, { status: 404 });
    }

    const eqCode = String(eqRows[0].kode_equipment);
    const eqName = String(eqRows[0].equipment);
    const allowPr = canAccessPurchaseRequest(user.role_akses, Boolean(user.is_system_admin));

    const [linkedParts, replacementHistory, associatedPr, spkMetricRows, pdmRows] =
      await Promise.all([
        sql`
          SELECT
            p.item_id, p.descriptions, p.category, p.sub_category,
            COALESCE(p.unit, 'pcs') AS unit,
            COALESCE(p.location, '') AS location,
            COALESCE(p.current_stock, 0)::float8 AS current_stock,
            COALESCE(p.min_stock, 0)::float8 AS min_stock,
            COALESCE(p.max_stock, 0)::float8 AS max_stock,
            COALESCE(p.is_critical, FALSE) AS is_critical,
            COALESCE(p.sub_equipment, '') AS sub_equipment
          FROM master_parts p
          WHERE p.aktif = TRUE
            AND (
              UPPER(TRIM(COALESCE(p.kode_equipment, ''))) = UPPER(${eqCode})
              OR UPPER(TRIM(COALESCE(p.equipment, ''))) = UPPER(${eqName})
              OR EXISTS (
                SELECT 1
                FROM part_equipment_usages u
                WHERE u.item_id = p.item_id
                  AND (
                    UPPER(TRIM(COALESCE(u.kode_equipment, ''))) = UPPER(${eqCode})
                    OR UPPER(TRIM(COALESCE(u.equipment, ''))) = UPPER(${eqName})
                  )
              )
            )
          ORDER BY p.is_critical DESC, p.item_id ASC
          LIMIT 80
        `.catch(async () =>
          sql`
            SELECT
              item_id, descriptions, category, sub_category,
              COALESCE(unit, 'pcs') AS unit,
              COALESCE(location, '') AS location,
              COALESCE(current_stock, 0)::float8 AS current_stock,
              COALESCE(min_stock, 0)::float8 AS min_stock,
              COALESCE(max_stock, 0)::float8 AS max_stock,
              COALESCE(is_critical, FALSE) AS is_critical,
              COALESCE(sub_equipment, '') AS sub_equipment
            FROM master_parts
            WHERE aktif = TRUE
              AND (
                UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqCode})
                OR UPPER(TRIM(COALESCE(equipment, ''))) = UPPER(${eqName})
              )
            ORDER BY is_critical DESC, item_id ASC
            LIMIT 80
          `.catch(() => [])
        ),
        sql`
          SELECT
            t.id_tx, t.tx_code, t.tx_type, t.tx_date, t.item_id,
            COALESCE(p.descriptions, t.item_id) AS descriptions,
            t.qty::float8 AS qty,
            COALESCE(t.unit, p.unit, 'pcs') AS unit,
            t.no_spk, t.sub_equipment, t.technician_name, t.purpose, t.remark
          FROM part_transactions t
          LEFT JOIN master_parts p ON p.item_id = t.item_id
          WHERE t.tx_type = 'OUT'
            AND (
              UPPER(TRIM(COALESCE(t.kode_equipment, ''))) = UPPER(${eqCode})
              OR UPPER(TRIM(COALESCE(t.equipment, ''))) = UPPER(${eqName})
            )
          ORDER BY t.id_tx DESC
          LIMIT 50
        `.catch(() => []),
        allowPr
          ? sql`
              SELECT
                id_pp, pp_no, pp_date, no_spk, item_id, description,
                qty::float8 AS qty, approval_status, urgency, created_by
              FROM purchase_requests
              WHERE UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqCode})
                 OR UPPER(TRIM(COALESCE(equipment, ''))) = UPPER(${eqName})
              ORDER BY id_pp DESC
              LIMIT 30
            `.catch(() => [])
          : Promise.resolve([]),
        sql`
          SELECT
            id_spk, no_spk, sub_equipment, kondisi, masalah, status,
            stop_at, ready_at,
            CASE
              WHEN stop_at IS NOT NULL AND ready_at IS NOT NULL AND ready_at >= stop_at
                THEN EXTRACT(EPOCH FROM (ready_at - stop_at)) / 60.0
              ELSE NULL
            END AS downtime_min
          FROM spk_corrective
          WHERE UPPER(TRIM(equipment)) = UPPER(${eqName})
            AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
          ORDER BY id_spk DESC
          LIMIT 200
        `.catch(() => []),
        sql`
          SELECT
            id_jadwal, date::text AS date, sub_equipment, kode_task, maintenance_task,
            responsible_party, status, hasil_ukur, satuan, catatan
          FROM jadwal_pm
          WHERE UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqCode})
             OR UPPER(TRIM(COALESCE(equipment, ''))) = UPPER(${eqName})
          ORDER BY date DESC
          LIMIT 40
        `.catch(async () =>
          sql`
            SELECT
              id_jadwal, date::text AS date, sub_equipment, kode_task, maintenance_task,
              responsible_party, status
            FROM jadwal_pm
            WHERE UPPER(TRIM(COALESCE(kode_equipment, ''))) = UPPER(${eqCode})
               OR UPPER(TRIM(COALESCE(equipment, ''))) = UPPER(${eqName})
            ORDER BY date DESC
            LIMIT 40
          `.catch(() => [])
        ),
      ]);

    const closedWithDowntime = spkMetricRows.filter(
      (r) => typeof r.downtime_min === 'number' && Number.isFinite(r.downtime_min) && r.downtime_min >= 0
    );
    const totalDowntimeMin = closedWithDowntime.reduce(
      (sum, r) => sum + Number(r.downtime_min || 0),
      0
    );
    const breakdownRows = spkMetricRows.filter((r) => {
      const kd = String(r.kondisi || '').toUpperCase();
      return kd.includes('STOP') || kd.includes('BREAKDOWN') || r.stop_at != null;
    });
    const breakdownFrequency = breakdownRows.length;
    const mttrMinutes =
      closedWithDowntime.length > 0 ? totalDowntimeMin / closedWithDowntime.length : null;

    // MTBF & Availability berbasis periode observasi 90 hari (24 jam/hari) jika ada data breakdown
    const observationHours = 90 * 24;
    const downtimeHours = totalDowntimeMin / 60;
    const availabilityPct =
      spkMetricRows.length > 0
        ? Math.max(0, Math.min(100, ((observationHours - downtimeHours) / observationHours) * 100))
        : null;
    const mtbfHours =
      breakdownFrequency > 0
        ? Math.max(0, (observationHours - downtimeHours) / breakdownFrequency)
        : null;

    // Deteksi Repeated Failure berdasarkan sub_equipment
    const subCounter = new Map<string, number>();
    for (const r of spkMetricRows) {
      const sub = String(r.sub_equipment || 'Umum').trim() || 'Umum';
      subCounter.set(sub, (subCounter.get(sub) || 0) + 1);
    }
    const repeatedFailures = Array.from(subCounter.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([sub_equipment, count]) => ({ sub_equipment, count }));

    return NextResponse.json(
      {
        kode_equipment: eqCode,
        equipment: eqName,
        linkedParts,
        replacementHistory,
        associatedPr,
        pdmReadings: pdmRows,
        analytics: {
          totalSpk: spkMetricRows.length,
          breakdownFrequency,
          totalDowntimeMin: Math.round(totalDowntimeMin),
          mttrMinutes: mttrMinutes !== null ? Math.round(mttrMinutes) : null,
          mtbfHours: mtbfHours !== null ? Number(mtbfHours.toFixed(1)) : null,
          availabilityPct: availabilityPct !== null ? Number(availabilityPct.toFixed(1)) : null,
          repeatedFailures,
          maintenanceCostAvailable: false,
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat riwayat digital mesin.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
