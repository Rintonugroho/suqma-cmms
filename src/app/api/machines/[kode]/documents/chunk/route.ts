import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { isNextcloudConfigured } from '@/lib/nextcloud';
import { canUploadEquipmentDoc, MAX_DIRECT_DOC_BYTES } from '@/lib/equipmentDocuments';
import { detectDocumentFormat, putNextcloudChunk } from '@/lib/equipmentDocumentsServer';

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canUploadEquipmentDoc(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat mengunggah dokumen teknis.' },
        { status: 403 }
      );
    }
    if (!isNextcloudConfigured()) {
      return NextResponse.json(
        { error: 'Integrasi Nextcloud belum dikonfigurasi di server.' },
        { status: 503 }
      );
    }

    const uploadId = (req.headers.get('x-upload-id') || '').trim();
    const chunkIndexRaw = Number(req.headers.get('x-chunk-index'));
    const fileNameHeader = decodeURIComponent(req.headers.get('x-file-name') || '').trim();

    if (!/^[A-Za-z0-9_-]{8,80}$/.test(uploadId)) {
      return NextResponse.json({ error: 'Header x-upload-id tidak valid.' }, { status: 400 });
    }
    if (!Number.isSafeInteger(chunkIndexRaw) || chunkIndexRaw < 0 || chunkIndexRaw > 40) {
      return NextResponse.json({ error: 'Header x-chunk-index tidak valid.' }, { status: 400 });
    }

    const buf = await req.arrayBuffer();
    if (!buf || buf.byteLength === 0) {
      return NextResponse.json({ error: 'Chunk kosong.' }, { status: 400 });
    }
    if (buf.byteLength > MAX_DIRECT_DOC_BYTES) {
      return NextResponse.json({ error: 'Ukuran chunk melebihi batas 3,5 MB.' }, { status: 413 });
    }

    const bytes = new Uint8Array(buf);
    // Validasi magic bytes pada chunk pertama (index 0)
    if (chunkIndexRaw === 0) {
      const detected = detectDocumentFormat(bytes, fileNameHeader);
      if (!detected) {
        return NextResponse.json(
          { error: 'Isi file tidak valid atau format tidak didukung (wajib PDF, PNG, JPG, WebP, XLSX, atau DOCX).' },
          { status: 400 }
        );
      }
    }

    await putNextcloudChunk(uploadId, chunkIndexRaw + 1, bytes);
    return NextResponse.json({ success: true, chunkIndex: chunkIndexRaw });
  } catch (err) {
    console.error('POST /api/machines/[kode]/documents/chunk error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal mengunggah potongan file.' },
      { status: 500 }
    );
  }
}
