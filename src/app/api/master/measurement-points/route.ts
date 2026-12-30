import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageUsers } from '@/lib/roles';

function parseOptionalNumber(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(String(val).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function parsePositiveInt(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseSortOrder(val: unknown): number {
  if (val === null || val === undefined || String(val).trim() === '') return 50;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : 50;
}

async function requireSystemAdmin() {
  const user = await getSessionUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 }),
    };
  }
  if (!canManageUsers(user.role_akses, user.is_system_admin)) {
    return {
      error: NextResponse.json(
        { error: 'Akses khusus Admin Sistem untuk mengubah titik ukur & batas PM.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const kodeTask = String(req.nextUrl.searchParams.get('kode_task') || '').trim();
    if (!kodeTask) {
      return NextResponse.json({ error: 'Parameter kode_task wajib diisi.' }, { status: 400 });
    }

    const [taskRows, points] = await Promise.all([
      sql`
        SELECT
          kode_task, equipment, sub_equipment, frekuensi, kondisi_mesin,
          pekerjaan_pm, metode_pemeriksaan, kriteria_standar, pelaksana_usulan,
          durasi_estimasi_menit, jumlah_personel,
          COALESCE(is_predictive, FALSE) AS is_predictive,
          parameter_ukur, satuan_ukur, batas_min, batas_warning, batas_max, aturan_eval
        FROM master_task_list
        WHERE kode_task = ${kodeTask}
        LIMIT 1
      `,
      sql`
        SELECT
          id_point, kode_task, point_key, point_label, group_label, unit,
          batas_min, batas_warning, batas_max, aturan_eval,
          is_primary, is_required, allow_na, sort_order
        FROM pm_measurement_points
        WHERE kode_task = ${kodeTask}
        ORDER BY sort_order ASC, id_point ASC
      `.catch(() => []),
    ]);

    if (!taskRows[0]) {
      return NextResponse.json({ error: `Template PM "${kodeTask}" tidak ditemukan.` }, { status: 404 });
    }

    return NextResponse.json(
      { task: taskRows[0], points },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat titik ukur PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireSystemAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const kodeTask = String(body.kode_task || '').trim();
    const rawKey = String(body.point_key || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const pointLabel = String(body.point_label || '').trim();
    const groupLabel = body.group_label ? String(body.group_label).trim() : null;
    const unit = String(body.unit || '').trim();
    const aturanEval = ['MAX_ONLY', 'MIN_ONLY', 'RANGE', 'INFO_ONLY'].includes(String(body.aturan_eval || '').toUpperCase())
      ? String(body.aturan_eval).toUpperCase()
      : 'MAX_ONLY';

    const isInfoOnly = aturanEval === 'INFO_ONLY';
    const batasMin = isInfoOnly ? null : parseOptionalNumber(body.batas_min);
    const batasWarn = isInfoOnly ? null : parseOptionalNumber(body.batas_warning);
    const batasMax = isInfoOnly ? null : parseOptionalNumber(body.batas_max);

    if (!kodeTask || !rawKey || !/[A-Z0-9]/.test(rawKey) || !pointLabel || !unit) {
      return NextResponse.json(
        { error: 'Kode Task, Key Titik (minimal 1 huruf/angka), Label Titik, dan Satuan wajib diisi.' },
        { status: 400 }
      );
    }
    if (Number.isNaN(batasMin) || Number.isNaN(batasWarn) || Number.isNaN(batasMax)) {
      return NextResponse.json({ error: 'Batas Min / Warning / Max harus berupa angka valid atau kosong.' }, { status: 400 });
    }

    const taskCheck = await sql`
      SELECT kode_task
      FROM master_task_list
      WHERE kode_task = ${kodeTask}
      LIMIT 1
    `;
    if (!taskCheck[0]) {
      return NextResponse.json(
        { error: `Template PM "${kodeTask}" tidak ditemukan.` },
        { status: 404 }
      );
    }

    const isPrimary = isInfoOnly ? false : Boolean(body.is_primary);
    const isRequired = body.is_required !== false;
    const allowNa = body.allow_na !== false;
    const sortOrder = parseSortOrder(body.sort_order);

    const inserted = await sql`
      INSERT INTO pm_measurement_points (
        kode_task, point_key, point_label, group_label, unit,
        batas_min, batas_warning, batas_max, aturan_eval,
        is_primary, is_required, allow_na, sort_order
      ) VALUES (
        ${kodeTask}, ${rawKey}, ${pointLabel}, ${groupLabel}, ${unit},
        ${batasMin}, ${batasWarn}, ${batasMax}, ${aturanEval},
        ${isPrimary}, ${isRequired}, ${allowNa}, ${sortOrder}
      )
      RETURNING *
    `;

    await sql`
      UPDATE master_task_list
      SET is_predictive = TRUE
      WHERE kode_task = ${kodeTask}
        AND COALESCE(is_predictive, FALSE) = FALSE
    `;

    return NextResponse.json(
      { success: true, point: inserted[0], message: `Titik ukur "${pointLabel}" berhasil ditambahkan.` },
      { status: 201 }
    );
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && String((error as { code?: unknown }).code) === '23505') {
      return NextResponse.json({ error: 'Key titik ukur sudah ada pada task ini.' }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : 'Gagal menambah titik ukur';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireSystemAdmin();
    if (auth.error) return auth.error;

    const body = await req.json();
    const idPoint = parsePositiveInt(body.id_point);
    const pointLabel = String(body.point_label || '').trim();
    const groupLabel = body.group_label ? String(body.group_label).trim() : null;
    const unit = String(body.unit || '').trim();
    const aturanEval = ['MAX_ONLY', 'MIN_ONLY', 'RANGE', 'INFO_ONLY'].includes(String(body.aturan_eval || '').toUpperCase())
      ? String(body.aturan_eval).toUpperCase()
      : 'MAX_ONLY';

    const isInfoOnly = aturanEval === 'INFO_ONLY';
    const batasMin = isInfoOnly ? null : parseOptionalNumber(body.batas_min);
    const batasWarn = isInfoOnly ? null : parseOptionalNumber(body.batas_warning);
    const batasMax = isInfoOnly ? null : parseOptionalNumber(body.batas_max);

    if (!idPoint || !pointLabel || !unit) {
      return NextResponse.json({ error: 'ID Titik (bilangan bulat positif), Label Titik, dan Satuan wajib diisi.' }, { status: 400 });
    }
    if (Number.isNaN(batasMin) || Number.isNaN(batasWarn) || Number.isNaN(batasMax)) {
      return NextResponse.json({ error: 'Batas Min / Warning / Max harus berupa angka valid atau kosong.' }, { status: 400 });
    }

    const isPrimary = isInfoOnly ? false : Boolean(body.is_primary);
    const isRequired = body.is_required !== false;
    const allowNa = body.allow_na !== false;
    const sortOrder = parseSortOrder(body.sort_order);

    const updated = await sql`
      UPDATE pm_measurement_points
      SET
        point_label = ${pointLabel},
        group_label = ${groupLabel},
        unit = ${unit},
        batas_min = ${batasMin},
        batas_warning = ${batasWarn},
        batas_max = ${batasMax},
        aturan_eval = ${aturanEval},
        is_primary = ${isPrimary},
        is_required = ${isRequired},
        allow_na = ${allowNa},
        sort_order = ${sortOrder}
      WHERE id_point = ${idPoint}
      RETURNING *
    `;

    if (!updated[0]) {
      return NextResponse.json({ error: 'Titik ukur tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      point: updated[0],
      message: `Titik ukur "${pointLabel}" berhasil diperbarui.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui titik ukur';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireSystemAdmin();
    if (auth.error) return auth.error;

    const idPoint = parsePositiveInt(req.nextUrl.searchParams.get('id_point'));
    if (!idPoint) {
      return NextResponse.json({ error: 'Parameter id_point harus berupa bilangan bulat positif.' }, { status: 400 });
    }

    const deleted = await sql`
      DELETE FROM pm_measurement_points
      WHERE id_point = ${idPoint}
      RETURNING id_point, point_label
    `;
    if (!deleted[0]) {
      return NextResponse.json({ error: 'Titik ukur tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Titik ukur "${deleted[0].point_label}" berhasil dihapus.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus titik ukur';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
