import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { syncSpkBadges } from '@/lib/notify';
import { getSessionUser } from '@/lib/auth';
import { prepareSpkTimes } from '@/lib/spk-update-time';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  try {
    const user = await getSessionUser();
    if (!user) return fail('Silakan login ulang.', 401);
    const id = Number((await params).id);
    if (!Number.isSafeInteger(id)) return fail('Nomor SPK tidak valid.', 400);
    const body = await req.json();
    const [old] = await sql`SELECT *, xmin::text AS version FROM spk_corrective WHERE id_spk = ${id}`;
    if (!old) return fail('SPK tidak ditemukan.', 404);
    const admin = user.role_akses === 'ADMIN';
    const people = String(old.teknisi || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!admin && people.length && !people.includes(user.nama_panggilan.trim().toLowerCase())) return fail('SPK telah ditugaskan kepada teknisi lain.', 403);
    const conflict = 'SPK berubah sejak dibuka. Muat ulang sebelum menyimpan.';
    if (body.version && body.version !== old.version) return fail(conflict, 409);
    const status = body.status ?? old.status;
    if (!['OPEN', 'IN PROGRESS', 'PENDING PART', 'CLOSED'].includes(status)) return fail('Status SPK tidak valid.', 400);
    let update;
    try { update = prepareSpkTimes(old, body, admin); }
    catch (e) { return fail(e instanceof Error ? e.message : 'Periksa waktu SPK.', 400); }
    const { times, corrections, date, clock, shift, repair, part, down } = update;
    const audit = Object.keys(corrections).length > 0;
    const args: unknown[] = [id, old.version, body.teknisi ?? old.teknisi ?? user.nama_panggilan,
      body.action ?? old.action, body.sparepart_dipakai ?? old.sparepart_dipakai, status,
      times.stop_at, times.ready_at, times.start_perbaikan, times.selesai_perbaikan,
      times.waktu_datang_part, times.selesai_pasang_part, body.apakah_menunggu_part ?? old.apakah_menunggu_part,
      repair ?? 0, part ?? 0, down ?? 0, date, clock || null, shift, update.changed];
    const mutation = `UPDATE spk_corrective SET teknisi=$3, action=$4, sparepart_dipakai=$5, status=$6,
      stop_at=CASE WHEN 'stop_at'=ANY($20::text[]) THEN $7::timestamptz ELSE stop_at END, ready_at=CASE WHEN 'ready_at'=ANY($20::text[]) THEN $8::timestamptz ELSE ready_at END, start_perbaikan=CASE WHEN 'start_perbaikan'=ANY($20::text[]) THEN $9::timestamptz ELSE start_perbaikan END, selesai_perbaikan=CASE WHEN 'selesai_perbaikan'=ANY($20::text[]) THEN $10::timestamptz ELSE selesai_perbaikan END,
      waktu_datang_part=CASE WHEN 'waktu_datang_part'=ANY($20::text[]) THEN $11::timestamptz ELSE waktu_datang_part END, selesai_pasang_part=CASE WHEN 'selesai_pasang_part'=ANY($20::text[]) THEN $12::timestamptz ELSE selesai_pasang_part END, apakah_menunggu_part=$13,
      waktu_perbaikan_menit=$14, total_waktu_pasang_part_menit=$15, total_downtime_menit=$16,
      tanggal=$17, jam_kejadian=$18, shift=$19 WHERE id_spk=$1 AND xmin::text=$2 RETURNING *, xmin::text AS version`;
    const query = audit ? `WITH saved AS (${mutation}), audit AS (
      INSERT INTO spk_time_corrections (id_spk, corrected_by, reason, changes)
      SELECT id_spk, $21, $22, $23::jsonb FROM saved) SELECT * FROM saved` : mutation;
    if (audit) args.push(user.nama_panggilan, String(body.alasan_koreksi).trim(), JSON.stringify(corrections));
    const rows = await sql.query(query, args);
    if (!rows.length) return fail(conflict, 409);
    await syncSpkBadges().catch(e => console.error('Sinkronisasi badge SPK tertunda', e));
    return NextResponse.json({ success: true, spk: rows[0] });
  } catch (e) {
    if ((e as {code?: string}).code === '42P01') return fail('Riwayat koreksi belum tersedia. Terapkan migrasi spk_time_corrections sebelum koreksi.', 503);
    console.error('Gagal menyimpan SPK', e);
    return fail('Gagal menyimpan perubahan SPK.', 500);
  }
}
