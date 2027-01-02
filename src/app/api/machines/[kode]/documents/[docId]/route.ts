import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isNextcloudConfigured } from '@/lib/nextcloud';
import {
  canArchiveEquipmentDoc,
  canHardDeleteEquipmentDoc,
  canUploadEquipmentDoc,
  canViewArchivedDocs,
  normalizeDocCategory,
  normalizeRevNo,
  sanitizeExternalUrl,
} from '@/lib/equipmentDocuments';
import {
  deleteDocFromNextcloud,
  ensureEquipmentDocumentsTable,
  inferDocMimeFromPath,
  streamDocFromNextcloud,
} from '@/lib/equipmentDocumentsServer';

const ALLOWED_SERVE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

function safeDispositionName(raw: string): string {
  return raw.replace(/[\r\n"\\]/g, '_').slice(0, 180) || 'document';
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kode: string; docId: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    await ensureEquipmentDocumentsTable();

    const { kode, docId } = await context.params;
    const idDoc = Number(docId);
    const cleanKode = decodeURIComponent(kode || '').trim();
    if (!Number.isSafeInteger(idDoc) || idDoc <= 0) {
      return NextResponse.json({ error: 'ID dokumen tidak valid.' }, { status: 400 });
    }

    const rows = await sql`
      SELECT
        id_doc, kode_equipment, status, storage_type, storage_path,
        external_url, file_name, mime_type
      FROM equipment_documents
      WHERE id_doc = ${idDoc}
        AND UPPER(TRIM(kode_equipment)) = UPPER(${cleanKode})
      LIMIT 1
    `;
    const doc = rows[0];
    if (!doc) {
      return NextResponse.json({ error: 'Dokumen teknis tidak ditemukan.' }, { status: 404 });
    }
    if (String(doc.status).toUpperCase() === 'ARCHIVED' && !canViewArchivedDocs(user.role_akses, user.is_system_admin)) {
      return NextResponse.json({ error: 'Dokumen ini telah diarsipkan.' }, { status: 403 });
    }

    if (doc.storage_type === 'EXTERNAL_LINK' && doc.external_url) {
      const safeUrl = sanitizeExternalUrl(doc.external_url);
      if (!safeUrl) {
        return NextResponse.json({ error: 'Tautan dokumen tidak valid.' }, { status: 400 });
      }
      return NextResponse.redirect(safeUrl, { status: 302 });
    }

    if (!doc.storage_path || !isNextcloudConfigured()) {
      return NextResponse.json({ error: 'File dokumen tidak tersedia di Nextcloud.' }, { status: 404 });
    }

    const dl = await streamDocFromNextcloud(String(doc.storage_path));
    if (!dl.ok || !dl.stream) {
      return NextResponse.json(
        { error: 'Gagal mengambil file dokumen dari Nextcloud.' },
        { status: dl.status === 404 ? 404 : 502 }
      );
    }

    const inferredMime = inferDocMimeFromPath(String(doc.file_name || doc.storage_path));
    const storedMime = String(doc.mime_type || '').split(';')[0].trim().toLowerCase();
    const safeMime = ALLOWED_SERVE_MIMES.has(storedMime)
      ? storedMime
      : ALLOWED_SERVE_MIMES.has(inferredMime)
        ? inferredMime
        : 'application/octet-stream';

    const forceDownload = req.nextUrl.searchParams.get('download') === '1';
    const isOfficeFile = safeMime.includes('officedocument');
    const isPdf = safeMime === 'application/pdf';
    const isImage = safeMime.startsWith('image/');
    const dispMode = forceDownload || isOfficeFile ? 'attachment' : 'inline';
    const fileName = safeDispositionName(String(doc.file_name || `doc_${idDoc}`));
    const asciiFileName = fileName.replace(/[^\x20-\x7E]/g, '_') || 'document';
    const encodedFileName = encodeURIComponent(fileName);

    // Penting: Jangan gunakan "CSP: sandbox" atau "default-src 'none'" pada PDF inline,
    // karena Chromium/Edge PDF Viewer memblokir render PDF pada navigasi tab baru (top-level).
    // X-Content-Type-Options: nosniff memastikan browser tidak pernah mengeksekusi PDF sebagai HTML.
    const cspHeader =
      dispMode === 'attachment'
        ? "default-src 'none'; sandbox"
        : isPdf
          ? "frame-ancestors 'self'"
          : isImage
            ? "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; frame-ancestors 'self'"
            : "default-src 'none'; sandbox";

    const headers: Record<string, string> = {
      'Content-Type': safeMime,
      'Content-Disposition': `${dispMode}; filename="${asciiFileName}"; filename*=UTF-8''${encodedFileName}`,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': cspHeader,
      'Cache-Control': 'private, max-age=300',
    };
    if (dl.contentLength) {
      headers['Content-Length'] = dl.contentLength;
    }

    return new NextResponse(dl.stream, {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error('GET /api/machines/[kode]/documents/[docId] error:', err);
    return NextResponse.json({ error: 'Gagal membuka dokumen teknis.' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ kode: string; docId: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    await ensureEquipmentDocumentsTable();

    const { kode, docId } = await context.params;
    const idDoc = Number(docId);
    const cleanKode = decodeURIComponent(kode || '').trim();
    if (!Number.isSafeInteger(idDoc) || idDoc <= 0) {
      return NextResponse.json({ error: 'ID dokumen tidak valid.' }, { status: 400 });
    }

    const existingRows = await sql`
      SELECT *
      FROM equipment_documents
      WHERE id_doc = ${idDoc}
        AND UPPER(TRIM(kode_equipment)) = UPPER(${cleanKode})
      LIMIT 1
    `;
    const cur = existingRows[0];
    if (!cur) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'EDIT').trim().toUpperCase();
    const actor = String(user.nama_panggilan || user.nama_karyawan || 'Admin').trim();

    if (action === 'ARCHIVE' || action === 'RESTORE') {
      if (!canArchiveEquipmentDoc(user.role_akses, user.is_system_admin)) {
        return NextResponse.json(
          { error: 'Hanya Admin Sistem CMMS yang dapat mengarsipkan atau memulihkan dokumen teknis.' },
          { status: 403 }
        );
      }

      if (action === 'ARCHIVE') {
        const updated = await sql`
          UPDATE equipment_documents
          SET
            status = 'ARCHIVED',
            is_pinned = FALSE,
            archived_by = ${actor},
            archived_at = NOW(),
            updated_by = ${actor},
            updated_at = NOW()
          WHERE id_doc = ${idDoc}
          RETURNING *
        `;
        return NextResponse.json({
          success: true,
          data: updated[0],
          message: `Dokumen "${cur.title}" berhasil diarsipkan.`,
        });
      }

      const updated = await sql`
        UPDATE equipment_documents
        SET
          status = 'ACTIVE',
          archived_by = NULL,
          archived_at = NULL,
          updated_by = ${actor},
          updated_at = NOW()
        WHERE id_doc = ${idDoc}
        RETURNING *
      `;
      return NextResponse.json({
        success: true,
        data: updated[0],
        message: `Dokumen "${cur.title}" berhasil dipulihkan menjadi Aktif.`,
      });
    }

    if (!canUploadEquipmentDoc(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat mengubah dokumen teknis.' },
        { status: 403 }
      );
    }

    if (action === 'TOGGLE_PIN') {
      if (String(cur.status).toUpperCase() !== 'ACTIVE') {
        return NextResponse.json({ error: 'Hanya dokumen aktif yang dapat disematkan (pin).' }, { status: 400 });
      }
      const nextPin = !Boolean(cur.is_pinned);
      const updated = await sql`
        UPDATE equipment_documents
        SET is_pinned = ${nextPin}, updated_by = ${actor}, updated_at = NOW()
        WHERE id_doc = ${idDoc}
        RETURNING *
      `;
      return NextResponse.json({
        success: true,
        data: updated[0],
        message: nextPin ? 'Dokumen disematkan di posisi teratas.' : 'Sematkan dokumen dilepas.',
      });
    }

    // EDIT metadata
    const title = String(body?.title ?? cur.title ?? '').trim().slice(0, 255);
    if (!title) {
      return NextResponse.json({ error: 'Judul dokumen tidak boleh kosong.' }, { status: 400 });
    }
    const docCategory =
      body?.doc_category !== undefined ? normalizeDocCategory(body.doc_category) : String(cur.doc_category);
    const docNo =
      body?.doc_no !== undefined ? String(body.doc_no || '').trim().slice(0, 80) || null : cur.doc_no;
    const revNo =
      body?.rev_no !== undefined ? normalizeRevNo(body.rev_no, String(cur.rev_no || 'Rev 00')) : String(cur.rev_no || 'Rev 00');
    const revisionNote =
      body?.revision_note !== undefined
        ? String(body.revision_note || '').trim().slice(0, 1000) || null
        : cur.revision_note;

    let nextExternalUrl = cur.external_url ? String(cur.external_url) : null;
    if (cur.storage_type === 'EXTERNAL_LINK' && body?.external_url !== undefined) {
      const cleanUrl = sanitizeExternalUrl(body.external_url);
      if (!cleanUrl) {
        return NextResponse.json(
          { error: 'URL tautan eksternal tidak valid (wajib https:// atau http://).' },
          { status: 400 }
        );
      }
      nextExternalUrl = cleanUrl;
    }

    let nextSubKode: string | null = cur.kode_sub_equipment ? String(cur.kode_sub_equipment) : null;
    let nextSubName: string | null = cur.sub_equipment ? String(cur.sub_equipment) : null;
    if (body?.kode_sub_equipment !== undefined) {
      const rawSub = String(body.kode_sub_equipment || '').trim();
      if (!rawSub) {
        nextSubKode = null;
        nextSubName = null;
      } else {
        const subRows = await sql`
          SELECT TRIM(kode_sub_equipment) AS kode_sub_equipment, TRIM(sub_equipment) AS sub_equipment
          FROM master_equipment_sub
          WHERE UPPER(TRIM(kode_equipment)) = UPPER(${String(cur.kode_equipment)})
            AND (
              UPPER(TRIM(COALESCE(kode_sub_equipment, ''))) = UPPER(${rawSub})
              OR UPPER(TRIM(COALESCE(sub_equipment, ''))) = UPPER(${rawSub})
            )
          LIMIT 1
        `;
        nextSubKode = subRows[0]?.kode_sub_equipment ? String(subRows[0].kode_sub_equipment) : rawSub.slice(0, 120);
        nextSubName = subRows[0]?.sub_equipment ? String(subRows[0].sub_equipment) : rawSub.slice(0, 200);
      }
    }

    const updated = await sql`
      UPDATE equipment_documents
      SET
        title = ${title},
        doc_category = ${docCategory},
        doc_no = ${docNo},
        rev_no = ${revNo},
        revision_note = ${revisionNote},
        kode_sub_equipment = ${nextSubKode},
        sub_equipment = ${nextSubName},
        external_url = ${nextExternalUrl},
        updated_by = ${actor},
        updated_at = NOW()
      WHERE id_doc = ${idDoc}
      RETURNING *
    `;

    return NextResponse.json({
      success: true,
      data: updated[0],
      message: `Metadata dokumen "${title}" berhasil diperbarui.`,
    });
  } catch (err) {
    console.error('PATCH /api/machines/[kode]/documents/[docId] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal memperbarui dokumen teknis.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ kode: string; docId: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canHardDeleteEquipmentDoc(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hapus permanen dokumen teknis hanya diperbolehkan untuk Admin Sistem CMMS.' },
        { status: 403 }
      );
    }

    await ensureEquipmentDocumentsTable();

    const { kode, docId } = await context.params;
    const idDoc = Number(docId);
    const cleanKode = decodeURIComponent(kode || '').trim();
    if (!Number.isSafeInteger(idDoc) || idDoc <= 0) {
      return NextResponse.json({ error: 'ID dokumen tidak valid.' }, { status: 400 });
    }

    const deleted = await sql`
      DELETE FROM equipment_documents
      WHERE id_doc = ${idDoc}
        AND UPPER(TRIM(kode_equipment)) = UPPER(${cleanKode})
      RETURNING id_doc, title, storage_type, storage_path
    `;
    const row = deleted[0];
    if (!row) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 });
    }

    // Hapus file fisik di Nextcloud hanya jika tidak ada baris lain yang memakai path yang sama
    if (row.storage_type === 'NEXTCLOUD' && row.storage_path && isNextcloudConfigured()) {
      const refs = await sql`
        SELECT COUNT(*)::int AS total
        FROM equipment_documents
        WHERE storage_path = ${String(row.storage_path)}
      `;
      if (Number(refs[0]?.total || 0) === 0) {
        await deleteDocFromNextcloud(String(row.storage_path)).catch((e) => {
          console.error('Gagal menghapus file Nextcloud saat hard delete:', e);
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: `Dokumen "${row.title}" telah dihapus permanen.`,
    });
  } catch (err) {
    console.error('DELETE /api/machines/[kode]/documents/[docId] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal menghapus dokumen teknis.' },
      { status: 500 }
    );
  }
}
