import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { syncSpkBadges } from '@/lib/notify';
import { getSessionUser } from '@/lib/auth';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const { id } = await params;
    const idSpk = Number(id);
    const body = await req.json();

    const {
      teknisi,
      action,
      sparepart_dipakai,
      status,
      start_perbaikan,
      selesai_perbaikan,
      apakah_menunggu_part,
      waktu_datang_part,
      selesai_pasang_part,
    } = body;

    const startMs = start_perbaikan ? new Date(start_perbaikan).getTime() : 0;
    const endMs = selesai_perbaikan ? new Date(selesai_perbaikan).getTime() : 0;
    const datangPartMs = waktu_datang_part ? new Date(waktu_datang_part).getTime() : 0;
    const selesaiPasangMs = selesai_pasang_part ? new Date(selesai_pasang_part).getTime() : 0;

    const waktuPerbaikanMenit =
      startMs && endMs && endMs >= startMs ? Math.round((endMs - startMs) / 60000) : 0;
    const waktuPasangPartMenit =
      datangPartMs && selesaiPasangMs && selesaiPasangMs >= datangPartMs
        ? Math.round((selesaiPasangMs - datangPartMs) / 60000)
        : 0;
    const totalDowntimeMenit = waktuPerbaikanMenit + waktuPasangPartMenit;

    const stop = body.stop_at || null;
    const ready = body.ready_at || null;
    if ([stop,ready].some(v => v && (typeof v !== 'string' || !Number.isFinite(Date.parse(v)) || Date.parse(v) > Date.now()))) {
      return NextResponse.json({error:'Periksa waktu stop dan siap produksi.'},{status:400});
    }
    const updated = await sql`
      UPDATE spk_corrective
      SET
        stop_at = COALESCE(stop_at, ${stop}::timestamptz),
        ready_at = COALESCE(ready_at, ${ready}::timestamptz),
        teknisi = ${teknisi || user.nama_panggilan},
        action = ${action || null},
        sparepart_dipakai = ${sparepart_dipakai || null},
        status = ${status || 'OPEN'},
        start_perbaikan = ${start_perbaikan || null},
        selesai_perbaikan = ${selesai_perbaikan || null},
        waktu_perbaikan_menit = ${waktuPerbaikanMenit},
        apakah_menunggu_part = ${apakah_menunggu_part || 'T'},
        waktu_datang_part = ${waktu_datang_part || null},
        selesai_pasang_part = ${selesai_pasang_part || null},
        total_waktu_pasang_part_menit = ${waktuPasangPartMenit},
        total_downtime_menit = ${totalDowntimeMenit}
      WHERE id_spk = ${idSpk}
        AND (kondisi_mesin_saat_lapor = 'BREAKDOWN / STOP TOTAL' OR (${stop}::timestamptz IS NULL AND ${ready}::timestamptz IS NULL))
        AND (COALESCE(ready_at,${ready}::timestamptz) IS NULL OR COALESCE(ready_at,${ready}::timestamptz) >= COALESCE(stop_at,${stop}::timestamptz))
        AND (kondisi_mesin_saat_lapor IS DISTINCT FROM 'BREAKDOWN / STOP TOTAL' OR ${status || 'OPEN'} <> 'CLOSED' OR COALESCE(ready_at,${ready}::timestamptz) IS NOT NULL)
      RETURNING *
    `;

    if (!updated.length) return NextResponse.json({error:'Periksa urutan waktu stop dan waktu siap produksi.'},{status:400});
    await syncSpkBadges();
    return NextResponse.json({ success: true, spk: updated[0] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui SPK';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
