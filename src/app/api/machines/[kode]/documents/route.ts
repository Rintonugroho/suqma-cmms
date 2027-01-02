import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { isNextcloudConfigured } from '@/lib/nextcloud';
import {
  ALLOWED_DOC_EXTENSIONS,
  MAX_CHUNKED_DOC_BYTES,
  MAX_DIRECT_DOC_BYTES,
  canHardDeleteEquipmentDoc,
  canUploadEquipmentDoc,
  canViewArchivedDocs,
  nextRevisionLabel,
  normalizeDocCategory,
  normalizeRevNo,
  sanitizeExternalUrl,
  type AllowedDocExt,
} from '@/lib/equipmentDocuments';
import {
  abortNextcloudChunks,
  assembleNextcloudChunks,
  buildSafeDocFileName,
  detectDocumentFormat,
  ensureEquipmentDocumentsTable,
  getNextcloudDocsRootDir,
  inferDocMimeFromPath,
  initNextcloudChunkUpload,
  sanitizeEquipmentFolder,
  uploadDocToNextcloud,
} from '@/lib/equipmentDocumentsServer';

async function resolveCanonicalMachine(rawKode: string) {
  const clean = decodeURIComponent(rawKode || '').trim();
  if (!clean) return null;
  const rows = await sql`
    SELECT
      TRIM(kode_equipment) AS kode_equipment,
      TRIM(equipment) AS equipment
    FROM master_equipment_sub
    WHERE UPPER(TRIM(kode_equipment)) = UPPER(${clean})
       OR UPPER(TRIM(equipment)) = UPPER(${clean})
    LIMIT 1
  `;
  return rows[0] ? { kode_equipment: String(rows[0].kode_equipment), equipment: String(rows[0].equipment) } : null;
}

async function resolveSubEquipmentName(kodeEquipment: string, rawSubKode?: string | null) {
  const cleanSub = String(rawSubKode || '').trim();
  if (!cleanSub) return { kode_sub_equipment: null as string | null, sub_equipment: null as string | null };
  const rows = await sql`
    SELECT TRIM(kode_sub_equipment) AS kode_sub_equipment, TRIM(sub_equipment) AS sub_equipment
    FROM master_equipment_sub
    WHERE UPPER(TRIM(kode_equipment)) = UPPER(${kodeEquipment})
      AND (
        UPPER(TRIM(COALESCE(kode_sub_equipment, ''))) = UPPER(${cleanSub})
        OR UPPER(TRIM(COALESCE(sub_equipment, ''))) = UPPER(${cleanSub})
      )
    LIMIT 1
  `;
  if (rows[0]) {
    return {
      kode_sub_equipment: String(rows[0].kode_sub_equipment || cleanSub),
      sub_equipment: String(rows[0].sub_equipment || cleanSub),
    };
  }
  return { kode_sub_equipment: cleanSub.slice(0, 120), sub_equipment: cleanSub.slice(0, 200) };
}

interface InsertDocPayload {
  kodeEquipment: string;
  kodeSubEquipment: string | null;
  subEquipment: string | null;
  docCategory: string;
  docNo: string | null;
  title: string;
  revNo: string;
  revisionNote: string | null;
  parentDocId: number | null;
  storageType: 'NEXTCLOUD' | 'EXTERNAL_LINK';
  storagePath: string | null;
  externalUrl: string | null;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  isPinned: boolean;
  actor: string;
}

