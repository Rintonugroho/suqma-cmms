import { downtimeMinutes } from '@/lib/spk-time';
import { canViewAllCmms } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
    }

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
        kode_sub_equipment
      FROM master_equipment_sub
      WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
      ORDER BY no_urut ASC, kode_sub_equipment ASC
    `;

    if (!subEquipments.length) {
      return NextResponse.json({ error: 'Mesin tidak ditemukan.' }, { status: 404 });
    }

    const machineName = String(subEquipments[0].equipment).trim();
    const isAdmin = canViewAllCmms(user.role_akses);

    const [activeStops, spkHistory, pmHistory, nextPm] = await Promise.all([
      sql`
        SELECT id_spk, no_spk, stop_at, masalah, teknisi, status
        FROM spk_corrective
        WHERE UPPER(TRIM(equipment)) = UPPER(${machineName})
          AND stop_at <= CURRENT_TIMESTAMP AND (ready_at IS NULL OR ready_at > CURRENT_TIMESTAMP)
          AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        ORDER BY stop_at ASC
      `,
      isAdmin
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
                  WHERE LOWER(TRIM(t)) = LOWER(${user.nama_panggilan})
                )
              )
            ORDER BY no_spk DESC
            LIMIT 50
          `,
      sql`
        SELECT
          j.id_jadwal, j.date, j.sub_equipment, j.kode_task, j.maintenance_task,
          j.frequency, j.responsible_party, j.status, j.executed_at, j.executed_by,
          j.nilai_aktual, j.satuan_aktual, j.hasil_eval
        FROM jadwal_pm j
        WHERE UPPER(TRIM(j.kode_equipment)) = ${kodeNorm}
          AND (${isAdmin} OR LOWER(TRIM(COALESCE(j.responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND (j.executed_at IS NOT NULL OR LOWER(COALESCE(j.status, 'open')) <> 'open')
        ORDER BY j.date DESC, j.id_jadwal DESC
        LIMIT 50
      `,
      sql`
        SELECT
          id_jadwal, date, sub_equipment, kode_task, maintenance_task,
          frequency, responsible_party, kondisi_mesin, durasi_menit, status
        FROM jadwal_pm
        WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
          AND (${isAdmin} OR LOWER(TRIM(COALESCE(responsible_party, ''))) = LOWER(${user.nama_panggilan}))
          AND date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date
          AND LOWER(COALESCE(status, 'open')) = 'open'
        ORDER BY date ASC, kode_task ASC
        LIMIT 15
      `,
    ]);

    return NextResponse.json(
      {
        machine: {
          kode_equipment: String(subEquipments[0].kode_equipment),
          equipment: machineName,
          grup_equipment: String(subEquipments[0].grup_equipment),
          plant: String(subEquipments[0].plant),
          sub_count: subEquipments.length,
          is_stopped: activeStops.length > 0,
          active_stops: activeStops,
        },
        subEquipments,
        spkHistory: spkHistory.map(r => ({ ...r, total_downtime_menit: downtimeMinutes(r) })),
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
