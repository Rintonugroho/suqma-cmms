'use client';
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState, type ChangeEvent, type MouseEvent } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { buildPartPhotoUrl, compressPartImage } from '@/lib/clientImageResize';
import { fmtShortDate, SP_TYPO, type PartRow } from '@/components/sparepart/SparepartUiKit';

export interface PartPhotoMetaUpdate {
  photo_path: string | null;
  photo_thumb_path: string | null;
  photo_updated_at: string | null;
  photo_updated_by: string | null;
}

async function uploadCompressedPartPhoto(
  itemId: string,
  file: File
): Promise<{ data: PartPhotoMetaUpdate; message: string }> {
  const { full, thumb } = await compressPartImage(file, itemId);
  const fd = new FormData();
  fd.append('item_id', itemId);
  fd.append('file', full);
  fd.append('thumb', thumb);

  const res = await fetch('/api/sparepart/photos', {
    method: 'POST',
    body: fd,
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    data?: PartPhotoMetaUpdate;
  };
  if (!res.ok || !json.data) {
    throw new Error(json.error || 'Gagal mengunggah foto ke Nextcloud.');
  }
  return {
    data: json.data,
    message: json.message || 'Foto berhasil diperbarui.',
  };
}

async function deletePartPhoto(itemId: string): Promise<string> {
  const res = await fetch(`/api/sparepart/photos?item_id=${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Gagal menghapus foto.');
  }
  return json.message || 'Foto berhasil dihapus.';
}

export function PartThumb({
  part,
  canManagePhoto,
  onClick,
  size = 'md',
}: {
  part: PartRow;
  canManagePhoto: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  size?: 'sm' | 'md';
}) {
  const { tr } = useAppPreferences();
  const hasPhoto = Boolean(part.photo_path);
  const src = hasPhoto
    ? buildPartPhotoUrl(part.item_id, { size: 'thumb', updatedAt: part.photo_updated_at })
    : '';
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const showImg = hasPhoto && brokenSrc !== src;
  const dimClass = size === 'sm' ? 'h-10 w-10 rounded-lg' : 'h-12 w-12 rounded-xl';

  return (
    <button
      type="button"
      onClick={onClick}
      title={
        showImg
          ? tr('Klik untuk memperbesar foto', 'Click to zoom photo')
          : canManagePhoto
            ? tr('Belum ada foto — klik untuk unggah', 'No photo — click to upload')
            : tr('Belum ada foto', 'No photo')
      }
      className={`group relative shrink-0 overflow-hidden border transition ${dimClass} ${
        showImg
          ? 'border-[#CBD5E1] bg-slate-100 hover:border-[#0284C7] hover:ring-2 hover:ring-sky-200'
          : 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#94A3B8] hover:border-[#0284C7] hover:bg-[#F0F9FF] hover:text-[#0284C7]'
      }`}
    >
      {showImg ? (
        <img
          key={src}
          src={src}
          alt={part.descriptions}
          loading="lazy"
          onError={() => setBrokenSrc(src)}
          className="h-full w-full object-cover transition duration-150 group-hover:scale-105"
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 8.25A2.25 2.25 0 0 1 5.25 6h2.1a1.5 1.5 0 0 0 1.248-.668l.554-.832A1.5 1.5 0 0 1 10.4 3.75h3.2a1.5 1.5 0 0 1 1.248.75l.554.832A1.5 1.5 0 0 0 16.65 6h2.1A2.25 2.25 0 0 1 21 8.25v9A2.25 2.25 0 0 1 18.75 19.5H5.25A2.25 2.25 0 0 1 3 17.25v-9Z"
            />
            <circle cx="12" cy="12.75" r="3.25" />
          </svg>
        </span>
      )}
    </button>
  );
}

export function PartPhotoPanel({
  part,
  canManagePhoto,
  onPhotoChanged,
  onOpenZoom,
}: {
  part: PartRow;
  canManagePhoto: boolean;
  onPhotoChanged: (itemId: string, next: PartPhotoMetaUpdate) => void;
  onOpenZoom: () => void;
}) {
  const { lang, tr } = useAppPreferences();
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  const hasPhoto = Boolean(part.photo_path);
  const fullSrc = hasPhoto
    ? buildPartPhotoUrl(part.item_id, { size: 'full', updatedAt: part.photo_updated_at })
    : '';
  const showImg = hasPhoto && brokenSrc !== fullSrc;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrMsg(null);
    setOkMsg(null);
    setBusy(true);
    try {
      const res = await uploadCompressedPartPhoto(part.item_id, file);
      onPhotoChanged(part.item_id, res.data);
      setOkMsg(res.message);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(tr(`Hapus foto untuk ${part.item_id}?`, `Delete photo for ${part.item_id}?`))) {
      return;
    }
    setErrMsg(null);
    setOkMsg(null);
    setBusy(true);
    try {
      const msg = await deletePartPhoto(part.item_id);
      onPhotoChanged(part.item_id, {
        photo_path: null,
        photo_thumb_path: null,
        photo_updated_at: null,
        photo_updated_by: null,
      });
      setOkMsg(msg);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus foto.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-[#334155]">
          {tr('Foto Sparepart (Nextcloud)', 'Sparepart Photo (Nextcloud)')}
        </span>
        {part.photo_updated_at && (
          <span className="text-[11px] text-[#64748B]">
            {fmtShortDate(part.photo_updated_at, lang)}
            {part.photo_updated_by ? ` · ${part.photo_updated_by}` : ''}
          </span>
        )}
      </div>

      {showImg ? (
        <button
          type="button"
          onClick={onOpenZoom}
          className="group relative block w-full overflow-hidden rounded-xl border border-[#CBD5E1] bg-white"
        >
          <img
            key={fullSrc}
            src={fullSrc}
            alt={part.descriptions}
            onError={() => setBrokenSrc(fullSrc)}
            className="mx-auto max-h-56 w-full object-contain bg-slate-50 transition group-hover:scale-[1.01]"
          />
          <span className="absolute bottom-2 right-2 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
            {tr('Klik perbesar', 'Click to zoom')}
          </span>
        </button>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-6 text-center">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            className="h-8 w-8 text-[#94A3B8]"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 8.25A2.25 2.25 0 0 1 5.25 6h2.1a1.5 1.5 0 0 0 1.248-.668l.554-.832A1.5 1.5 0 0 1 10.4 3.75h3.2a1.5 1.5 0 0 1 1.248.75l.554.832A1.5 1.5 0 0 0 16.65 6h2.1A2.25 2.25 0 0 1 21 8.25v9A2.25 2.25 0 0 1 18.75 19.5H5.25A2.25 2.25 0 0 1 3 17.25v-9Z"
            />
            <circle cx="12" cy="12.75" r="3.25" />
          </svg>
          <p className="mt-1.5 text-[12.5px] font-medium text-[#64748B]">
            {hasPhoto
              ? tr('Foto gagal dimuat dari Nextcloud.', 'Photo failed to load from Nextcloud.')
              : tr('Belum ada foto untuk item ini.', 'No photo uploaded for this item yet.')}
          </p>
        </div>
      )}

      {canManagePhoto && (
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 text-[12.5px] font-semibold text-white transition hover:bg-[#0369A1] ${
              busy ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            <span>📷</span>
            <span>{busy ? tr('Mengunggah...', 'Uploading...') : tr('Kamera', 'Camera')}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />
          </label>

          <label
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12.5px] font-semibold text-[#334155] transition hover:bg-slate-50 ${
              busy ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            <span>📁</span>
            <span>{hasPhoto ? tr('Ganti File', 'Replace File') : tr('Upload File', 'Upload File')}</span>
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />
          </label>

          {hasPhoto && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 text-[12.5px] font-semibold text-[#DC2626] transition hover:bg-rose-100 disabled:opacity-50"
            >
              <span>{tr('Hapus', 'Delete')}</span>
            </button>
          )}
        </div>
      )}

      {errMsg && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[12px] font-medium text-rose-700">
          {errMsg}
        </p>
      )}
      {okMsg && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[12px] font-medium text-emerald-700">
          {okMsg}
        </p>
      )}
    </div>
  );
}

export function PartPhotoLightbox({
  part,
  canManagePhoto,
  onClose,
  onPhotoChanged,
}: {
  part: PartRow | null;
  canManagePhoto: boolean;
  onClose: () => void;
  onPhotoChanged: (itemId: string, next: PartPhotoMetaUpdate) => void;
}) {
  const { lang, tr } = useAppPreferences();
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!part) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [part, onClose]);

  if (!part) return null;

  const hasPhoto = Boolean(part.photo_path);
  const fullSrc = hasPhoto
    ? buildPartPhotoUrl(part.item_id, { size: 'full', updatedAt: part.photo_updated_at })
    : '';
  const showImg = hasPhoto && brokenSrc !== fullSrc;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    if (!part) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrMsg(null);
    setOkMsg(null);
    setBusy(true);
    try {
      const res = await uploadCompressedPartPhoto(part.item_id, file);
      onPhotoChanged(part.item_id, res.data);
      setOkMsg(res.message);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!part) return;
    if (!window.confirm(tr(`Hapus foto untuk ${part.item_id}?`, `Delete photo for ${part.item_id}?`))) {
      return;
    }
    setErrMsg(null);
    setOkMsg(null);
    setBusy(true);
    try {
      const msg = await deletePartPhoto(part.item_id);
      onPhotoChanged(part.item_id, {
        photo_path: null,
        photo_thumb_path: null,
        photo_updated_at: null,
        photo_updated_by: null,
      });
      setOkMsg(msg);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus foto.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold text-[#0F172A]">{part.descriptions}</p>
            <p className="mt-0.5 font-mono text-[12px] text-[#64748B]">
              {part.item_id}
              {part.location ? ` · Rak ${part.location}` : ''}
              {part.photo_updated_at
                ? ` · ${fmtShortDate(part.photo_updated_at, lang)}${part.photo_updated_by ? ` (${part.photo_updated_by})` : ''}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Tutup', 'Close')}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100 hover:text-[#0F172A]"
          >
            ✕
          </button>
        </div>

        <div className="flex min-h-[260px] max-h-[68vh] items-center justify-center bg-slate-100 p-3">
          {showImg ? (
            <img
              key={fullSrc}
              src={fullSrc}
              alt={part.descriptions}
              onError={() => setBrokenSrc(fullSrc)}
              className="max-h-[62vh] w-auto max-w-full rounded-xl object-contain shadow-xs"
            />
          ) : (
            <div className="px-6 py-10 text-center text-[#64748B]">
              <p className="text-[14px] font-semibold">
                {hasPhoto
                  ? tr('Foto tidak dapat dimuat dari Nextcloud.', 'Photo could not be loaded from Nextcloud.')
                  : tr('Belum ada foto untuk sparepart ini.', 'No photo available for this sparepart.')}
              </p>
              {canManagePhoto && (
                <p className="mt-1 text-[12.5px]">
                  {tr(
                    'Gunakan tombol Kamera atau Upload File di bawah untuk menambahkan foto.',
                    'Use Camera or Upload File below to add a photo.'
                  )}
                </p>
              )}
            </div>
          )}
        </div>

        {(errMsg || okMsg) && (
          <div className="border-t border-[#E2E8F0] px-4 py-2">
            {errMsg && <p className="text-[12.5px] font-medium text-rose-700">{errMsg}</p>}
            {okMsg && <p className="text-[12.5px] font-medium text-emerald-700">{okMsg}</p>}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {canManagePhoto && (
              <>
                <label
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 text-[12.5px] font-semibold text-white transition hover:bg-[#0369A1] ${
                    busy ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  <span>📷</span>
                  <span>{busy ? tr('Mengunggah...', 'Uploading...') : tr('Kamera Belakang', 'Camera')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={busy}
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </label>

                <label
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12.5px] font-semibold text-[#334155] transition hover:bg-slate-50 ${
                    busy ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  <span>📁</span>
                  <span>{hasPhoto ? tr('Ganti File', 'Replace File') : tr('Upload File', 'Upload File')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={busy}
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </label>

                {hasPhoto && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete()}
                    className="inline-flex h-9 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-[12.5px] font-semibold text-[#DC2626] hover:bg-rose-100 disabled:opacity-50"
                  >
                    {tr('Hapus Foto', 'Delete Photo')}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {showImg && (
              <a
                href={fullSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12.5px] font-semibold text-[#334155] hover:bg-slate-50"
              >
                {tr('Buka Asli', 'Open Original')}
              </a>
            )}
            <button type="button" onClick={onClose} className={SP_TYPO.btnSecondary}>
              {tr('Tutup', 'Close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SyncResult {
  scannedFiles: number;
  matchedItems: number;
  updatedItems: number;
  alreadyLinked: number;
  unmatchedCount: number;
  unmatchedSample: string[];
  message: string;
}

export function NextcloudPhotoSyncModal({
  open,
  onClose,
  onSynced,
}: {
  open: boolean;
  onClose: () => void;
  onSynced: () => void;
}) {
  const { tr } = useAppPreferences();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncResult | null>(null);

  if (!open) return null;

  async function runSync() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/sparepart/photos/sync', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as Partial<SyncResult> & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menjalankan sync foto Nextcloud.');
      }
      setResult({
        scannedFiles: Number(json.scannedFiles || 0),
        matchedItems: Number(json.matchedItems || 0),
        updatedItems: Number(json.updatedItems || 0),
        alreadyLinked: Number(json.alreadyLinked || 0),
        unmatchedCount: Number(json.unmatchedCount || 0),
        unmatchedSample: Array.isArray(json.unmatchedSample) ? json.unmatchedSample : [],
        message: String(json.message || 'Sinkronisasi selesai.'),
      });
      onSynced();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi Nextcloud.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <div>
            <h3 className="text-[16px] font-bold text-[#0F172A]">
              {tr('Sync Foto dari Nextcloud', 'Sync Photos from Nextcloud')}
            </h3>
            <p className="text-[12px] text-[#64748B]">
              {tr('Folder: SUQMA CMMS PICTURE', 'Folder: SUQMA CMMS PICTURE')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="space-y-3.5 p-5 text-[13px] text-[#334155]">
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-[12.5px] text-sky-950">
            <p className="font-bold">{tr('Cara Upload Massal Cepat:', 'Quick Bulk Upload Guide:')}</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>
                {tr(
                  'Beri nama file foto sesuai Item ID katalog (contoh: E-0008.jpg, M-0036.png, C-0014.webp).',
                  'Name each photo using its catalog Item ID (e.g. E-0008.jpg, M-0036.png, C-0014.webp).'
                )}
              </li>
              <li>
                {tr(
                  'Unggah file langsung ke folder SUQMA CMMS PICTURE (atau subfolder E/, M/, C/) di Nextcloud.',
                  'Upload files to SUQMA CMMS PICTURE (or subfolders E/, M/, C/) in Nextcloud.'
                )}
              </li>
              <li>
                {tr(
                  'Klik tombol Sync di bawah agar seluruh foto otomatis tertaut ke Katalog & Stok.',
                  'Click Sync below to automatically link all matching photos to Catalog & Stock.'
                )}
              </li>
            </ul>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[12.5px] font-medium text-rose-700">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <p className="font-semibold text-emerald-900">{result.message}</p>
              <div className="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
                <div className="rounded-lg bg-white p-2 text-center shadow-2xs">
                  <p className="text-[#64748B]">{tr('Dipindai', 'Scanned')}</p>
                  <p className="text-[15px] font-extrabold text-[#0F172A]">{result.scannedFiles}</p>
                </div>
                <div className="rounded-lg bg-white p-2 text-center shadow-2xs">
                  <p className="text-[#64748B]">{tr('Diperbarui', 'Updated')}</p>
                  <p className="text-[15px] font-extrabold text-emerald-700">{result.updatedItems}</p>
                </div>
                <div className="rounded-lg bg-white p-2 text-center shadow-2xs">
                  <p className="text-[#64748B]">{tr('Tertaut', 'Linked')}</p>
                  <p className="text-[15px] font-extrabold text-sky-700">{result.alreadyLinked}</p>
                </div>
                <div className="rounded-lg bg-white p-2 text-center shadow-2xs">
                  <p className="text-[#64748B]">{tr('Tak Cocok', 'Unmatched')}</p>
                  <p className="text-[15px] font-extrabold text-amber-700">{result.unmatchedCount}</p>
                </div>
              </div>
              {result.unmatchedSample.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11.5px] text-amber-900">
                  <p className="font-semibold">
                    {tr('Contoh file tidak cocok dengan Item ID:', 'Sample unmatched files:')}
                  </p>
                  <p className="mt-0.5 break-all font-mono">{result.unmatchedSample.join(', ')}</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3">
          <button type="button" onClick={onClose} className={SP_TYPO.btnSecondary}>
            {tr('Tutup', 'Close')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runSync()}
            className={SP_TYPO.btnPrimary}
          >
            {busy ? tr('Memindai Nextcloud...', 'Scanning Nextcloud...') : tr('Jalankan Sync Sekarang', 'Run Sync Now')}
          </button>
        </div>
      </div>
    </div>
  );
}
