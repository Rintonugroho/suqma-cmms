export interface CompressedPartImages {
  full: File;
  thumb: File;
}

export function buildPartPhotoUrl(
  itemId: string,
  opts?: { size?: 'thumb' | 'full'; updatedAt?: string | null }
): string {
  const size = opts?.size === 'thumb' ? 'thumb' : 'full';
  const params = new URLSearchParams({ size });
  if (opts?.updatedAt) {
    const parsed = Date.parse(opts.updatedAt);
    params.set('v', Number.isFinite(parsed) ? String(parsed) : opts.updatedAt);
  }
  return `/api/sparepart/photos/${encodeURIComponent(itemId)}?${params.toString()}`;
}

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('File gambar tidak dapat dibaca. Pastikan format JPG, PNG, atau WebP.'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

async function renderResizedFile(
  img: HTMLImageElement,
  maxDim: number,
  qualityWebp: number,
  qualityJpeg: number,
  baseName: string
): Promise<File> {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const ratio = Math.min(1, maxDim / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * ratio));
  const targetH = Math.max(1, Math.round(srcH * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar Canvas.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let blob = await canvasToBlob(canvas, 'image/webp', qualityWebp);
  let ext = 'webp';
  let mime = 'image/webp';

  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', qualityJpeg);
    ext = 'jpg';
    mime = 'image/jpeg';
  }

  if (!blob) {
    throw new Error('Gagal mengompresi foto di browser.');
  }

  return new File([blob], `${baseName}.${ext}`, { type: mime });
}

export async function compressPartImage(file: File, itemId: string): Promise<CompressedPartImages> {
  const img = await loadHtmlImage(file);
  const safeName = itemId.replace(/[^A-Za-z0-9._-]+/g, '_') || 'part';
  const [full, thumb] = await Promise.all([
    renderResizedFile(img, 1200, 0.82, 0.84, safeName),
    renderResizedFile(img, 320, 0.78, 0.8, `${safeName}_thumb`),
  ]);
  return { full, thumb };
}
