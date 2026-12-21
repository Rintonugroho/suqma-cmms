import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageUsers } from '@/lib/roles';

function isPgErrorCode(err: unknown, code: string): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      String((err as { code?: unknown }).code) === code
  );
}

function parseOptionalNum(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(String(val).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

async function requireSystemAdmin() {
  const user = await getSessionUser();
  if (!user) {
    return {
      error: NextResponse.json(
        { error: 'Sesi login berakhir. Silakan login ulang.' },
        { status: 401 }
      ),
    };
  }
  if (!canManageUsers(user.role_akses, user.is_system_admin)) {
    return {
      error: NextResponse.json(
        { error: 'Akses khusus Admin Sistem untuk mengubah Master Data.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function GET(req: NextRequest) {
  try {
    const forContext = (req.nextUrl.searchParams.get('for') || '').trim().toLowerCase();
    const excludeNonOperational = forContext === 'spk';

    const [departemen, teknisi, equipmentSub] = await Promise.all([
      sql`SELECT id_departemen, nama_departemen FROM master_departemen ORDER BY id_departemen ASC`,
      sql`
        SELECT id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, aktif
        FROM master_teknisi
        WHERE aktif = TRUE
          AND COALESCE(is_field_technician, TRUE) = TRUE
          AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
        ORDER BY id_teknisi ASC
      `,
      excludeNonOperational
        ? sql`
            SELECT no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment
            FROM master_equipment_sub
            WHERE UPPER(TRIM(COALESCE(status_aset, 'ACTIVE'))) NOT IN ('ON_ORDER', 'INACTIVE')
            ORDER BY no_urut ASC, kode_equipment ASC, kode_sub_equipment ASC
          `
        : sql`
            SELECT no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment
            FROM master_equipment_sub
            ORDER BY no_urut ASC, kode_equipment ASC, kode_sub_equipment ASC
          `,
    ]);

    return NextResponse.json({ departemen, teknisi, equipmentSub });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireSystemAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const entity = String(body.entity || '').trim().toUpperCase();

    if (entity === 'ASET') {
      const grupEquipment = String(body.grup_equipment || '').trim();
      const kodeEquipment = String(body.kode_equipment || '').trim().toUpperCase();
      const equipment = String(body.equipment || '').trim();
      const kodeSubEquipment = String(body.kode_sub_equipment || '').trim().toUpperCase();
      const subEquipment = String(body.sub_equipment || '').trim();
      const rawUrut =
        body.no_urut !== undefined && String(body.no_urut).trim() !== ''
          ? Number(body.no_urut)
          : null;

      if (!kodeEquipment || !equipment || !kodeSubEquipment || !subEquipment) {
        return NextResponse.json(
          { error: 'Kode Equipment, Nama Equipment, Kode Sub-Equipment, dan Nama Sub-Equipment wajib diisi.' },
          { status: 400 }
        );
      }

      const dup = await sql`
        SELECT kode_sub_equipment
        FROM master_equipment_sub
        WHERE UPPER(TRIM(kode_sub_equipment)) = ${kodeSubEquipment}
        LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json(
          { error: `Kode Sub-Equipment "${kodeSubEquipment}" sudah terdaftar.` },
          { status: 409 }
        );
      }

      let noUrut = Number.isInteger(rawUrut) && (rawUrut as number) > 0 ? (rawUrut as number) : 0;
      if (!noUrut) {
        const maxRows = await sql`SELECT COALESCE(MAX(no_urut), 0)::int AS max_urut FROM master_equipment_sub`;
        noUrut = Number(maxRows[0]?.max_urut ?? 0) + 1;
      }

      const inserted = await sql`
        INSERT INTO master_equipment_sub (
          kode_sub_equipment, no_urut, grup_equipment, equipment, kode_equipment, sub_equipment
        ) VALUES (
          ${kodeSubEquipment},
          ${noUrut},
          ${grupEquipment || 'LAINNYA'},
          ${equipment},
          ${kodeEquipment},
          ${subEquipment}
        )
        RETURNING no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment
      `;

      return NextResponse.json(
        {
          success: true,
          row: inserted[0],
          message: `Aset ${equipment} — ${subEquipment} (${kodeSubEquipment}) berhasil ditambahkan.`,
        },
        { status: 201 }
      );
    }

    if (entity === 'DEPT') {
      const nama = String(body.nama_departemen || '').trim();
      if (!nama) {
        return NextResponse.json({ error: 'Nama departemen wajib diisi.' }, { status: 400 });
      }
      const dup = await sql`
        SELECT id_departemen FROM master_departemen
        WHERE LOWER(TRIM(nama_departemen)) = LOWER(${nama})
        LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json(
          { error: `Departemen "${nama}" sudah terdaftar.` },
          { status: 409 }
        );
      }
      const inserted = await sql`
        INSERT INTO master_departemen (nama_departemen)
        VALUES (${nama})
        RETURNING id_departemen, nama_departemen
      `;
      return NextResponse.json(
        {
          success: true,
          row: inserted[0],
          message: `Departemen "${nama}" berhasil ditambahkan.`,
        },
        { status: 201 }
      );
    }

    if (entity === 'TEMPLATE') {
      const kodeTask = String(body.kode_task || '').trim().toUpperCase();
      const kodeSubEquipment = String(body.kode_sub_equipment || '').trim();
      const frekuensi = String(body.frekuensi || '').trim();
      const kondisiMesin = body.kondisi_mesin ? String(body.kondisi_mesin).trim() : null;
      const pekerjaanPm = String(body.pekerjaan_pm || '').trim();
      const metode = body.metode_pemeriksaan ? String(body.metode_pemeriksaan).trim() : null;
      const kriteria = body.kriteria_standar ? String(body.kriteria_standar).trim() : null;
      const pelaksana = body.pelaksana_usulan ? String(body.pelaksana_usulan).trim() : null;
      const durasi = Math.max(0, Math.round(Number(body.durasi_estimasi_menit ?? 0) || 0));
      const personel = Math.max(1, Math.round(Number(body.jumlah_personel ?? 1) || 1));
      const isPredictive = Boolean(body.is_predictive);
      const parameterUkur = isPredictive && body.parameter_ukur ? String(body.parameter_ukur).trim() : null;
      const satuanUkur = isPredictive && body.satuan_ukur ? String(body.satuan_ukur).trim() : null;
      const aturanEval = ['MAX_ONLY', 'MIN_ONLY', 'RANGE'].includes(String(body.aturan_eval || '').toUpperCase())
        ? String(body.aturan_eval).toUpperCase()
        : 'MAX_ONLY';
      const batasMin = isPredictive ? parseOptionalNum(body.batas_min) : null;
      const batasWarn = isPredictive ? parseOptionalNum(body.batas_warning) : null;
      const batasMax = isPredictive ? parseOptionalNum(body.batas_max) : null;

      if (!kodeTask || !kodeSubEquipment || !frekuensi || !pekerjaanPm) {
        return NextResponse.json(
          { error: 'Kode Task, Sub-Equipment, Frekuensi, dan Pekerjaan PM wajib diisi.' },
          { status: 400 }
        );
      }

      const eqRows = await sql`
        SELECT kode_equipment, equipment, kode_sub_equipment, sub_equipment
        FROM master_equipment_sub
        WHERE kode_sub_equipment = ${kodeSubEquipment}
        LIMIT 1
      `;
      const eq = eqRows[0];
      if (!eq) {
        return NextResponse.json(
          { error: `Sub-Equipment "${kodeSubEquipment}" tidak ditemukan di Struktur Aset.` },
          { status: 400 }
        );
      }

      const dup = await sql`
        SELECT kode_task FROM master_task_list WHERE UPPER(TRIM(kode_task)) = ${kodeTask} LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json(
          { error: `Kode Task "${kodeTask}" sudah terdaftar.` },
          { status: 409 }
        );
      }

      const inserted = await sql`
        INSERT INTO master_task_list (
          kode_task, kode_equipment, equipment, kode_sub_equipment, sub_equipment,
          frekuensi, kondisi_mesin, pekerjaan_pm, metode_pemeriksaan, kriteria_standar,
          pelaksana_usulan, durasi_estimasi_menit, jumlah_personel,
          is_predictive, parameter_ukur, satuan_ukur,
          batas_min, batas_warning, batas_max, aturan_eval
        ) VALUES (
          ${kodeTask},
          ${String(eq.kode_equipment)},
          ${String(eq.equipment)},
          ${String(eq.kode_sub_equipment)},
          ${String(eq.sub_equipment)},
          ${frekuensi},
          ${kondisiMesin},
          ${pekerjaanPm},
          ${metode},
          ${kriteria},
          ${pelaksana},
          ${durasi},
          ${personel},
          ${isPredictive},
          ${parameterUkur},
          ${satuanUkur},
          ${batasMin},
          ${batasWarn},
          ${batasMax},
          ${aturanEval}
        )
        RETURNING kode_task, equipment, sub_equipment, frekuensi, kondisi_mesin, pekerjaan_pm
      `;

      return NextResponse.json(
        {
          success: true,
          row: inserted[0],
          message: `Template PM "${kodeTask}" berhasil ditambahkan.`,
        },
        { status: 201 }
      );
    }

    return NextResponse.json({ error: `Entitas master tidak dikenali: ${entity}` }, { status: 400 });
  } catch (error: unknown) {
    if (isPgErrorCode(error, '23505')) {
      return NextResponse.json({ error: 'Data duplikat terdeteksi pada kolom unik.' }, { status: 409 });
    }
    if (isPgErrorCode(error, '23503')) {
      return NextResponse.json(
        { error: 'Referensi relasi (Sub-Equipment atau Pelaksana Usulan) tidak valid di database.' },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : 'Gagal menambah master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireSystemAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const entity = String(body.entity || '').trim().toUpperCase();

    if (entity === 'ASET') {
      const kodeSub = String(body.kode_sub_equipment || '').trim();
      const grupEquipment = String(body.grup_equipment || '').trim();
      const kodeEquipment = String(body.kode_equipment || '').trim().toUpperCase();
      const equipment = String(body.equipment || '').trim();
      const subEquipment = String(body.sub_equipment || '').trim();
      const noUrut =
        body.no_urut !== undefined && String(body.no_urut).trim() !== ''
          ? Number(body.no_urut)
          : null;

      if (!kodeSub || !kodeEquipment || !equipment || !subEquipment) {
        return NextResponse.json(
          { error: 'Kode Sub-Equipment, Kode Equipment, Nama Equipment, dan Nama Sub-Equipment wajib diisi.' },
          { status: 400 }
        );
      }

      const updated = await sql`
        UPDATE master_equipment_sub
        SET
          no_urut = COALESCE(${Number.isInteger(noUrut) ? noUrut : null}::int, no_urut),
          grup_equipment = ${grupEquipment || 'LAINNYA'},
          kode_equipment = ${kodeEquipment},
          equipment = ${equipment},
          sub_equipment = ${subEquipment}
        WHERE kode_sub_equipment = ${kodeSub}
        RETURNING no_urut, grup_equipment, equipment, kode_equipment, sub_equipment, kode_sub_equipment
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: `Aset "${kodeSub}" tidak ditemukan.` }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        row: updated[0],
        message: `Struktur Aset ${kodeSub} berhasil diperbarui.`,
      });
    }

    if (entity === 'DEPT') {
      const idDept = Number(body.id_departemen);
      const nama = String(body.nama_departemen || '').trim();
      if (!idDept || !nama) {
        return NextResponse.json({ error: 'ID dan nama departemen wajib diisi.' }, { status: 400 });
      }
      const dup = await sql`
        SELECT id_departemen FROM master_departemen
        WHERE LOWER(TRIM(nama_departemen)) = LOWER(${nama})
          AND id_departemen <> ${idDept}
        LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json({ error: `Nama departemen "${nama}" sudah digunakan.` }, { status: 409 });
      }
      const updated = await sql`
        UPDATE master_departemen
        SET nama_departemen = ${nama}
        WHERE id_departemen = ${idDept}
        RETURNING id_departemen, nama_departemen
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: 'Departemen tidak ditemukan.' }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        row: updated[0],
        message: `Departemen berhasil diperbarui menjadi "${nama}".`,
      });
    }

    if (entity === 'TEKNISI') {
      const idTeknisi = Number(body.id_teknisi);
      const namaKaryawan = String(body.nama_karyawan || '').trim();
      const namaPanggilan = String(body.nama_panggilan || '').trim();
      const jabatanRole = String(body.jabatan_role || '').trim();
      const seksiLine = String(body.seksi_line || '').trim();
      const aktif = body.aktif !== undefined ? Boolean(body.aktif) : true;

      if (!idTeknisi || !namaKaryawan || !namaPanggilan) {
        return NextResponse.json(
          { error: 'ID Teknisi, Nama Karyawan, dan Nama Panggilan wajib diisi.' },
          { status: 400 }
        );
      }

      const dup = await sql`
        SELECT id_teknisi FROM master_teknisi
        WHERE LOWER(TRIM(nama_panggilan)) = LOWER(${namaPanggilan})
          AND id_teknisi <> ${idTeknisi}
        LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json(
          { error: `Nama panggilan "${namaPanggilan}" sudah dipakai personel lain.` },
          { status: 409 }
        );
      }

      const updated = await sql`
        UPDATE master_teknisi
        SET
          nama_karyawan = ${namaKaryawan},
          nama_panggilan = ${namaPanggilan},
          jabatan_role = ${jabatanRole || null},
          seksi_line = ${seksiLine || null},
          aktif = ${aktif}
        WHERE id_teknisi = ${idTeknisi}
        RETURNING id_teknisi, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, aktif
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: 'Data teknisi tidak ditemukan.' }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        row: updated[0],
        message: `Data teknisi "${namaKaryawan}" berhasil diperbarui.`,
      });
    }

    if (entity === 'TEMPLATE') {
      const kodeTask = String(body.kode_task || '').trim();
      const kodeSubEquipment = body.kode_sub_equipment ? String(body.kode_sub_equipment).trim() : null;
      const frekuensi = String(body.frekuensi || '').trim();
      const kondisiMesin = body.kondisi_mesin ? String(body.kondisi_mesin).trim() : null;
      const syncOpenJadwal = body.sync_open_jadwal !== false;
      const pekerjaanPm = String(body.pekerjaan_pm || '').trim();
      const metode = body.metode_pemeriksaan ? String(body.metode_pemeriksaan).trim() : null;
      const kriteria = body.kriteria_standar ? String(body.kriteria_standar).trim() : null;
      const pelaksana = body.pelaksana_usulan ? String(body.pelaksana_usulan).trim() : null;
      const durasi = Math.max(0, Math.round(Number(body.durasi_estimasi_menit ?? 0) || 0));
      const personel = Math.max(1, Math.round(Number(body.jumlah_personel ?? 1) || 1));
      const isPredictive = Boolean(body.is_predictive);
      const parameterUkur = isPredictive && body.parameter_ukur ? String(body.parameter_ukur).trim() : null;
      const satuanUkur = isPredictive && body.satuan_ukur ? String(body.satuan_ukur).trim() : null;
      const aturanEval = ['MAX_ONLY', 'MIN_ONLY', 'RANGE'].includes(String(body.aturan_eval || '').toUpperCase())
        ? String(body.aturan_eval).toUpperCase()
        : 'MAX_ONLY';
      const batasMin = isPredictive ? parseOptionalNum(body.batas_min) : null;
      const batasWarn = isPredictive ? parseOptionalNum(body.batas_warning) : null;
      const batasMax = isPredictive ? parseOptionalNum(body.batas_max) : null;

      if (!kodeTask || !frekuensi || !pekerjaanPm) {
        return NextResponse.json(
          { error: 'Kode Task, Frekuensi, dan Pekerjaan PM wajib diisi.' },
          { status: 400 }
        );
      }

      let eqKode: string | null = null;
      let eqName: string | null = null;
      let subKode: string | null = null;
      let subName: string | null = null;
      if (kodeSubEquipment) {
        const eqRows = await sql`
          SELECT kode_equipment, equipment, kode_sub_equipment, sub_equipment
          FROM master_equipment_sub
          WHERE kode_sub_equipment = ${kodeSubEquipment}
          LIMIT 1
        `;
        if (!eqRows[0]) {
          return NextResponse.json(
            { error: `Sub-Equipment "${kodeSubEquipment}" tidak ditemukan di Struktur Aset.` },
            { status: 400 }
          );
        }
        eqKode = String(eqRows[0].kode_equipment);
        eqName = String(eqRows[0].equipment);
        subKode = String(eqRows[0].kode_sub_equipment);
        subName = String(eqRows[0].sub_equipment);
      }

      const updated = await sql`
        UPDATE master_task_list
        SET
          kode_equipment = COALESCE(${eqKode}::text, kode_equipment),
          equipment = COALESCE(${eqName}::text, equipment),
          kode_sub_equipment = COALESCE(${subKode}::text, kode_sub_equipment),
          sub_equipment = COALESCE(${subName}::text, sub_equipment),
          frekuensi = ${frekuensi},
          kondisi_mesin = ${kondisiMesin},
          pekerjaan_pm = ${pekerjaanPm},
          metode_pemeriksaan = ${metode},
          kriteria_standar = ${kriteria},
          pelaksana_usulan = ${pelaksana},
          durasi_estimasi_menit = ${durasi},
          jumlah_personel = ${personel},
          is_predictive = ${isPredictive},
          parameter_ukur = ${parameterUkur},
          satuan_ukur = ${satuanUkur},
          batas_min = ${batasMin},
          batas_warning = ${batasWarn},
          batas_max = ${batasMax},
          aturan_eval = ${aturanEval}
        WHERE kode_task = ${kodeTask}
        RETURNING kode_task, equipment, sub_equipment, frekuensi, kondisi_mesin, pekerjaan_pm
      `;
      if (!updated[0]) {
        return NextResponse.json({ error: `Template PM "${kodeTask}" tidak ditemukan.` }, { status: 404 });
      }

      let syncedCount = 0;
      if (syncOpenJadwal) {
        const synced = await sql`
          UPDATE jadwal_pm
          SET
            maintenance_task = ${pekerjaanPm},
            kondisi_mesin = COALESCE(${kondisiMesin}::text, kondisi_mesin),
            durasi_menit = ${durasi},
            responsible_party = COALESCE(${pelaksana}::text, responsible_party)
          WHERE kode_task = ${kodeTask}
            AND LOWER(TRIM(COALESCE(status, 'open'))) = 'open'
          RETURNING id_jadwal
        `;
        syncedCount = synced.length;
      }

      return NextResponse.json({
        success: true,
        row: updated[0],
        message: syncOpenJadwal
          ? `Template PM "${kodeTask}" diperbarui (${syncedCount} jadwal Open ikut disinkronkan).`
          : `Template PM "${kodeTask}" berhasil diperbarui.`,
      });
    }

    return NextResponse.json({ error: `Entitas master tidak dikenali: ${entity}` }, { status: 400 });
  } catch (error: unknown) {
    if (isPgErrorCode(error, '23505')) {
      return NextResponse.json({ error: 'Data duplikat terdeteksi pada kolom unik.' }, { status: 409 });
    }
    if (isPgErrorCode(error, '23503')) {
      return NextResponse.json(
        {
          error:
            'Tidak dapat mengubah kode/nama yang masih terikat pada jadwal PM atau template PM. Gunakan nilai yang valid.',
        },
        { status: 409 }
      );
    }
    const message = error instanceof Error ? error.message : 'Gagal memperbarui master data';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
