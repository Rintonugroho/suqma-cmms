import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canEditMasterPart, canManageInventory, canRegisterMasterPart } from '@/lib/roles';
import { isNextcloudConfigured, listNextcloudImagesRecursive } from '@/lib/nextcloud';

function canSyncPhotos(role?: string | null, isSystemAdmin?: boolean): boolean {
  return (
    canManageInventory(role) ||
    canRegisterMasterPart(role, isSystemAdmin) ||
    canEditMasterPart(role, isSystemAdmin)
  );
}

export async function POST() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canSyncPhotos(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin / Pengelola Gudang yang dapat menjalankan Sync Foto Nextcloud.' },
        { status: 403 }
      );
    }
    if (!isNextcloudConfigured()) {
      return NextResponse.json(
        { error: 'Integrasi Nextcloud belum dikonfigurasi di server.' },
        { status: 503 }
      );
    }

    const [{ images, thumbs }, partRows] = await Promise.all([
      listNextcloudImagesRecursive(3),
      sql`
        SELECT item_id, photo_path, photo_thumb_path
        FROM master_parts
      `,
    ]);

    const partByUpper = new Map<
      string,
      { item_id: string; photo_path: string | null; photo_thumb_path: string | null }
    >();
    for (const r of partRows) {
      const id = String(r.item_id);
      partByUpper.set(id.toUpperCase(), {
        item_id: id,
        photo_path: r.photo_path ? String(r.photo_path) : null,
        photo_thumb_path: r.photo_thumb_path ? String(r.photo_thumb_path) : null,
      });
    }

    // Prioritaskan format .webp jika ada duplikat ekstensi untuk Item ID yang sama
    const extPriority: Record<string, number> = { webp: 0, jpg: 1, jpeg: 2, png: 3 };
    const sortedImages = [...images].sort(
      (a, b) => (extPriority[a.ext] ?? 9) - (extPriority[b.ext] ?? 9)
    );

    const matchedByItem = new Map<string, { photoPath: string; thumbPath: string | null }>();
    const unmatchedFiles: string[] = [];

    for (const img of sortedImages) {
      const upperStem = img.stem.toUpperCase();
      const found = partByUpper.get(upperStem);
      if (!found) {
        if (unmatchedFiles.length < 30) unmatchedFiles.push(img.relativePath);
        continue;
      }
      if (!matchedByItem.has(found.item_id)) {
        matchedByItem.set(found.item_id, {
          photoPath: img.relativePath,
          thumbPath: thumbs.get(upperStem) || null,
        });
      }
    }

    const toUpdate: Array<{ item_id: string; photoPath: string; thumbPath: string | null }> = [];
    let alreadyLinked = 0;

    for (const [itemId, nextPaths] of matchedByItem.entries()) {
      const cur = partByUpper.get(itemId.toUpperCase());
      if (
        cur &&
        cur.photo_path === nextPaths.photoPath &&
        (cur.photo_thumb_path || null) === nextPaths.thumbPath
      ) {
        alreadyLinked++;
        continue;
      }
      toUpdate.push({
        item_id: itemId,
        photoPath: nextPaths.photoPath,
        thumbPath: nextPaths.thumbPath,
      });
    }

    const actor = user.nama_panggilan || user.nama_karyawan || 'Admin';
    const chunkSize = 100;
    for (let i = 0; i < toUpdate.length; i += chunkSize) {
      const batch = toUpdate.slice(i, i + chunkSize);
      const ids = batch.map((b) => b.item_id);
      const paths = batch.map((b) => b.photoPath);
      const thumbPaths = batch.map((b) => b.thumbPath);

      await sql`
        UPDATE master_parts AS m
        SET
          photo_path = v.photo_path,
          photo_thumb_path = v.photo_thumb_path,
          photo_updated_at = NOW(),
          photo_updated_by = ${actor},
          updated_at = NOW()
        FROM UNNEST(${ids}::text[], ${paths}::text[], ${thumbPaths}::text[])
          AS v(item_id, photo_path, photo_thumb_path)
        WHERE m.item_id = v.item_id
      `;
    }

    return NextResponse.json({
      success: true,
      scannedFiles: images.length,
      matchedItems: matchedByItem.size,
      updatedItems: toUpdate.length,
      alreadyLinked,
      unmatchedCount: images.length - matchedByItem.size,
      unmatchedSample: unmatchedFiles,
      message:
        images.length === 0
          ? 'Folder Nextcloud masih kosong. Unggah foto dengan nama sesuai Item ID (mis. E-0008.jpg) lalu coba sync lagi.'
          : `Sync selesai: ${images.length} file dipindai, ${toUpdate.length} item baru/diperbarui, ${alreadyLinked} sudah tertaut.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal sinkronisasi foto dari Nextcloud.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
