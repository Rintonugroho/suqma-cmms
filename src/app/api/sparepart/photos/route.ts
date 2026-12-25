import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canEditMasterPart, canManageInventory, canRegisterMasterPart } from '@/lib/roles';
import {
  deleteFromNextcloud,
  detectImageFormat,
  isNextcloudConfigured,
  uploadToNextcloud,
} from '@/lib/nextcloud';

const MAX_FULL_BYTES = 3.5 * 1024 * 1024; // 3.5 MB (aman di bawah limit 4.5 MB Vercel)
const MAX_THUMB_BYTES = 600 * 1024; // 600 KB

function canManagePartPhoto(role?: string | null, isSystemAdmin?: boolean): boolean {
  return (
    canManageInventory(role) ||
    canRegisterMasterPart(role, isSystemAdmin) ||
    canEditMasterPart(role, isSystemAdmin)
  );
}

function buildPhotoPaths(itemId: string, ext: string, thumbExt?: string): {
  photoPath: string;
  thumbPath: string | null;
} {
  const safeId = itemId.trim().replace(/[^A-Za-z0-9._-]+/g, '_');
  const firstChar = safeId.replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase() || 'OTHER';
  const photoPath = `${firstChar}/${safeId}.${ext}`;
  const thumbPath = thumbExt ? `${firstChar}/${safeId}_thumb.${thumbExt}` : null;
  return { photoPath, thumbPath };
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManagePartPhoto(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Anda tidak memiliki izin untuk mengunggah foto sparepart.' },
        { status: 403 }
      );
    }
    if (!isNextcloudConfigured()) {
      return NextResponse.json(
        { error: 'Integrasi Nextcloud belum dikonfigurasi di server.' },
        { status: 503 }
      );
    }

    const formData = await req.formData();
    const itemId = String(formData.get('item_id') || '').trim();
    const fileEntry = formData.get('file');
    const thumbEntry = formData.get('thumb');

    if (!itemId) {
      return NextResponse.json({ error: 'Item ID wajib disertakan.' }, { status: 400 });
    }
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return NextResponse.json({ error: 'File gambar wajib diunggah.' }, { status: 400 });
    }
    if (fileEntry.size > MAX_FULL_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran foto melebihi batas 3,5 MB. Silakan gunakan foto yang lebih kecil.' },
        { status: 400 }
      );
    }

    const existingRows = await sql`
      SELECT item_id, photo_path, photo_thumb_path
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json({ error: `Sparepart "${itemId}" tidak ditemukan.` }, { status: 404 });
    }

    const fullBytes = new Uint8Array(await fileEntry.arrayBuffer());
    const fullFormat = detectImageFormat(fullBytes);
    if (!fullFormat) {
      return NextResponse.json(
        { error: 'Format gambar tidak didukung. Hanya JPG, PNG, atau WebP yang diperbolehkan.' },
        { status: 400 }
      );
    }

    let thumbBytes: Uint8Array | null = null;
    let thumbFormat: { ext: string; mime: string } | null = null;
    if (thumbEntry instanceof File && thumbEntry.size > 0 && thumbEntry.size <= MAX_THUMB_BYTES) {
      const tb = new Uint8Array(await thumbEntry.arrayBuffer());
      const tf = detectImageFormat(tb);
      if (tf) {
        thumbBytes = tb;
        thumbFormat = tf;
      }
    }

    const { photoPath, thumbPath } = buildPhotoPaths(
      String(existing.item_id),
      fullFormat.ext,
      thumbFormat?.ext
    );

    await uploadToNextcloud(photoPath, fullBytes, fullFormat.mime);
    if (thumbPath && thumbBytes && thumbFormat) {
      await uploadToNextcloud(thumbPath, thumbBytes, thumbFormat.mime);
    }

    const actor = user.nama_panggilan || user.nama_karyawan || 'Admin';
    const updatedRows = await sql`
      UPDATE master_parts
      SET
        photo_path = ${photoPath},
        photo_thumb_path = ${thumbPath},
        photo_updated_at = NOW(),
        photo_updated_by = ${actor},
        updated_at = NOW()
      WHERE item_id = ${String(existing.item_id)}
      RETURNING item_id, photo_path, photo_thumb_path, photo_updated_at, photo_updated_by
    `;

    // Hapus file lama di Nextcloud bila path/ekstensi berbeda (best-effort)
    const oldFull = existing.photo_path ? String(existing.photo_path) : null;
    const oldThumb = existing.photo_thumb_path ? String(existing.photo_thumb_path) : null;
    if (oldFull && oldFull !== photoPath) {
      void deleteFromNextcloud(oldFull).catch(() => {});
    }
    if (oldThumb && oldThumb !== thumbPath) {
      void deleteFromNextcloud(oldThumb).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      data: updatedRows[0],
      message: `Foto sparepart ${existing.item_id} berhasil disimpan ke Nextcloud.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengunggah foto sparepart.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManagePartPhoto(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Anda tidak memiliki izin untuk menghapus foto sparepart.' },
        { status: 403 }
      );
    }

    let itemId = (req.nextUrl.searchParams.get('item_id') || '').trim();
    if (!itemId) {
      try {
        const body = (await req.json()) as { item_id?: unknown };
        itemId = String(body.item_id || '').trim();
      } catch {
        // ignore empty body
      }
    }
    if (!itemId) {
      return NextResponse.json({ error: 'Item ID wajib diisi.' }, { status: 400 });
    }

    const rows = await sql`
      SELECT item_id, photo_path, photo_thumb_path
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: `Sparepart "${itemId}" tidak ditemukan.` }, { status: 404 });
    }

    const oldFull = row.photo_path ? String(row.photo_path) : null;
    const oldThumb = row.photo_thumb_path ? String(row.photo_thumb_path) : null;

    await sql`
      UPDATE master_parts
      SET
        photo_path = NULL,
        photo_thumb_path = NULL,
        photo_updated_at = NULL,
        photo_updated_by = NULL,
        updated_at = NOW()
      WHERE item_id = ${String(row.item_id)}
    `;

    if (isNextcloudConfigured()) {
      if (oldFull) await deleteFromNextcloud(oldFull).catch(() => {});
      if (oldThumb && oldThumb !== oldFull) await deleteFromNextcloud(oldThumb).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: `Foto sparepart ${row.item_id} berhasil dihapus.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus foto sparepart.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
