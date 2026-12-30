import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { syncSpkBadges } from '@/lib/notify';
import { getSessionUser } from '@/lib/auth';
import { canExecuteMaintenance, isCmmsAdmin, canDeleteSpk } from '@/lib/roles';
import { prepareSpkTimes } from '@/lib/spk-update-time';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  try {
    const user = await getSessionUser();
    if (!user) return fail('Silakan login ulang.', 401);
    if (!canExecuteMaintenance(user.role_akses)) {
      return fail('Peran akun Anda tidak memiliki akses mengubah tiket SPK.', 403);
    }

    const id = Number((await params).id);
    if (!Number.isSafeInteger(id)) return fail('Nomor SPK tidak valid.', 400);
    const body = await req.json();

    const [old] = await sql`SELECT *, xmin::text AS version FROM spk_corrective WHERE id_spk = ${id}`;
    if (!old) return fail('SPK tidak ditemukan.', 404);

    const admin = isCmmsAdmin(user.role_akses);
    const conflict = 'SPK berubah sejak dibuka. Muat ulang sebelum menyimpan.';
    if (body.version && body.version !== old.version) return fail(conflict, 409);

    // Mode khusus Penugasan Teknisi (Dispatcher: Supervisor / Manager / Plant Manager)
    if (String(body.action_mode || '').toUpperCase() === 'ASSIGN') {
      if (!admin) {
        return fail('Hanya Staff/Supervisor, Manager Maintenance, atau Plant Manager yang dapat menugaskan teknisi.', 403);
      }
      if (String(old.status || '').toUpperCase() === 'CLOSED') {
        return fail('SPK yang sudah CLOSED tidak dapat diubah penugasannya.', 400);
      }

      const rawList: string[] = Array.isArray(body.teknisi_list)
        ? body.teknisi_list.map((v: unknown) => String(v || '').trim()).filter(Boolean)
        : String(body.teknisi || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      const uniqueNames = Array.from(new Set(rawList));
      if (uniqueNames.length > 0) {
        const lowerNames = uniqueNames.map((n) => n.toLowerCase());
        const matchedTechs = await sql`
          SELECT nama_panggilan, nama_karyawan
          FROM master_teknisi
          WHERE aktif = TRUE
            AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
            AND (
              LOWER(TRIM(COALESCE(nama_panggilan, ''))) = ANY(${lowerNames}::text[])
              OR LOWER(TRIM(COALESCE(nama_karyawan, ''))) = ANY(${lowerNames}::text[])
            )
        `;
        const validSet = new Set<string>();
        for (const t of matchedTechs) {
          if (t.nama_panggilan) validSet.add(String(t.nama_panggilan).trim().toLowerCase());
          if (t.nama_karyawan) validSet.add(String(t.nama_karyawan).trim().toLowerCase());
        }
        const invalidNames = uniqueNames.filter((n) => !validSet.has(n.toLowerCase()));
        if (invalidNames.length > 0) {
          return fail(
            `Teknisi tidak ditemukan atau tidak aktif di master_teknisi: ${invalidNames.join(', ')}.`,
            400
          );
        }
      }
      const nextTeknisi = uniqueNames.length > 0 ? uniqueNames.join(', ') : null;

      const rows = await sql.query(
        `UPDATE spk_corrective
         SET teknisi = $3
         WHERE id_spk = $1 AND xmin::text = $2
         RETURNING *, xmin::text AS version`,
        [id, old.version, nextTeknisi]
      );
      if (!rows.length) return fail(conflict, 409);

      const oldSet = new Set(
        String(old.teknisi || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );
      const newlyAssigned = uniqueNames.filter((n) => !oldSet.has(n.toLowerCase()));

      await syncSpkBadges(
        newlyAssigned.length > 0
          ? {
              no_spk: rows[0].no_spk,
              assignedTo: newlyAssigned.join(', '),
              equipment: rows[0].equipment,
              sub_equipment: rows[0].sub_equipment,
              kondisi_mesin_saat_lapor: rows[0].kondisi_mesin_saat_lapor,
              masalah: rows[0].masalah,
            }
          : undefined
      ).catch((e) => console.error('Sinkronisasi badge SPK tertunda', e));

      return NextResponse.json({
        success: true,
        spk: rows[0],
        message: nextTeknisi
          ? `SPK #${rows[0].no_spk} ditugaskan ke ${nextTeknisi}.`
          : `Penugasan teknisi pada SPK #${rows[0].no_spk} dikosongkan (kembali ke Belum Ada Teknisi).`,
      });
    }

    const oldStatusNorm = String(old.status || 'OPEN').trim().toUpperCase();
    if (!admin && oldStatusNorm === 'CLOSED') {
      return fail('SPK yang sudah CLOSED hanya dapat dibuka kembali atau diubah oleh Admin/Supervisor.', 403);
    }

    const people = String(old.teknisi || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const userNames = [user.nama_panggilan, user.nama_karyawan]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter(Boolean);
    if (!admin && people.length && !people.some((p) => userNames.includes(p))) {
      return fail('SPK telah ditugaskan kepada teknisi lain.', 403);
    }

    const status = body.status ?? old.status;
    if (!['OPEN', 'IN PROGRESS', 'PENDING PART', 'CLOSED'].includes(status)) {
      return fail('Status SPK tidak valid.', 400);
    }

    let update;
    try {
      update = prepareSpkTimes(old, body, admin);
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'Periksa waktu SPK.', 400);
    }

    const { times, corrections, date, clock, shift, repair, part, down } = update;
    const audit = Object.keys(corrections).length > 0;
    const nextStatusNorm = String(status).trim().toUpperCase();
    const nextTeknisi = admin
      ? (body.teknisi ?? old.teknisi ?? user.nama_panggilan)
      : people.length > 0
        ? old.teknisi
        : user.nama_panggilan;
    const nextMenungguPart =
      nextStatusNorm === 'PENDING PART'
        ? 'Y'
        : nextStatusNorm === 'CLOSED' || nextStatusNorm === 'IN PROGRESS' || nextStatusNorm === 'OPEN'
          ? 'T'
          : (body.apakah_menunggu_part ?? old.apakah_menunggu_part);
    const nextClosedAt =
      nextStatusNorm === 'CLOSED'
        ? old.closed_at
          ? new Date(old.closed_at).toISOString()
          : new Date().toISOString()
        : null;
    const nextFailureCategory =
      body.failure_category !== undefined
        ? String(body.failure_category || '').trim() || null
        : old.failure_category ?? null;
    const nextRootCause =
      body.root_cause !== undefined
        ? String(body.root_cause || '').trim() || null
        : old.root_cause ?? null;

    const args: unknown[] = [
      id,
      old.version,
      nextTeknisi,
      body.action ?? old.action,
      body.sparepart_dipakai ?? old.sparepart_dipakai,
      status,
      times.stop_at,
      times.ready_at,
      times.start_perbaikan,
      times.selesai_perbaikan,
      times.waktu_datang_part,
      times.selesai_pasang_part,
      nextMenungguPart,
      repair ?? null,
      part ?? null,
      down ?? null,
      date,
      clock || null,
      shift,
      update.changed,
      nextClosedAt,
      nextFailureCategory,
      nextRootCause,
    ];
    const mutation = `UPDATE spk_corrective SET teknisi=$3, action=$4, sparepart_dipakai=$5, status=$6,
      stop_at=CASE WHEN 'stop_at'=ANY($20::text[]) THEN $7::timestamptz ELSE stop_at END, ready_at=CASE WHEN 'ready_at'=ANY($20::text[]) THEN $8::timestamptz ELSE ready_at END, start_perbaikan=CASE WHEN 'start_perbaikan'=ANY($20::text[]) THEN $9::timestamptz ELSE start_perbaikan END, selesai_perbaikan=CASE WHEN 'selesai_perbaikan'=ANY($20::text[]) THEN $10::timestamptz ELSE selesai_perbaikan END,
      waktu_datang_part=CASE WHEN 'waktu_datang_part'=ANY($20::text[]) THEN $11::timestamptz ELSE waktu_datang_part END, selesai_pasang_part=CASE WHEN 'selesai_pasang_part'=ANY($20::text[]) THEN $12::timestamptz ELSE selesai_pasang_part END, apakah_menunggu_part=$13,
      waktu_perbaikan_menit=$14, total_waktu_pasang_part_menit=$15, total_downtime_menit=$16,
      tanggal=$17, jam_kejadian=$18, shift=$19, closed_at=$21::timestamptz, failure_category=$22, root_cause=$23
      WHERE id_spk=$1 AND xmin::text=$2 RETURNING *, xmin::text AS version`;
    const query = audit
      ? `WITH saved AS (${mutation}), audit AS (
      INSERT INTO spk_time_corrections (id_spk, corrected_by, reason, changes)
      SELECT id_spk, $24, $25, $26::jsonb FROM saved) SELECT * FROM saved`
      : mutation;
    if (audit) args.push(user.nama_panggilan, String(body.alasan_koreksi).trim(), JSON.stringify(corrections));
    const rows = await sql.query(query, args);
    if (!rows.length) return fail(conflict, 409);

    if (oldStatusNorm !== nextStatusNorm) {
      await sql`
        INSERT INTO spk_status_history (id_spk, from_status, to_status, changed_at, changed_by, note)
        VALUES (
          ${id},
          ${oldStatusNorm},
          ${nextStatusNorm},
          NOW(),
          ${user.nama_panggilan},
          ${body.action ? String(body.action).trim().slice(0, 240) : null}
        )
      `.catch((e) => console.error('Gagal catat spk_status_history', e));
    }

    await syncSpkBadges().catch((e) => console.error('Sinkronisasi badge SPK tertunda', e));
    return NextResponse.json({ success: true, spk: rows[0] });
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') {
      return fail(
        'Riwayat koreksi belum tersedia. Terapkan migrasi spk_time_corrections sebelum koreksi.',
        503
      );
    }
    console.error('Gagal menyimpan SPK', e);
    return fail('Gagal menyimpan perubahan SPK.', 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  try {
    const user = await getSessionUser();
    if (!user) return fail('Silakan login ulang.', 401);
    if (!canDeleteSpk(user.role_akses, user.is_system_admin)) {
      return fail('Hanya Admin Sistem CMMS yang dapat menghapus SPK.', 403);
    }

    const id = Number((await params).id);
    if (!Number.isSafeInteger(id)) return fail('ID SPK tidak valid.', 400);

    const [old] = await sql`
      SELECT id_spk, no_spk, equipment, sub_equipment, requester, status
      FROM spk_corrective
      WHERE id_spk = ${id}
      LIMIT 1
    `;
    if (!old) return fail('SPK tidak ditemukan atau sudah dihapus.', 404);

    // Pengaman: cegah hapus jika SPK sudah dipakai di transaksi sparepart, PP, atau PO
    const [txRef, prRef, poRef] = await Promise.all([
      sql`SELECT COUNT(*)::int AS cnt FROM part_transactions WHERE no_spk = ${old.no_spk}`.catch(() => [{ cnt: 0 }]),
      sql`SELECT COUNT(*)::int AS cnt FROM purchase_requests WHERE no_spk = ${old.no_spk}`.catch(() => [{ cnt: 0 }]),
      sql`SELECT COUNT(*)::int AS cnt FROM purchase_orders_monitoring WHERE no_spk = ${old.no_spk}`.catch(() => [{ cnt: 0 }]),
    ]);

    const txCnt = Number(txRef[0]?.cnt ?? 0);
    const prCnt = Number(prRef[0]?.cnt ?? 0);
    const poCnt = Number(poRef[0]?.cnt ?? 0);
    if (txCnt > 0 || prCnt > 0 || poCnt > 0) {
      const refs = [
        txCnt > 0 ? `${txCnt} transaksi sparepart` : '',
        prCnt > 0 ? `${prCnt} item PP` : '',
        poCnt > 0 ? `${poCnt} item PO` : '',
      ]
        .filter(Boolean)
        .join(', ');
      return fail(
        `SPK #${old.no_spk} tidak dapat dihapus karena sudah terhubung ke ${refs}.`,
        409
      );
    }

    // Hapus riwayat koreksi waktu (jika tabel ada) agar tidak terhalang FK
    await sql`DELETE FROM spk_time_corrections WHERE id_spk = ${id}`.catch((err: unknown) => {
      if ((err as { code?: string })?.code !== '42P01') throw err;
    });

    const deleted = await sql`
      DELETE FROM spk_corrective
      WHERE id_spk = ${id}
      RETURNING id_spk, no_spk, equipment
    `;
    if (!deleted.length) return fail('SPK gagal dihapus.', 404);

    await syncSpkBadges().catch((e) => console.error('Sinkronisasi badge SPK tertunda', e));

    return NextResponse.json({
      success: true,
      deleted: deleted[0],
      message: `SPK #${old.no_spk} (${old.equipment}) berhasil dihapus.`,
    });
  } catch (e) {
    console.error('Gagal menghapus SPK', e);
    return fail('Gagal menghapus SPK.', 500);
  }
}
