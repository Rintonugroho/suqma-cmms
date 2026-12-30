import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, getSessionUser, type SessionUser } from '@/lib/auth';
import { canViewAllCmms, normalizeRole } from '@/lib/roles';
import { isPgPermissionError } from '@/lib/ddlSafe';
import { sanitizeSignatureDataUrl } from '@/lib/signature';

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

function isUserSystemAdmin(user: SessionUser): boolean {
  if (typeof user.is_system_admin === 'boolean') return user.is_system_admin;
  return normalizeRole(user.role_akses) === 'ADMIN';
}

function canManageOtherSignatures(user: SessionUser): boolean {
  return isUserSystemAdmin(user) || normalizeRole(user.role_akses) === 'PLANT_MANAGER';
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
      if (!canViewAllCmms(user.role_akses) && !isUserSystemAdmin(user)) {
        return NextResponse.json(
          { error: 'Akses daftar tanda tangan digital tidak tersedia untuk peran Anda.' },
          { status: 403 }
        );
      }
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

    const isSysAdmin = isUserSystemAdmin(user);
    const canManageOthers = canManageOtherSignatures(user);

    const [selfRows, managedRows] = await Promise.all([
      sql`
        SELECT signature_url
        FROM master_teknisi
        WHERE id_teknisi = ${user.id_teknisi}
        LIMIT 1
      `,
      canManageOthers
        ? isSysAdmin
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
          : sql`
              SELECT
                id_teknisi,
                nama_karyawan,
                nama_panggilan,
                COALESCE(role_akses, 'TEKNISI') AS role_akses,
                COALESCE(jabatan_role, '') AS jabatan_role,
                signature_url
              FROM master_teknisi
              WHERE aktif = TRUE
                AND (id_teknisi = ${user.id_teknisi} OR COALESCE(is_system_admin, FALSE) = FALSE)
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
    const sanitizedUrl = sanitizeSignatureDataUrl(body.signature_url);
    const hasTargetField =
      body.target_id_teknisi !== undefined && body.target_id_teknisi !== null;
    let requestedTargetId = user.id_teknisi;
    if (hasTargetField) {
      const rawTarget = String(body.target_id_teknisi).trim();
      const parsed = rawTarget ? Number(rawTarget) : NaN;
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        return NextResponse.json({ error: 'ID pengguna tujuan tidak valid.' }, { status: 400 });
      }
      requestedTargetId = parsed;
    }

    if (requestedTargetId !== user.id_teknisi) {
      if (!canManageOtherSignatures(user)) {
        return NextResponse.json(
          { error: 'Anda hanya dapat mengubah tanda tangan akun sendiri.' },
          { status: 403 }
        );
      }
      if (!isUserSystemAdmin(user)) {
        const targetCheck = await sql`
          SELECT COALESCE(is_system_admin, FALSE) AS is_system_admin
          FROM master_teknisi
          WHERE id_teknisi = ${requestedTargetId}
          LIMIT 1
        `;
        if (targetCheck[0]?.is_system_admin) {
          return NextResponse.json(
            { error: 'Hanya Admin Sistem yang dapat mengubah tanda tangan Admin Sistem lain.' },
            { status: 403 }
          );
        }
      }
    }

    if (!sanitizedUrl) {
      return NextResponse.json(
        { error: 'Format gambar tidak didukung. Gunakan PNG, JPG, atau WebP.' },
        { status: 400 }
      );
    }

    if (sanitizedUrl.length > MAX_SIGNATURE_LENGTH) {
      return NextResponse.json(
        { error: 'Ukuran gambar tanda tangan terlalu besar. Pilih file yang lebih ringkas.' },
        { status: 400 }
      );
    }

    const updated = await sql`
      UPDATE master_teknisi
      SET signature_url = ${sanitizedUrl}
      WHERE id_teknisi = ${requestedTargetId}
      RETURNING id_teknisi, nama_karyawan, nama_panggilan
    `;

    if (updated.length === 0) {
      return NextResponse.json({ error: 'Akun pengguna tidak ditemukan.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      id_teknisi: Number(updated[0].id_teknisi),
      signature_url: sanitizedUrl,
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

    const hasTargetParam = req.nextUrl.searchParams.has('target_id_teknisi');
    const rawTarget = req.nextUrl.searchParams.get('target_id_teknisi');
    let targetId = user.id_teknisi;
    if (hasTargetParam) {
      const trimmed = (rawTarget || '').trim();
      const parsed = trimmed ? Number(trimmed) : NaN;
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        return NextResponse.json({ error: 'ID pengguna tujuan tidak valid.' }, { status: 400 });
      }
      targetId = parsed;
    }

    if (targetId !== user.id_teknisi) {
      if (!canManageOtherSignatures(user)) {
        return NextResponse.json(
          { error: 'Anda hanya dapat menghapus tanda tangan akun sendiri.' },
          { status: 403 }
        );
      }
      if (!isUserSystemAdmin(user)) {
        const targetCheck = await sql`
          SELECT COALESCE(is_system_admin, FALSE) AS is_system_admin
          FROM master_teknisi
          WHERE id_teknisi = ${targetId}
          LIMIT 1
        `;
        if (targetCheck[0]?.is_system_admin) {
          return NextResponse.json(
            { error: 'Hanya Admin Sistem yang dapat menghapus tanda tangan Admin Sistem lain.' },
            { status: 403 }
          );
        }
      }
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
