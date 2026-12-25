export interface NextcloudConfig {
  baseUrl: string;
  user: string;
  password: string;
  rootDir: string;
}

export interface DetectedImage {
  ext: 'webp' | 'jpg' | 'png';
  mime: 'image/webp' | 'image/jpeg' | 'image/png';
}

export interface NextcloudImageEntry {
  relativePath: string;
  fileName: string;
  stem: string;
  ext: string;
}

function stripQuotes(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

export function isNextcloudConfigured(): boolean {
  const url = stripQuotes(process.env.NEXTCLOUD_URL || '');
  const user = stripQuotes(process.env.NEXTCLOUD_USER || '');
  const pass = stripQuotes(process.env.NEXTCLOUD_APP_PASSWORD || '');
  return Boolean(url && user && pass);
}

export function getNextcloudConfig(): NextcloudConfig {
  const baseUrl = stripQuotes(process.env.NEXTCLOUD_URL || '').replace(/\/+$/, '');
  const user = stripQuotes(process.env.NEXTCLOUD_USER || '');
  const password = stripQuotes(process.env.NEXTCLOUD_APP_PASSWORD || '');
  const rootDir = stripQuotes(process.env.NEXTCLOUD_ROOT_DIR || 'SUQMA CMMS PICTURE').replace(/^\/+|\/+$/g, '');

  if (!baseUrl || !user || !password) {
    throw new Error(
      'Konfigurasi Nextcloud belum lengkap (NEXTCLOUD_URL, NEXTCLOUD_USER, NEXTCLOUD_APP_PASSWORD).'
    );
  }

  return { baseUrl, user, password, rootDir };
}

function getAuthHeader(cfg: NextcloudConfig): string {
  return 'Basic ' + Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64');
}

export function sanitizeRelativePath(relativePath: string): string {
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const segments = cleaned.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Path file Nextcloud tidak valid.');
    }
  }
  return segments.join('/');
}

function encodePathSegments(pathStr: string): string {
  return pathStr
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function buildDavUrl(cfg: NextcloudConfig, relativePath = '', trailingSlash = false): string {
  const safeRel = relativePath ? sanitizeRelativePath(relativePath) : '';
  const combined = [cfg.rootDir, safeRel].filter(Boolean).join('/');
  const encoded = encodePathSegments(combined);
  const base = `${cfg.baseUrl}/remote.php/dav/files/${encodeURIComponent(cfg.user)}`;
  return `${base}/${encoded}${trailingSlash && encoded ? '/' : ''}`;
}

export function detectImageFormat(bytes: Uint8Array): DetectedImage | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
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
  return null;
}

export function inferMimeFromPath(relativePath: string): string {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export async function ensureNextcloudDir(relativeDir: string): Promise<void> {
  const cfg = getNextcloudConfig();
  const safeDir = sanitizeRelativePath(relativeDir);
  if (!safeDir) return;

  const auth = getAuthHeader(cfg);
  const parts = safeDir.split('/');
  let acc = '';

  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    const url = buildDavUrl(cfg, acc, false);
    const res = await fetch(url, {
      method: 'MKCOL',
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(10000),
    });
    // 201 Created, 405 Method Not Allowed (folder sudah ada)
    if (res.status !== 201 && res.status !== 405 && res.status !== 200) {
      const snippet = await res.text().catch(() => '');
      throw new Error(`Gagal membuat folder Nextcloud "${acc}" (HTTP ${res.status}): ${snippet.slice(0, 180)}`);
    }
  }
}

