import { sql } from '@/lib/db';
import { runSafeDdl } from '@/lib/ddlSafe';
import { getNextcloudConfig, sanitizeRelativePath } from '@/lib/nextcloud';
import { ALLOWED_DOC_EXTENSIONS, type AllowedDocExt } from '@/lib/equipmentDocuments';

let docsTableReadyPromise: Promise<void> | null = null;

export async function ensureEquipmentDocumentsTable(): Promise<void> {
  if (!docsTableReadyPromise) {
    docsTableReadyPromise = runSafeDdl(async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS equipment_documents (
          id_doc              BIGSERIAL PRIMARY KEY,
          kode_equipment      VARCHAR(80) NOT NULL,
          kode_sub_equipment  VARCHAR(120),
          sub_equipment       VARCHAR(200),
          doc_category        VARCHAR(40) NOT NULL DEFAULT 'MANUAL_BOOK',
          doc_no              VARCHAR(80),
          title               VARCHAR(255) NOT NULL,
          rev_no              VARCHAR(24) NOT NULL DEFAULT 'Rev 00',
          revision_note       TEXT,
          status              VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
          parent_doc_id       BIGINT REFERENCES equipment_documents(id_doc) ON DELETE SET NULL,
          storage_type        VARCHAR(24) NOT NULL DEFAULT 'NEXTCLOUD',
          storage_path        TEXT,
          external_url        TEXT,
          file_name           VARCHAR(255),
          mime_type           VARCHAR(120),
          file_size_bytes     BIGINT,
          is_pinned           BOOLEAN NOT NULL DEFAULT FALSE,
          uploaded_by         VARCHAR(150) NOT NULL,
          uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_by          VARCHAR(150),
          updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          archived_by         VARCHAR(150),
          archived_at         TIMESTAMPTZ
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_eq_docs_equipment_status
          ON equipment_documents (UPPER(TRIM(kode_equipment)), status, is_pinned DESC, uploaded_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_eq_docs_category
          ON equipment_documents (doc_category)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_eq_docs_parent
          ON equipment_documents (parent_doc_id)
      `;
    }).catch((err) => {
      docsTableReadyPromise = null;
      throw err;
    });
  }
  return docsTableReadyPromise;
}

function stripQuotes(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

export function getNextcloudDocsRootDir(): string {
  return stripQuotes(process.env.NEXTCLOUD_DOCS_ROOT_DIR || 'SUQMA CMMS DOCS').replace(/^\/+|\/+$/g, '');
}

function getAuthHeader(): string {
  const cfg = getNextcloudConfig();
  return 'Basic ' + Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64');
}

function encodeSegments(pathStr: string): string {
  return pathStr
    .split('/')
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

function buildDocsDavUrl(relativePath = '', trailingSlash = false): string {
  const cfg = getNextcloudConfig();
  const rootDir = getNextcloudDocsRootDir();
  const safeRel = relativePath ? sanitizeRelativePath(relativePath) : '';
  const combined = [rootDir, safeRel].filter(Boolean).join('/');
  const encoded = encodeSegments(combined);
  const base = `${cfg.baseUrl}/remote.php/dav/files/${encodeURIComponent(cfg.user)}`;
  return `${base}/${encoded}${trailingSlash && encoded ? '/' : ''}`;
}

function buildUploadsDavUrl(uploadId: string, subName = ''): string {
  const cfg = getNextcloudConfig();
  const safeId = uploadId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeId) throw new Error('uploadId tidak valid.');
  const base = `${cfg.baseUrl}/remote.php/dav/uploads/${encodeURIComponent(cfg.user)}/${encodeURIComponent(safeId)}`;
  return subName ? `${base}/${encodeURIComponent(subName)}` : base;
}

export interface DetectedDocumentFormat {
  ext: AllowedDocExt;
  mime: string;
}

export function detectDocumentFormat(bytes: Uint8Array, originalFileName: string): DetectedDocumentFormat | null {
  if (bytes.length < 4) return null;
  const extMatch = originalFileName.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  const extRaw = extMatch ? extMatch[1] : '';

  // PDF: %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return { ext: 'pdf', mime: 'application/pdf' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: extRaw === 'jpeg' ? 'jpeg' : 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  // ZIP-based Office (XLSX / DOCX): PK\x03\x04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    if (extRaw === 'xlsx') {
      return {
        ext: 'xlsx',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }
    if (extRaw === 'docx') {
      return {
        ext: 'docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }
  }
  return null;
}

export function inferDocMimeFromPath(fileNameOrPath: string): string {
  const low = fileNameOrPath.toLowerCase();
  if (low.endsWith('.pdf')) return 'application/pdf';
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (low.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return 'application/octet-stream';
}

export function sanitizeEquipmentFolder(kodeEquipment: string): string {
  const clean = kodeEquipment.trim().toUpperCase().replace(/[^A-Z0-9._-]+/g, '_');
  if (!clean || clean === '.' || clean === '..') {
    throw new Error('Kode equipment tidak valid untuk penyimpanan dokumen.');
  }
  return clean;
}

export function buildSafeDocFileName(originalName: string, ext: AllowedDocExt): string {
  const base = originalName
    .trim()
    .replace(/\.[^.]+$/, '')
    .replace(/[^A-Za-z0-9._ -]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 90) || 'document';
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  return `${base}_${stamp}.${ext}`;
}

export async function ensureNextcloudDocsDir(relativeDir: string): Promise<void> {
  const auth = getAuthHeader();
  const rootDir = getNextcloudDocsRootDir();
  const safeRel = relativeDir ? sanitizeRelativePath(relativeDir) : '';
  const allParts = [...rootDir.split('/').filter(Boolean), ...safeRel.split('/').filter(Boolean)];
  const cfg = getNextcloudConfig();
  const base = `${cfg.baseUrl}/remote.php/dav/files/${encodeURIComponent(cfg.user)}`;

  let acc = '';
  for (const part of allParts) {
    acc = acc ? `${acc}/${part}` : part;
    const url = `${base}/${encodeSegments(acc)}`;
    const res = await fetch(url, {
      method: 'MKCOL',
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status !== 201 && res.status !== 405 && res.status !== 200) {
      const snippet = await res.text().catch(() => '');
      throw new Error(`Gagal membuat folder Nextcloud "${acc}" (HTTP ${res.status}): ${snippet.slice(0, 160)}`);
    }
  }
}

export async function uploadDocToNextcloud(
  relativePath: string,
  bytes: Uint8Array,
  contentType: string
): Promise<void> {
  const safePath = sanitizeRelativePath(relativePath);
  const slashIdx = safePath.lastIndexOf('/');
  if (slashIdx > 0) {
    await ensureNextcloudDocsDir(safePath.slice(0, slashIdx));
  } else {
    await ensureNextcloudDocsDir('');
  }

  const url = buildDocsDavUrl(safePath, false);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: getAuthHeader(),
      'Content-Type': contentType,
    },
    body: ab,
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Upload dokumen ke Nextcloud gagal (HTTP ${res.status}): ${snippet.slice(0, 180)}`);
  }
}

/** Nextcloud WebDAV Chunked Upload v2: 1. MKCOL upload folder */
export async function initNextcloudChunkUpload(uploadId: string): Promise<void> {
  const url = buildUploadsDavUrl(uploadId);
  const res = await fetch(url, {
    method: 'MKCOL',
    headers: { Authorization: getAuthHeader() },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status !== 201 && res.status !== 405 && res.status !== 200) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Gagal memulai sesi chunk upload Nextcloud (HTTP ${res.status}): ${snippet.slice(0, 160)}`);
  }
}

/** Nextcloud WebDAV Chunked Upload v2: 2. PUT chunk ke /uploads/<user>/<uploadId>/<000001> */
export async function putNextcloudChunk(
  uploadId: string,
  chunkIndex: number,
  bytes: Uint8Array
): Promise<void> {
  const chunkName = String(chunkIndex).padStart(6, '0');
  const url = buildUploadsDavUrl(uploadId, chunkName);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: getAuthHeader(),
      'Content-Type': 'application/octet-stream',
    },
    body: ab,
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Upload chunk #${chunkIndex} gagal (HTTP ${res.status}): ${snippet.slice(0, 160)}`);
  }
}

/** Nextcloud WebDAV Chunked Upload v2: 3. MOVE .file -> Destination final path */
export async function assembleNextcloudChunks(
  uploadId: string,
  targetRelativePath: string
): Promise<void> {
  const safePath = sanitizeRelativePath(targetRelativePath);
  const slashIdx = safePath.lastIndexOf('/');
  await ensureNextcloudDocsDir(slashIdx > 0 ? safePath.slice(0, slashIdx) : '');

  const srcUrl = buildUploadsDavUrl(uploadId, '.file');
  const destUrl = buildDocsDavUrl(safePath, false);
  const res = await fetch(srcUrl, {
    method: 'MOVE',
    headers: {
      Authorization: getAuthHeader(),
      Destination: destUrl,
      Overwrite: 'T',
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Gagal menggabungkan file di Nextcloud (HTTP ${res.status}): ${snippet.slice(0, 180)}`);
  }
}

export async function abortNextcloudChunks(uploadId: string): Promise<void> {
  const url = buildUploadsDavUrl(uploadId);
  await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: getAuthHeader() },
    signal: AbortSignal.timeout(10000),
  }).catch(() => {});
}

export async function streamDocFromNextcloud(relativePath: string): Promise<{
  ok: boolean;
  status: number;
  stream?: ReadableStream<Uint8Array> | null;
  contentType?: string;
  contentLength?: string | null;
}> {
  const safePath = sanitizeRelativePath(relativePath);
  const url = buildDocsDavUrl(safePath, false);
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: getAuthHeader(),
      'Accept-Encoding': 'identity',
    },
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    return { ok: false, status: res.status };
  }
  const ct = res.headers.get('content-type') || inferDocMimeFromPath(safePath);
  const hasEncoding = Boolean(res.headers.get('content-encoding'));
  const contentLength = hasEncoding ? null : res.headers.get('content-length');
  return { ok: true, status: res.status, stream: res.body, contentType: ct, contentLength };
}

export async function downloadDocFromNextcloud(relativePath: string): Promise<{
  ok: boolean;
  status: number;
  buffer?: ArrayBuffer;
  contentType?: string;
}> {
  const safePath = sanitizeRelativePath(relativePath);
  const url = buildDocsDavUrl(safePath, false);
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: getAuthHeader() },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    return { ok: false, status: res.status };
  }
  const buffer = await res.arrayBuffer();
  const ct = res.headers.get('content-type') || inferDocMimeFromPath(safePath);
  return { ok: true, status: res.status, buffer, contentType: ct };
}

export async function deleteDocFromNextcloud(relativePath: string): Promise<void> {
  const safePath = sanitizeRelativePath(relativePath);
  const url = buildDocsDavUrl(safePath, false);
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: getAuthHeader() },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok && res.status !== 204 && res.status !== 404) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Gagal menghapus dokumen di Nextcloud (HTTP ${res.status}): ${snippet.slice(0, 160)}`);
  }
}

export interface NextcloudDocEntry {
  relativePath: string;
  fileName: string;
  ext: AllowedDocExt;
  mimeType: string;
  sizeBytes: number | null;
}

export async function listNextcloudDocsForMachine(
  kodeEquipment: string,
  maxDepth = 2
): Promise<NextcloudDocEntry[]> {
  const cfg = getNextcloudConfig();
  const auth = getAuthHeader();
  const rootDir = getNextcloudDocsRootDir();
  const machineFolder = sanitizeEquipmentFolder(kodeEquipment);

  const rootPrefixNormalized = `/remote.php/dav/files/${cfg.user}/${rootDir}`
    .replace(/\/+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase();

  const entries: NextcloudDocEntry[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: machineFolder, depth: 0 }];
  const visited = new Set<string>([machineFolder]);

  while (queue.length > 0 && visited.size <= 40) {
    const current = queue.shift()!;
    const url = buildDocsDavUrl(current.dir, true);

    const res = await fetch(url, {
      method: 'PROPFIND',
      headers: {
        Authorization: auth,
        Depth: '1',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.status === 404 && current.depth === 0) {
      // Folder mesin belum ada di Nextcloud -> buat folder kosong agar siap diisi admin
      await ensureNextcloudDocsDir(machineFolder);
      return [];
    }
    if (res.status !== 207) {
      if (current.depth === 0) {
        throw new Error(`Gagal membaca folder dokumen Nextcloud (HTTP ${res.status}).`);
      }
      continue;
    }

    const xml = await res.text();
    const responseBlocks = xml.match(/<(?:[a-zA-Z0-9_-]+:)?response\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?response>/gi) || [];

    for (const block of responseBlocks) {
      const hrefMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?href>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
      if (!hrefMatch) continue;
      let decodedHref: string;
      try {
        decodedHref = decodeURIComponent(hrefMatch[1]);
      } catch {
        continue;
      }

      const isDir = decodedHref.endsWith('/');
      const cleanHref = decodedHref.replace(/\/+$/, '');
      const lowerHref = cleanHref.toLowerCase();
      if (!lowerHref.startsWith(rootPrefixNormalized)) continue;

      const rel = cleanHref.slice(rootPrefixNormalized.length).replace(/^\/+/, '');
      if (!rel || rel.toLowerCase() === current.dir.toLowerCase()) continue;

      if (isDir) {
        if (current.depth < maxDepth && !visited.has(rel)) {
          visited.add(rel);
          queue.push({ dir: rel, depth: current.depth + 1 });
        }
        continue;
      }

      const fileName = rel.split('/').pop() || '';
      const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
      if (!extMatch) continue;
      const ext = extMatch[1].toLowerCase();
      if (!(ALLOWED_DOC_EXTENSIONS as readonly string[]).includes(ext)) continue;

      const sizeMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?getcontentlength>(\d+)<\/(?:[a-zA-Z0-9_-]+:)?getcontentlength>/i);
      const sizeBytes = sizeMatch ? Number(sizeMatch[1]) : null;

      entries.push({
        relativePath: rel,
        fileName,
        ext: ext as AllowedDocExt,
        mimeType: inferDocMimeFromPath(fileName),
        sizeBytes: sizeBytes !== null && Number.isFinite(sizeBytes) ? sizeBytes : null,
      });
    }
  }

  return entries;
}
