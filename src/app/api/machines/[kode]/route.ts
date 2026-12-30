import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canViewAllCmms } from '@/lib/roles';
import { isEligibleForPm, normalizeAssetStatus } from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
    }

    await ensureAssetLifecycleColumns();

    const { kode } = await params;
    const kodeNorm = decodeURIComponent(kode || '').trim().toUpperCase();
    if (!kodeNorm) {
      return NextResponse.json({ error: 'Kode mesin tidak valid.' }, { status: 400 });
    }

    const subEquipments = await sql`
      SELECT
        no_urut,
        COALESCE(NULLIF(TRIM(plant), ''), 'SUMMA MAKMUR PERSADA') AS plant,
        COALESCE(NULLIF(TRIM(grup_equipment), ''), 'LAINNYA') AS grup_equipment,
        equipment,
        kode_equipment,
        sub_equipment,
        kode_sub_equipment,
        COALESCE(NULLIF(TRIM(status_aset), ''), 'ACTIVE') AS status_aset,
        active_since::text AS active_since,
        lifecycle_note,
        lifecycle_updated_at,
        lifecycle_updated_by
      FROM master_equipment_sub
      WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
      ORDER BY no_urut ASC, kode_sub_equipment ASC
    `;

    if (!subEquipments.length) {
      return NextResponse.json({ error: 'Mesin tidak ditemukan.' }, { status: 404 });
    }

    const head = subEquipments[0];
    const machineName = String(head.equipment).trim();
    const statusAset = normalizeAssetStatus(head.status_aset);
    const canViewAll = canViewAllCmms(user.role_akses);

    const [activeStops, spkHistory, pmHistory, nextPm] = await Promise.all([
      sql`
        SELECT id_spk, no_spk, stop_at, masalah, teknisi, status
        FROM spk_corrective
        WHERE UPPER(TRIM(equipment)) = UPPER(${machineName})
          AND stop_at IS NOT NULL
          AND ready_at IS NULL
          AND UPPER(TRIM(status)) <> 'CLOSED'
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        ORDER BY stop_at ASC
      `,
      canViewAll
        ? sql`
            SELECT
              id_spk, no_spk, tanggal, jam_kejadian, shift, sub_equipment,
              kondisi_mesin_saat_lapor, masalah, teknisi, action, status,
              stop_at, ready_at, total_downtime_menit
            FROM spk_corrective
            WHERE UPPER(TRIM(equipment)) = UPPER(${machineName})
              AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
            ORDER BY no_spk DESC
            LIMIT 50
          `
        : sql`
            SELECT
              id_spk, no_spk, tanggal, jam_kejadian, shift, sub_equipment,
              kondisi_mesin_saat_lapor, masalah, teknisi, action, status,
              stop_at, ready_at, total_downtime_menit
            FROM spk_corrective
            WHERE UPPER(TRIM(equipment)) = UPPER(${machineName})
              AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
              AND (
                NULLIF(TRIM(teknisi), '') IS NULL
                OR EXISTS (
                  SELECT 1 FROM unnest(string_to_array(COALESCE(teknisi, ''), ',')) AS t
                  WHERE TRIM(t) <> ''
                    AND (
                      LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_panggilan}))
                      OR LOWER(TRIM(t)) = LOWER(TRIM(${user.nama_karyawan || ''}))
                    )
                )
              )
            ORDER BY no_spk DESC
            LIMIT 50
          `,
      sql`
        SELECT
          j.id_jadwal, j.date::text AS date, j.sub_equipment, j.kode_task, j.maintenance_task,
          j.frequency, j.responsible_party, j.status, j.executed_at, j.executed_by,
          j.nilai_aktual, j.satuan_aktual, j.hasil_eval
        FROM jadwal_pm j
        WHERE UPPER(TRIM(j.kode_equipment)) = ${kodeNorm}
          AND (${canViewAll} OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND (j.executed_at IS NOT NULL OR LOWER(COALESCE(j.status, 'open')) <> 'open')
        ORDER BY j.date DESC, j.id_jadwal DESC
        LIMIT 50
      `,
      isEligibleForPm(statusAset)
        ? sql`
            SELECT
              id_jadwal, date::text AS date, sub_equipment, kode_task, maintenance_task,
              frequency, responsible_party, kondisi_mesin, durasi_menit, status
            FROM jadwal_pm
            WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
              AND (${canViewAll} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
              AND date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date
              AND LOWER(COALESCE(status, 'open')) = 'open'
            ORDER BY date ASC, kode_task ASC
            LIMIT 15
          `
        : Promise.resolve([]),
    ]);

    return NextResponse.json(
      {
        machine: {
          kode_equipment: String(head.kode_equipment),
          equipment: machineName,
          grup_equipment: String(head.grup_equipment),
          plant: String(head.plant),
          status_aset: statusAset,
          active_since: head.active_since ? String(head.active_since).slice(0, 10) : null,
          lifecycle_note: head.lifecycle_note ? String(head.lifecycle_note) : null,
          lifecycle_updated_at: head.lifecycle_updated_at
            ? new Date(head.lifecycle_updated_at).toISOString()
            : null,
          lifecycle_updated_by: head.lifecycle_updated_by ? String(head.lifecycle_updated_by) : null,
          sub_count: subEquipments.length,
          is_stopped: activeStops.length > 0,
          active_stops: activeStops,
        },
        subEquipments,
        spkHistory,
        pmHistory,
        nextPm,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat profil mesin';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