export async function uploadToNextcloud(
  relativePath: string,
  bytes: Uint8Array,
  contentType: string
): Promise<void> {
  const cfg = getNextcloudConfig();
  const safePath = sanitizeRelativePath(relativePath);
  const slashIdx = safePath.lastIndexOf('/');
  if (slashIdx > 0) {
    await ensureNextcloudDir(safePath.slice(0, slashIdx));
  }

  const url = buildDavUrl(cfg, safePath, false);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: getAuthHeader(cfg),
      'Content-Type': contentType,
    },
    body: ab,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Upload ke Nextcloud gagal (HTTP ${res.status}): ${snippet.slice(0, 200)}`);
  }
}

export async function downloadFromNextcloud(relativePath: string): Promise<{
  ok: boolean;
  status: number;
  buffer?: ArrayBuffer;
  contentType?: string;
}> {
  const cfg = getNextcloudConfig();
  const safePath = sanitizeRelativePath(relativePath);
  const url = buildDavUrl(cfg, safePath, false);

  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: getAuthHeader(cfg) },
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  const buffer = await res.arrayBuffer();
  const ct = res.headers.get('content-type') || inferMimeFromPath(safePath);
  return { ok: true, status: res.status, buffer, contentType: ct };
}

export async function deleteFromNextcloud(relativePath: string): Promise<void> {
  const cfg = getNextcloudConfig();
  const safePath = sanitizeRelativePath(relativePath);
  const url = buildDavUrl(cfg, safePath, false);

  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: getAuthHeader(cfg) },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok && res.status !== 204 && res.status !== 404) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`Gagal menghapus file di Nextcloud (HTTP ${res.status}): ${snippet.slice(0, 180)}`);
  }
}

export async function listNextcloudImagesRecursive(maxDepth = 3): Promise<{
  images: NextcloudImageEntry[];
  thumbs: Map<string, string>;
}> {
  const cfg = getNextcloudConfig();
  const auth = getAuthHeader(cfg);

  const rootPrefixNormalized = `/remote.php/dav/files/${cfg.user}/${cfg.rootDir}`
    .replace(/\/+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase();

  const images: NextcloudImageEntry[] = [];
  const thumbs = new Map<string, string>();
  const queue: Array<{ dir: string; depth: number }> = [{ dir: '', depth: 0 }];
  const visitedDirs = new Set<string>(['']);

  while (queue.length > 0 && visitedDirs.size <= 120) {
    const current = queue.shift()!;
    const url = buildDavUrl(cfg, current.dir, true);

    const res = await fetch(url, {
      method: 'PROPFIND',
      headers: {
        Authorization: auth,
        Depth: '1',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.status !== 207) {
      if (current.depth === 0) {
        throw new Error(`Gagal membaca folder Nextcloud (HTTP ${res.status}).`);
      }
      continue;
    }

    const xml = await res.text();
    const hrefRegex = /<(?:[a-zA-Z0-9_-]+:)?href>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?href>/gi;
    let match: RegExpExecArray | null;

    while ((match = hrefRegex.exec(xml)) !== null) {
      let decodedHref: string;
      try {
        decodedHref = decodeURIComponent(match[1]);
      } catch {
        continue;
      }

      const isDir = decodedHref.endsWith('/');
      const cleanHref = decodedHref.replace(/\/+$/, '');
      const lowerHref = cleanHref.toLowerCase();

      if (!lowerHref.startsWith(rootPrefixNormalized)) continue;
      const rel = cleanHref.slice(rootPrefixNormalized.length).replace(/^\/+/, '');
      if (!rel || rel === current.dir) continue;

      if (isDir) {
        if (current.depth < maxDepth && !visitedDirs.has(rel)) {
          visitedDirs.add(rel);
          queue.push({ dir: rel, depth: current.depth + 1 });
        }
        continue;
      }

      const fileName = rel.split('/').pop() || '';
      const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
      if (!extMatch) continue;
      const ext = extMatch[1].toLowerCase();
      if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) continue;

      const stem = fileName.slice(0, -(ext.length + 1));
      if (stem.toLowerCase().endsWith('_thumb')) {
        const baseKey = stem.slice(0, -6).trim().toUpperCase();
        if (baseKey) thumbs.set(baseKey, rel);
        continue;
      }

      images.push({
        relativePath: rel,
        fileName,
        stem: stem.trim(),
        ext,
      });
    }
  }

  return { images, thumbs };
}
