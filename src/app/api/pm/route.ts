import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { notifyNewSpk } from '@/lib/notify';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date') || '2027-01-04';
    const requestedPic = searchParams.get('pic') || 'ALL';
    const freq = searchParams.get('freq') || 'NON_HARIAN';

    const effectivePic = user.role_akses === 'ADMIN' ? requestedPic : user.nama_panggilan;

    const rows = await sql`
      SELECT
        j.id_jadwal, j.week_no, j.date, j.day, j.grup_equipment,
        j.kode_equipment, j.equipment, j.kode_sub_equipment, j.sub_equipment,
        j.kode_task, j.maintenance_task, j.frequency, j.kondisi_mesin,
        j.durasi_menit, j.responsible_party, j.comment, j.status,
        t.metode_pemeriksaan, t.kriteria_standar
      FROM jadwal_pm j
      LEFT JOIN master_task_list t ON j.kode_task = t.kode_task
      WHERE j.date = ${date}::date
        AND (${effectivePic} = 'ALL' OR j.responsible_party = ${effectivePic})
        AND (
          ${freq} = 'ALL'
          OR (${freq} = 'NON_HARIAN' AND LOWER(j.frequency) <> 'harian')
          OR (${freq} = 'HARIAN' AND LOWER(j.frequency) = 'harian')
        )
      ORDER BY j.kode_equipment, j.kode_task
      LIMIT 400
    `;

    return NextResponse.json({ data: rows });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat jadwal PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const body = await req.json();
    const { mode, id_jadwal, kode_equipment, new_pic, hasil, comment, create_spk_ng } = body;

    if (mode === 'REASSIGN_SINGLE') {
      if (user.role_akses !== 'ADMIN') {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengubah PIC PM.' }, { status: 403 });
      }
      await sql`
        UPDATE jadwal_pm
        SET responsible_party = ${String(new_pic)}
        WHERE id_jadwal = ${Number(id_jadwal)}
      `;
      return NextResponse.json({ success: true, message: `PIC jadwal PM diubah ke ${new_pic}.` });
    }

    if (mode === 'REASSIGN_EQUIPMENT') {
      if (user.role_akses !== 'ADMIN') {
        return NextResponse.json({ error: 'Hanya Admin yang dapat mengalokasikan PIC mesin.' }, { status: 403 });
      }
      if (!kode_equipment || !new_pic) {
        return NextResponse.json({ error: 'Pilih equipment dan teknisi PIC tujuan.' }, { status: 400 });
      }

      await sql`
        UPDATE master_task_list
        SET pelaksana_usulan = ${String(new_pic)}
        WHERE kode_equipment = ${String(kode_equipment)}
      `;
      const updatedJadwal = await sql`
        UPDATE jadwal_pm
        SET responsible_party = ${String(new_pic)}
        WHERE kode_equipment = ${String(kode_equipment)}
          AND LOWER(TRIM(COALESCE(status, 'open'))) = 'open'
        RETURNING id_jadwal
      `;

      return NextResponse.json({
        success: true,
        message: `PIC mesin ${kode_equipment} berhasil diubah ke ${new_pic} (${updatedJadwal.length} jadwal Open diperbarui).`,
      });
    }

    const updated = await sql`
      UPDATE jadwal_pm
      SET
        status = ${hasil === 'NG' ? 'NG - Escalated' : 'Closed'},
        comment = ${comment ? `[${user.nama_panggilan}] ${comment}` : `[${user.nama_panggilan}] OK`}
      WHERE id_jadwal = ${Number(id_jadwal)}
        AND (${user.role_akses === 'ADMIN'} OR responsible_party = ${user.nama_panggilan})
      RETURNING *
    `;

    const pmRow = updated[0];
    if (!pmRow) {
      return NextResponse.json({ error: 'Jadwal PM tidak ditemukan atau bukan tugas Anda.' }, { status: 403 });
    }

    let createdSpk = null;

    if (hasil === 'NG' && create_spk_ng) {
      const masalahText = `[TEMUAN NG PM ${pmRow.kode_task}] ${pmRow.maintenance_task} | Catatan: ${comment || '-'}`;
      const requesterText = `PM Inspection (${user.nama_panggilan})`;

      const spkRes = await sql`
        WITH next_num AS (
          SELECT COALESCE(MAX(no_spk), 0) + 1 AS next_no FROM spk_corrective
        )
        INSERT INTO spk_corrective (
          no_spk, timestamp_input, departemen, shift, tanggal, jam_kejadian,
          requester, grup_equipment, equipment, sub_equipment, kode_sub_equipment,
          kondisi_mesin_saat_lapor, masalah, teknisi, status, jenis_spk
        )
        SELECT
          next_no, NOW(), '6. Maintenance', '1', CURRENT_DATE, LOCALTIME(0),
          ${requesterText},
          ${pmRow.grup_equipment}, ${pmRow.equipment}, ${pmRow.sub_equipment},
          ${pmRow.kode_sub_equipment}, 'RUNNING ABNORMAL / MASIH JALAN',
          ${masalahText},
          ${user.nama_panggilan}, 'OPEN', 'CORRECTIVE'
        FROM next_num
        RETURNING no_spk, tanggal, jam_kejadian
      `;
      const spkRow = spkRes[0];
      createdSpk = spkRow?.no_spk;

      if (spkRow) {
        await notifyNewSpk({
          no_spk: spkRow.no_spk,
          tanggal: spkRow.tanggal,
          jam_kejadian: spkRow.jam_kejadian,
          departemen: '6. Maintenance',
          shift: '1',
          requester: requesterText,
          equipment: pmRow.equipment,
          sub_equipment: pmRow.sub_equipment,
          kondisi_mesin_saat_lapor: 'RUNNING ABNORMAL / MASIH JALAN',
          masalah: masalahText,
        });
      }
    }

    return NextResponse.json({ success: true, pm: pmRow, escalatedNoSpk: createdSpk });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal update PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