async function insertDocumentWithRevision(p: InsertDocPayload) {
  if (p.parentDocId !== null) {
    // Validasi dokumen induk milik mesin yang sama & bukan arsip
    const parentRows = await sql`
      SELECT id_doc, kode_equipment, doc_category, doc_no, title, rev_no, status, is_pinned, parent_doc_id
      FROM equipment_documents
      WHERE id_doc = ${p.parentDocId}
        AND UPPER(TRIM(kode_equipment)) = UPPER(${p.kodeEquipment})
      LIMIT 1
    `;
    const parent = parentRows[0];
    if (!parent) {
      throw Object.assign(new Error('Dokumen induk untuk revisi tidak ditemukan pada mesin ini.'), {
        httpStatus: 404,
      });
    }
    if (String(parent.status).toUpperCase() === 'ARCHIVED') {
      throw Object.assign(new Error('Tidak dapat membuat revisi baru dari dokumen yang sudah diarsipkan.'), {
        httpStatus: 400,
      });
    }

    const effectiveTitle = p.title || String(parent.title);
    const effectiveCategory = p.docCategory || String(parent.doc_category);
    const effectiveDocNo = p.docNo !== null ? p.docNo : parent.doc_no ? String(parent.doc_no) : null;
    const effectiveRev = p.revNo || nextRevisionLabel(String(parent.rev_no || 'Rev 00'));
    const effectivePin = p.isPinned || Boolean(parent.is_pinned);

    // Atomik via CTE: kunci induk, tandai induk -> SUPERSEDED, lalu simpan revisi ACTIVE baru
    const inserted = await sql`
      WITH locked_parent AS (
        SELECT id_doc
        FROM equipment_documents
        WHERE id_doc = ${p.parentDocId}
          AND UPPER(TRIM(kode_equipment)) = UPPER(${p.kodeEquipment})
          AND status <> 'ARCHIVED'
        FOR UPDATE
      ),
      mark_old AS (
        UPDATE equipment_documents
        SET
          status = 'SUPERSEDED',
          is_pinned = FALSE,
          updated_by = ${p.actor},
          updated_at = NOW()
        FROM locked_parent lp
        WHERE equipment_documents.id_doc = lp.id_doc
        RETURNING equipment_documents.id_doc
      )
      INSERT INTO equipment_documents (
        kode_equipment, kode_sub_equipment, sub_equipment,
        doc_category, doc_no, title, rev_no, revision_note,
        status, parent_doc_id, storage_type, storage_path, external_url,
        file_name, mime_type, file_size_bytes, is_pinned,
        uploaded_by, updated_by
      )
      SELECT
        ${p.kodeEquipment}, ${p.kodeSubEquipment}, ${p.subEquipment},
        ${effectiveCategory}, ${effectiveDocNo}, ${effectiveTitle}, ${effectiveRev}, ${p.revisionNote},
        'ACTIVE', lp.id_doc, ${p.storageType}, ${p.storagePath}, ${p.externalUrl},
        ${p.fileName}, ${p.mimeType}, ${p.fileSizeBytes}, ${effectivePin},
        ${p.actor}, ${p.actor}
      FROM locked_parent lp
      RETURNING *
    `;
    if (!inserted[0]) {
      throw Object.assign(new Error('Gagal menyimpan revisi dokumen (status dokumen induk berubah).'), {
        httpStatus: 409,
      });
    }
    return inserted[0];
  }

  const inserted = await sql`
    INSERT INTO equipment_documents (
      kode_equipment, kode_sub_equipment, sub_equipment,
      doc_category, doc_no, title, rev_no, revision_note,
      status, parent_doc_id, storage_type, storage_path, external_url,
      file_name, mime_type, file_size_bytes, is_pinned,
      uploaded_by, updated_by
    )
    VALUES (
      ${p.kodeEquipment}, ${p.kodeSubEquipment}, ${p.subEquipment},
      ${p.docCategory}, ${p.docNo}, ${p.title}, ${p.revNo}, ${p.revisionNote},
      'ACTIVE', NULL, ${p.storageType}, ${p.storagePath}, ${p.externalUrl},
      ${p.fileName}, ${p.mimeType}, ${p.fileSizeBytes}, ${p.isPinned},
      ${p.actor}, ${p.actor}
    )
    RETURNING *
  `;
  return inserted[0];
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }

    await ensureEquipmentDocumentsTable();

    const { kode } = await context.params;
    const machine = await resolveCanonicalMachine(kode);
    if (!machine) {
      return NextResponse.json({ error: 'Mesin tidak ditemukan.' }, { status: 404 });
    }

    const q = req.nextUrl.searchParams;
    const includeHistory = q.get('includeHistory') === '1' || q.get('includeHistory') === 'true';
    const allowArchived = canViewArchivedDocs(user.role_akses, user.is_system_admin);
    const includeArchived = allowArchived && (q.get('includeArchived') === '1' || q.get('includeArchived') === 'true');
    const categoryFilter = (q.get('category') || '').trim().toUpperCase();
    const subFilter = (q.get('sub') || '').trim();
    const search = (q.get('q') || '').trim().toLowerCase();

    const allRows = await sql`
      SELECT
        id_doc, kode_equipment, kode_sub_equipment, sub_equipment,
        doc_category, doc_no, title, rev_no, revision_note,
        status, parent_doc_id, storage_type, storage_path, external_url,
        file_name, mime_type, file_size_bytes::float8 AS file_size_bytes,
        is_pinned, uploaded_by, uploaded_at, updated_by, updated_at,
        archived_by, archived_at
      FROM equipment_documents
      WHERE UPPER(TRIM(kode_equipment)) = UPPER(${machine.kode_equipment})
      ORDER BY
        CASE status WHEN 'ACTIVE' THEN 0 WHEN 'SUPERSEDED' THEN 1 ELSE 2 END,
        is_pinned DESC,
        uploaded_at DESC,
        id_doc DESC
    `;

    let activeCount = 0;
    let supersededCount = 0;
    let archivedCount = 0;
    const byCategory: Record<string, number> = {};

    for (const r of allRows) {
      const st = String(r.status || 'ACTIVE').toUpperCase();
      if (st === 'ACTIVE') {
        activeCount += 1;
        const cat = String(r.doc_category || 'MANUAL_BOOK');
        byCategory[cat] = (byCategory[cat] || 0) + 1;
      } else if (st === 'SUPERSEDED') {
        supersededCount += 1;
      } else if (st === 'ARCHIVED') {
        archivedCount += 1;
      }
    }

    const filtered = allRows.filter((r) => {
      const st = String(r.status || 'ACTIVE').toUpperCase();
      if (st === 'SUPERSEDED' && !includeHistory) return false;
      if (st === 'ARCHIVED' && !includeArchived) return false;
      if (categoryFilter && categoryFilter !== 'ALL' && String(r.doc_category || '').toUpperCase() !== categoryFilter) {
        return false;
      }
      if (subFilter && subFilter !== 'ALL') {
        if (subFilter === '__MACHINE_WIDE__') {
          if (r.kode_sub_equipment) return false;
        } else {
          const matchesSub =
            String(r.kode_sub_equipment || '').toUpperCase() === subFilter.toUpperCase() ||
            String(r.sub_equipment || '').toUpperCase() === subFilter.toUpperCase();
          if (!matchesSub) return false;
        }
      }
      if (search) {
        const hay = `${r.title || ''} ${r.doc_no || ''} ${r.rev_no || ''} ${r.file_name || ''} ${r.sub_equipment || ''} ${r.revision_note || ''} ${r.uploaded_by || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return NextResponse.json(
      {
        machine,
        data: filtered,
        counts: {
          active: activeCount,
          superseded: supersededCount,
          archived: allowArchived ? archivedCount : 0,
          byCategory,
        },
        storage: {
          nextcloudConfigured: isNextcloudConfigured(),
          docsRootDir: getNextcloudDocsRootDir(),
          maxDirectBytes: MAX_DIRECT_DOC_BYTES,
          maxChunkedBytes: MAX_CHUNKED_DOC_BYTES,
        },
        permissions: {
          canUpload: canUploadEquipmentDoc(user.role_akses, user.is_system_admin),
          canViewArchived: allowArchived,
          canHardDelete: canHardDeleteEquipmentDoc(user.role_akses, user.is_system_admin),
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('GET /api/machines/[kode]/documents error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal memuat dokumen teknis mesin.' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ kode: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canUploadEquipmentDoc(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat mengunggah atau menambahkan dokumen teknis mesin.' },
        { status: 403 }
      );
    }

    await ensureEquipmentDocumentsTable();

    const { kode } = await context.params;
    const machine = await resolveCanonicalMachine(kode);
    if (!machine) {
      return NextResponse.json({ error: 'Mesin tidak ditemukan.' }, { status: 404 });
    }

    const actor = String(user.nama_panggilan || user.nama_karyawan || 'Admin').trim();
    const contentType = req.headers.get('content-type') || '';

    // =========================================================================
    // MODE A: Multipart FormData (Upload file langsung <= 3.5 MB ke Nextcloud)
    // =========================================================================
    if (contentType.includes('multipart/form-data')) {
      if (!isNextcloudConfigured()) {
        return NextResponse.json(
          { error: 'Integrasi Nextcloud belum dikonfigurasi. Gunakan opsi Tautan Eksternal atau konfigurasi Nextcloud.' },
          { status: 503 }
        );
      }

      const fd = await req.formData();
      const fileEntry = fd.get('file');
      const titleRaw = String(fd.get('title') || '').trim();
      const docCategory = normalizeDocCategory(fd.get('doc_category'));
      const docNoRaw = String(fd.get('doc_no') || '').trim().slice(0, 80) || null;
      const revNoRaw = String(fd.get('rev_no') || '').trim();
      const revisionNote = String(fd.get('revision_note') || '').trim().slice(0, 1000) || null;
      const subKodeRaw = String(fd.get('kode_sub_equipment') || '').trim();
      const isPinned = String(fd.get('is_pinned') || '').toLowerCase() === 'true';
      const parentRaw = String(fd.get('parent_doc_id') || '').trim();
      const parentDocId = parentRaw ? Number(parentRaw) : null;

      if (parentDocId !== null && (!Number.isSafeInteger(parentDocId) || parentDocId <= 0)) {
        return NextResponse.json({ error: 'ID dokumen induk tidak valid.' }, { status: 400 });
      }
      if (!(fileEntry instanceof File) || fileEntry.size === 0) {
        return NextResponse.json({ error: 'File dokumen wajib dipilih.' }, { status: 400 });
      }
      if (fileEntry.size > MAX_DIRECT_DOC_BYTES) {
        return NextResponse.json(
          { error: 'File lebih dari 3,5 MB harus menggunakan chunked upload otomatis.' },
          { status: 413 }
        );
      }

      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      const detected = detectDocumentFormat(bytes, fileEntry.name);
      if (!detected) {
        return NextResponse.json(
          { error: 'Format file tidak didukung. Gunakan PDF, PNG, JPG, WebP, XLSX, atau DOCX.' },
          { status: 400 }
        );
      }

      const title = (titleRaw || fileEntry.name.replace(/\.[^.]+$/, '')).slice(0, 255);
      if (!title) {
        return NextResponse.json({ error: 'Judul dokumen wajib diisi.' }, { status: 400 });
      }

      const folder = sanitizeEquipmentFolder(machine.kode_equipment);
      const safeFileName = buildSafeDocFileName(fileEntry.name, detected.ext);
      const storagePath = `${folder}/${safeFileName}`;
      await uploadDocToNextcloud(storagePath, bytes, detected.mime);

      const subInfo = await resolveSubEquipmentName(machine.kode_equipment, subKodeRaw);
      const saved = await insertDocumentWithRevision({
        kodeEquipment: machine.kode_equipment,
        kodeSubEquipment: subInfo.kode_sub_equipment,
        subEquipment: subInfo.sub_equipment,
        docCategory,
        docNo: docNoRaw,
        title,
        revNo: parentDocId !== null ? revNoRaw : normalizeRevNo(revNoRaw, 'Rev 00'),
        revisionNote,
        parentDocId,
        storageType: 'NEXTCLOUD',
        storagePath,
        externalUrl: null,
        fileName: fileEntry.name.slice(0, 255),
        mimeType: detected.mime,
        fileSizeBytes: bytes.byteLength,
        isPinned,
        actor,
      });

      return NextResponse.json({
        success: true,
        data: saved,
        message: `Dokumen "${saved.title}" (${saved.rev_no}) berhasil diunggah.`,
      });
    }

    // =========================================================================
    // MODE B: JSON (EXTERNAL_LINK | CHUNK_INIT | CHUNK_COMPLETE | CHUNK_ABORT)
    // =========================================================================
    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode || 'EXTERNAL_LINK').trim().toUpperCase();

    if (mode === 'CHUNK_INIT') {
      if (!isNextcloudConfigured()) {
        return NextResponse.json(
          { error: 'Integrasi Nextcloud belum dikonfigurasi di server.' },
          { status: 503 }
        );
      }
      const fileName = String(body?.file_name || '').trim();
      const fileSize = Number(body?.file_size_bytes || 0);
      const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
      const ext = extMatch ? extMatch[1] : '';
      if (!ext || !(ALLOWED_DOC_EXTENSIONS as readonly string[]).includes(ext)) {
        return NextResponse.json(
          { error: 'Format file tidak didukung. Gunakan PDF, PNG, JPG, WebP, XLSX, atau DOCX.' },
          { status: 400 }
        );
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_CHUNKED_DOC_BYTES) {
        return NextResponse.json(
          { error: 'Ukuran file tidak valid (maksimal 50 MB via upload langsung CMMS; gunakan Sync Nextcloud untuk file lebih besar).' },
          { status: 400 }
        );
      }

      const uploadId = `suqma_${crypto.randomUUID().replace(/-/g, '')}`;
      const folder = sanitizeEquipmentFolder(machine.kode_equipment);
      const safeFileName = buildSafeDocFileName(fileName, ext as AllowedDocExt);
      const storagePath = `${folder}/${safeFileName}`;

      await initNextcloudChunkUpload(uploadId);
      return NextResponse.json({
        success: true,
        uploadId,
        storagePath,
      });
    }

    if (mode === 'CHUNK_ABORT') {
      const uploadId = String(body?.upload_id || '').trim();
      if (/^[A-Za-z0-9_-]{8,80}$/.test(uploadId)) {
        await abortNextcloudChunks(uploadId);
      }
      return NextResponse.json({ success: true });
    }

    if (mode === 'CHUNK_COMPLETE') {
      if (!isNextcloudConfigured()) {
        return NextResponse.json({ error: 'Integrasi Nextcloud belum dikonfigurasi.' }, { status: 503 });
      }
      const uploadId = String(body?.upload_id || '').trim();
      const storagePath = String(body?.storage_path || '').trim();
      const originalFileName = String(body?.file_name || '').trim().slice(0, 255);
      const fileSize = Number(body?.file_size_bytes || 0);
      const titleRaw = String(body?.title || '').trim();
      const docCategory = normalizeDocCategory(body?.doc_category);
      const docNoRaw = String(body?.doc_no || '').trim().slice(0, 80) || null;
      const revNoRaw = String(body?.rev_no || '').trim();
      const revisionNote = String(body?.revision_note || '').trim().slice(0, 1000) || null;
      const subKodeRaw = String(body?.kode_sub_equipment || '').trim();
      const isPinned = Boolean(body?.is_pinned);
      const parentDocId =
        body?.parent_doc_id !== undefined && body?.parent_doc_id !== null && body?.parent_doc_id !== ''
          ? Number(body.parent_doc_id)
          : null;

      if (!/^[A-Za-z0-9_-]{8,80}$/.test(uploadId)) {
        return NextResponse.json({ error: 'upload_id tidak valid.' }, { status: 400 });
      }
      const expectedPrefix = `${sanitizeEquipmentFolder(machine.kode_equipment)}/`;
      if (!storagePath.startsWith(expectedPrefix) || storagePath.includes('..')) {
        return NextResponse.json({ error: 'Path penyimpanan dokumen tidak valid.' }, { status: 400 });
      }
      if (parentDocId !== null && (!Number.isSafeInteger(parentDocId) || parentDocId <= 0)) {
        return NextResponse.json({ error: 'ID dokumen induk tidak valid.' }, { status: 400 });
      }

      const title = (titleRaw || originalFileName.replace(/\.[^.]+$/, '')).slice(0, 255);
      if (!title) {
        return NextResponse.json({ error: 'Judul dokumen wajib diisi.' }, { status: 400 });
      }

      await assembleNextcloudChunks(uploadId, storagePath);

      const subInfo = await resolveSubEquipmentName(machine.kode_equipment, subKodeRaw);
      const saved = await insertDocumentWithRevision({
        kodeEquipment: machine.kode_equipment,
        kodeSubEquipment: subInfo.kode_sub_equipment,
        subEquipment: subInfo.sub_equipment,
        docCategory,
        docNo: docNoRaw,
        title,
        revNo: parentDocId !== null ? revNoRaw : normalizeRevNo(revNoRaw, 'Rev 00'),
        revisionNote,
        parentDocId,
        storageType: 'NEXTCLOUD',
        storagePath,
        externalUrl: null,
        fileName: originalFileName || storagePath.split('/').pop() || 'document.pdf',
        mimeType: inferDocMimeFromPath(originalFileName || storagePath),
        fileSizeBytes: Number.isFinite(fileSize) && fileSize > 0 ? Math.round(fileSize) : null,
        isPinned,
        actor,
      });

      return NextResponse.json({
        success: true,
        data: saved,
        message: `Dokumen "${saved.title}" (${saved.rev_no}) berhasil diunggah.`,
      });
    }

    if (mode === 'EXTERNAL_LINK') {
      const title = String(body?.title || '').trim().slice(0, 255);
      const cleanUrl = sanitizeExternalUrl(body?.external_url);
      if (!title) {
        return NextResponse.json({ error: 'Judul dokumen wajib diisi.' }, { status: 400 });
      }
      if (!cleanUrl) {
        return NextResponse.json(
          { error: 'URL tautan eksternal tidak valid. Wajib menggunakan awalan https:// atau http://.' },
          { status: 400 }
        );
      }

      const docCategory = normalizeDocCategory(body?.doc_category);
      const docNoRaw = String(body?.doc_no || '').trim().slice(0, 80) || null;
      const revNoRaw = String(body?.rev_no || '').trim();
      const revisionNote = String(body?.revision_note || '').trim().slice(0, 1000) || null;
      const subKodeRaw = String(body?.kode_sub_equipment || '').trim();
      const isPinned = Boolean(body?.is_pinned);
      const parentDocId =
        body?.parent_doc_id !== undefined && body?.parent_doc_id !== null && body?.parent_doc_id !== ''
          ? Number(body.parent_doc_id)
          : null;

      if (parentDocId !== null && (!Number.isSafeInteger(parentDocId) || parentDocId <= 0)) {
        return NextResponse.json({ error: 'ID dokumen induk tidak valid.' }, { status: 400 });
      }

      const subInfo = await resolveSubEquipmentName(machine.kode_equipment, subKodeRaw);
      const saved = await insertDocumentWithRevision({
        kodeEquipment: machine.kode_equipment,
        kodeSubEquipment: subInfo.kode_sub_equipment,
        subEquipment: subInfo.sub_equipment,
        docCategory,
        docNo: docNoRaw,
        title,
        revNo: parentDocId !== null ? revNoRaw : normalizeRevNo(revNoRaw, 'Rev 00'),
        revisionNote,
        parentDocId,
        storageType: 'EXTERNAL_LINK',
        storagePath: null,
        externalUrl: cleanUrl,
        fileName: null,
        mimeType: null,
        fileSizeBytes: null,
        isPinned,
        actor,
      });

      return NextResponse.json({
        success: true,
        data: saved,
        message: `Tautan dokumen "${saved.title}" (${saved.rev_no}) berhasil ditambahkan.`,
      });
    }

    return NextResponse.json({ error: 'Mode penyimpanan dokumen tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const httpStatus =
      typeof err === 'object' && err !== null && 'httpStatus' in err
        ? Number((err as { httpStatus?: unknown }).httpStatus) || 500
        : 500;
    console.error('POST /api/machines/[kode]/documents error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal menyimpan dokumen teknis.' },
      { status: httpStatus }
    );
  }
}
