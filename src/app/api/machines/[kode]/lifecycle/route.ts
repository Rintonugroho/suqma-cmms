import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { isCmmsAdmin } from '@/lib/roles';
import {
  ASSET_STATUS_META,
  getTodayWibYmd,
  isValidAssetStatus,
  normalizeAssetStatus,
} from '@/lib/assetLifecycle';
import { ensureAssetLifecycleColumns } from '@/lib/assetLifecycleServer';

function isValidCalendarYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!isCmmsAdmin(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor, Manager Maintenance, atau Plant Manager yang dapat mengubah status aset mesin.' },
        { status: 403 }
      );
    }

    await ensureAssetLifecycleColumns();

    const { kode } = await params;
    const kodeNorm = decodeURIComponent(kode || '').trim().toUpperCase();
    if (!kodeNorm) {
      return NextResponse.json({ error: 'Kode mesin tidak valid.' }, { status: 400 });
    }

    const body = await req.json();
    const rawStatus = String(body.status_aset ?? '').trim().toUpperCase();
    if (!isValidAssetStatus(rawStatus)) {
      return NextResponse.json(
        { error: 'status_aset tidak valid. Pilihan: ON_ORDER, COMMISSIONING, ACTIVE, INACTIVE.' },
        { status: 400 }
      );
    }

    const existing = await sql`
      SELECT
        kode_equipment,
        MAX(equipment) AS equipment,
        MAX(COALESCE(status_aset, 'ACTIVE')) AS current_status,
        MAX(active_since)::text AS current_active_since
      FROM master_equipment_sub
      WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
      GROUP BY kode_equipment
      LIMIT 1
    `;
    if (!existing[0]) {
      return NextResponse.json({ error: `Mesin dengan kode ${kodeNorm} tidak ditemukan.` }, { status: 404 });
    }

    const prevStatus = normalizeAssetStatus(existing[0].current_status);
    const prevActiveSince = existing[0].current_active_since
      ? String(existing[0].current_active_since).slice(0, 10)
      : null;

    let nextActiveSince: string | null = prevActiveSince;
    if (body.active_since !== undefined) {
      const rawDate = body.active_since === null ? '' : String(body.active_since).trim();
      if (!rawDate) {
        if (
          body.auto_fill_active_since === true &&
          rawStatus === 'ACTIVE' &&
          prevStatus !== 'ACTIVE' &&
          !prevActiveSince
        ) {
          nextActiveSince = getTodayWibYmd();
        } else {
          nextActiveSince = null;
        }
      } else if (!isValidCalendarYmd(rawDate)) {
        return NextResponse.json(
          { error: 'Tanggal active_since tidak valid. Gunakan tanggal kalender YYYY-MM-DD yang valid.' },
          { status: 400 }
        );
      } else {
        nextActiveSince = rawDate;
      }
    } else if (rawStatus === 'ACTIVE' && prevStatus !== 'ACTIVE' && !prevActiveSince) {
      // Otomatis isi tanggal aktif hari ini WIB saat mesin naik dari ON_ORDER/COMMISSIONING ke ACTIVE
      nextActiveSince = getTodayWibYmd();
    } else if (rawStatus === 'ON_ORDER') {
      nextActiveSince = null;
    }

    const nextNote =
      body.lifecycle_note !== undefined
        ? String(body.lifecycle_note || '').trim() || null
        : undefined;

    const actor = user.nama_karyawan || user.nama_panggilan;

    const updated =
      nextNote === undefined
        ? await sql`
            UPDATE master_equipment_sub
            SET
              status_aset = ${rawStatus},
              active_since = ${nextActiveSince}::date,
              lifecycle_updated_at = NOW(),
              lifecycle_updated_by = ${actor}
            WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
            RETURNING
              kode_equipment,
              equipment,
              status_aset,
              active_since::text AS active_since,
              lifecycle_note,
              lifecycle_updated_at,
              lifecycle_updated_by
          `
        : await sql`
            UPDATE master_equipment_sub
            SET
              status_aset = ${rawStatus},
              active_since = ${nextActiveSince}::date,
              lifecycle_note = ${nextNote},
              lifecycle_updated_at = NOW(),
              lifecycle_updated_by = ${actor}
            WHERE UPPER(TRIM(kode_equipment)) = ${kodeNorm}
            RETURNING
              kode_equipment,
              equipment,
              status_aset,
              active_since::text AS active_since,
              lifecycle_note,
              lifecycle_updated_at,
              lifecycle_updated_by
          `;

    const row = updated[0];
    const meta = ASSET_STATUS_META[rawStatus];

    return NextResponse.json({
      success: true,
      updatedSubRows: updated.length,
      machine: {
        kode_equipment: String(row.kode_equipment),
        equipment: String(row.equipment),
        status_aset: rawStatus,
        active_since: row.active_since ? String(row.active_since).slice(0, 10) : null,
        lifecycle_note: row.lifecycle_note ? String(row.lifecycle_note) : null,
        lifecycle_updated_at: row.lifecycle_updated_at,
        lifecycle_updated_by: row.lifecycle_updated_by,
      },
      message: `Status mesin ${row.equipment} (${row.kode_equipment}) diubah ke ${meta.label}.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui status siklus hidup mesin';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
