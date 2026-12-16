import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, getSessionUser } from '@/lib/auth';
import { normalizeRole } from '@/lib/roles';
import { isPgPermissionError } from '@/lib/ddlSafe';

const MAX_SIGNATURE_LENGTH = 260_000;

let sigSchemaReady: Promise<void> | null = null;

async function ensureSignatureColumn(): Promise<void> {
  await ensureUserSchema();
  if (!sigSchemaReady) {
    sigSchemaReady = (async () => {
      await sql`
        ALTER TABLE master_teknisi
        ADD COLUMN IF NOT EXISTS signature_url TEXT
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      sigSchemaReady = null;
      throw err;
    });
  }
  return sigSchemaReady;
}

function canManageOtherSignatures(roleAkses: string | null | undefined): boolean {
  const r = normalizeRole(roleAkses);
  return r === 'ADMIN' || r === 'MGR_MAINTENANCE' || r === 'PLANT_MANAGER';
}

export async function GET(req: NextRequest) {
  try {
    await ensureSignatureColumn();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    const mode = (req.nextUrl.searchParams.get('mode') || '').trim().toLowerCase();

    // Mode map: dipakai oleh lembar cetak PP / Jadwal Shift / PO untuk menampilkan TTD digital
    if (mode === 'map') {
      const rows = await sql`
        SELECT
          id_teknisi,
          nama_karyawan,
          nama_panggilan,
          COALESCE(role_akses, 'TEKNISI') AS role_akses,
          signature_url
        FROM master_teknisi
        WHERE signature_url IS NOT NULL
          AND BTRIM(signature_url) <> ''
      `;
      return NextResponse.json(
        { signatures: rows },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const canManageOthers = canManageOtherSignatures(user.role_akses);

    const [selfRows, managedRows] = await Promise.all([
      sql`
        SELECT signature_url
        FROM master_teknisi
        WHERE id_teknisi = ${user.id_teknisi}
        LIMIT 1
      `,
      canManageOthers
        ? sql`
            SELECT
              id_teknisi,
              nama_karyawan,
              nama_panggilan,
              COALESCE(role_akses, 'TEKNISI') AS role_akses,
              COALESCE(jabatan_role, '') AS jabatan_role,
              signature_url
            FROM master_teknisi
            WHERE aktif = TRUE
            ORDER BY
              CASE UPPER(COALESCE(role_akses, ''))
                WHEN 'PLANT_MANAGER' THEN 1
                WHEN 'MGR_MAINTENANCE' THEN 2
                WHEN 'ADMIN' THEN 3
                WHEN 'STAFF_SUPERVISOR' THEN 4
                WHEN 'PURCHASING' THEN 5
                ELSE 6
              END,
              nama_karyawan ASC
          `
        : Promise.resolve([]),
    ]);

    return NextResponse.json(
      {
        signature_url: selfRows[0]?.signature_url ? String(selfRows[0].signature_url) : null,
        canManageOthers,
        users: managedRows,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat tanda tangan digital';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureSignatureColumn();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    const body = await req.json();
    const dataUrl = String(body.signature_url || '').trim();
    const requestedTargetId =
      body.target_id_teknisi !== undefined && body.target_id_teknisi !== null && String(body.target_id_teknisi).trim() !== ''
        ? Number(body.target_id_teknisi)
        : user.id_teknisi;

    if (!Number.isSafeInteger(requestedTargetId) || requestedTargetId <= 0) {
      return NextResponse.json({ error: 'ID pengguna tujuan tidak valid.' }, { status: 400 });
    }

    if (requestedTargetId !== user.id_teknisi && !canManageOtherSignatures(user.role_akses)) {
      return NextResponse.json(
        { error: 'Anda hanya dapat mengubah tanda tangan akun sendiri.' },
        { status: 403 }
      );
    }

    if (
      !dataUrl.startsWith('data:image/png;base64,') &&
      !dataUrl.startsWith('data:image/webp;base64,') &&
      !dataUrl.startsWith('data:image/jpeg;base64,')
    ) {
      return NextResponse.json(
        { error: 'Format gambar tidak didukung. Gunakan PNG, JPG, atau WebP.' },
        { status: 400 }
      );
    }

    if (dataUrl.length > MAX_SIGNATURE_LENGTH) {
      return NextResponse.json(
        { error: 'Ukuran gambar tanda tangan terlalu besar. Pilih file yang lebih ringkas.' },
        { status: 400 }
      );
    }

    const updated = await sql`
      UPDATE master_teknisi
      SET signature_url = ${dataUrl}
      WHERE id_teknisi = ${requestedTargetId}
      RETURNING id_teknisi, nama_karyawan, nama_panggilan
    `;

    if (updated.length === 0) {
      return NextResponse.json({ error: 'Akun pengguna tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      id_teknisi: Number(updated[0].id_teknisi),
      signature_url: dataUrl,
      message: `Tanda tangan digital ${updated[0].nama_karyawan} berhasil disimpan.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan tanda tangan digital';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await ensureSignatureColumn();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    const rawTarget = req.nextUrl.searchParams.get('target_id_teknisi');
    const targetId = rawTarget ? Number(rawTarget) : user.id_teknisi;

    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: 'ID pengguna tujuan tidak valid.' }, { status: 400 });
    }

    if (targetId !== user.id_teknisi && !canManageOtherSignatures(user.role_akses)) {
      return NextResponse.json(
        { error: 'Anda hanya dapat menghapus tanda tangan akun sendiri.' },
        { status: 403 }
      );
    }

    await sql`
      UPDATE master_teknisi
      SET signature_url = NULL
      WHERE id_teknisi = ${targetId}
    `;

    return NextResponse.json({
      success: true,
      id_teknisi: targetId,
      signature_url: null,
      message: 'Tanda tangan digital berhasil dihapus.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus tanda tangan digital';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
