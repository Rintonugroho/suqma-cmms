export interface SignatureMapEntry {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: string;
  signature_url: string;
}

/**
 * Memproses file gambar tanda tangan (PNG/JPG/WebP):
 * - Menghapus latar putih/terang menjadi PNG transparan dengan tepi halus (anti-aliased)
 * - Memangkas ruang kosong di tepi goresan tinta (auto-crop)
 * - Menyesuaikan ukuran maks 480x180 px agar ringan disimpan & tajam saat dicetak
 */
export async function processSignatureFile(
  file: File,
  options?: { removeWhiteBg?: boolean }
): Promise<string> {
  const removeWhiteBg = options?.removeWhiteBg !== false;
  const bitmapUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tanda tangan tidak dapat dibaca.'));
      el.src = bitmapUrl;
    });

    const maxWorkSide = 1400;
    const scaleWork = Math.min(1, maxWorkSide / Math.max(img.width, img.height, 1));
    const w = Math.max(1, Math.round(img.width * scaleWork));
    const h = Math.max(1, Math.round(img.height * scaleWork));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) throw new Error('Canvas tidak tersedia di browser ini.');

    wctx.clearRect(0, 0, w, h);
    wctx.drawImage(img, 0, 0, w, h);

    const imgData = wctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const totalPixels = w * h;

    let transparentCount = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 200) transparentCount++;
    }
    const alreadyTransparent = transparentCount > totalPixels * 0.1;

    if (removeWhiteBg && !alreadyTransparent) {
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a === 0) continue;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        if (lum >= 232 && sat < 38) {
          data[i + 3] = 0;
        } else if (lum > 180 && sat < 42) {
          const factor = (232 - lum) / 52;
          data[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
        } else if (lum < 150) {
          // Pertajam goresan tinta gelap agar tetap kontras di dokumen cetak
          data[i] = Math.round(r * 0.72);
          data[i + 1] = Math.round(g * 0.72);
          data[i + 2] = Math.round(b * 0.72);
        }
      }
      wctx.putImageData(imgData, 0, 0);
    }

    // Cari bounding box tinta untuk auto-crop
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (data[rowOffset + x * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      throw new Error('Gambar tanda tangan tampak kosong. Pastikan tinta terlihat jelas.');
    }

    const pad = Math.max(6, Math.round(Math.max(maxX - minX, maxY - minY) * 0.04));
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

    const maxOutW = 480;
    const maxOutH = 180;
    const outScale = Math.min(1, maxOutW / sw, maxOutH / sh);
    const outW = Math.max(1, Math.round(sw * outScale));
    const outH = Math.max(1, Math.round(sh * outScale));

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');
    if (!octx) throw new Error('Gagal membuat kanvas keluaran.');

    octx.clearRect(0, 0, outW, outH);
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(work, sx, sy, sw, sh, 0, 0, outW, outH);

    return out.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Mencocokkan nama approver pada dokumen cetak dengan daftar tanda tangan tersimpan.
 */
export function sanitizeSignatureDataUrl(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) {
    return null;
  }
  return s;
}

function normalizePersonName(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findSignatureByName(
  entries: SignatureMapEntry[],
  approverName?: string | null
): string | null {
  const target = normalizePersonName(approverName);
  if (!target || entries.length === 0) return null;

  const exact = entries.find((e) => {
    const full = normalizePersonName(e.nama_karyawan);
    const nick = normalizePersonName(e.nama_panggilan);
    return (full && full === target) || (nick && nick === target);
  });
  if (exact?.signature_url) return sanitizeSignatureDataUrl(exact.signature_url);

  const targetTokens = target.split(' ').filter((t) => t.length >= 2);
  if (targetTokens.length === 0) return null;
  const targetTokenSet = new Set(targetTokens);

  const tokenMatches = entries.filter((e) => {
    const full = normalizePersonName(e.nama_karyawan);
    const nick = normalizePersonName(e.nama_panggilan);
    const fullTokens = full ? full.split(' ').filter((t) => t.length >= 2) : [];
    const nickTokens = nick ? nick.split(' ').filter((t) => t.length >= 2) : [];

    if (nickTokens.length > 0 && nickTokens.every((t) => targetTokenSet.has(t))) {
      return true;
    }
    if (fullTokens.length > 0) {
      const fullTokenSet = new Set(fullTokens);
      if (targetTokens.every((t) => fullTokenSet.has(t))) return true;
      if (fullTokens.every((t) => targetTokenSet.has(t))) return true;
    }
    return false;
  });

  if (tokenMatches.length === 1 && tokenMatches[0].signature_url) {
    return sanitizeSignatureDataUrl(tokenMatches[0].signature_url);
  }
  return null;
}
