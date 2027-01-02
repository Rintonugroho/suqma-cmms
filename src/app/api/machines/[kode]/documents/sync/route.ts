import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isNextcloudConfigured } from '@/lib/nextcloud';
import { canUploadEquipmentDoc, inferCategoryFromFileName } from '@/lib/equipmentDocuments';
import {
  ensureEquipmentDocumentsTable,
  getNextcloudDocsRootDir,
  listNextcloudDocsForMachine,
  sanitizeEquipmentFolder,
} from '@/lib/equipmentDocumentsServer';

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canUploadEquipmentDoc(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat menyinkronkan dokumen Nextcloud.' },
        { status: 403 }
      );
    }
    if (!isNextcloudConfigured()) {
      return NextResponse.json(
        { error: 'Integrasi Nextcloud belum dikonfigurasi di server.' },
        { status: 503 }
      );
    }

    await ensureEquipmentDocumentsTable();

    const { kode } = await context.params;
    const cleanKode = decodeURIComponent(kode || '').trim();
    const mRows = await sql`
      SELECT TRIM(kode_equipment) AS kode_equipment, TRIM(equipment) AS equipment
      FROM master_equipment_sub
      WHERE UPPER(TRIM(kode_equipment)) = UPPER(${cleanKode})
         OR UPPER(TRIM(equipment)) = UPPER(${cleanKode})
      LIMIT 1
    `;
    const machine = mRows[0];
    if (!machine) {
      return NextResponse.json({ error: 'Mesin tidak ditemukan.' }, { status: 404 });
    }

    const kodeEq = String(machine.kode_equipment);
    const folderName = sanitizeEquipmentFolder(kodeEq);
    const cloudFiles = await listNextcloudDocsForMachine(kodeEq, 2);

    const existingRows = await sql`
      SELECT storage_path
      FROM equipment_documents
      WHERE UPPER(TRIM(kode_equipment)) = UPPER(${kodeEq})
        AND storage_path IS NOT NULL
    `;
    const existingSet = new Set(
      existingRows.map((r) => String(r.storage_path || '').trim().toLowerCase())
    );

    const actor = String(user.nama_panggilan || user.nama_karyawan || 'Admin').trim();
    let indexedCount = 0;

    for (const f of cloudFiles) {
      if (existingSet.has(f.relativePath.toLowerCase())) continue;

      const title = f.fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 255) || f.fileName;
      const category = inferCategoryFromFileName(f.relativePath);

      await sql`
        INSERT INTO equipment_documents (
          kode_equipment, doc_category, title, rev_no, revision_note,
          status, storage_type, storage_path, file_name, mime_type,
          file_size_bytes, is_pinned, uploaded_by, updated_by
        )
        VALUES (
          ${kodeEq}, ${category}, ${title}, 'Rev 00', 'Diindeks otomatis dari folder Nextcloud',
          'ACTIVE', 'NEXTCLOUD', ${f.relativePath}, ${f.fileName.slice(0, 255)}, ${f.mimeType},
          ${f.sizeBytes}, FALSE, ${actor}, ${actor}
        )
      `;
      existingSet.add(f.relativePath.toLowerCase());
      indexedCount += 1;
    }

    return NextResponse.json({
      success: true,
      folderPath: `${getNextcloudDocsRootDir()}/${folderName}`,
      scannedCount: cloudFiles.length,
      indexedCount,
      message:
        indexedCount > 0
          ? `Sinkronisasi selesai: ${indexedCount} dokumen baru berhasil ditambahkan dari Nextcloud (${getNextcloudDocsRootDir()}/${folderName}).`
          : `Sinkronisasi selesai (${cloudFiles.length} file ditemukan di ${getNextcloudDocsRootDir()}/${folderName}, semua sudah terdaftar).`,
    });
  } catch (err) {
    console.error('POST /api/machines/[kode]/documents/sync error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal menyinkronkan folder Nextcloud.' },
      { status: 500 }
    );
  }
}
