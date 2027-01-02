'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { ActionButton, EmptyState, LoadingSkeleton } from '@/components/ui';
import { formatLocaleDate } from '@/lib/designSystem';
import {
  ALLOWED_DOC_EXTENSIONS,
  DOC_CATEGORIES,
  DOC_CATEGORY_META,
  DOC_CHUNK_SIZE_BYTES,
  MAX_CHUNKED_DOC_BYTES,
  MAX_DIRECT_DOC_BYTES,
  canArchiveEquipmentDoc,
  canHardDeleteEquipmentDoc,
  canUploadEquipmentDoc,
  canViewArchivedDocs,
  formatFileSize,
  inferCategoryFromFileName,
  isPreviewableMime,
  nextRevisionLabel,
  type EquipmentDocCategory,
  type EquipmentDocumentRow,
} from '@/lib/equipmentDocuments';

interface EquipmentDocumentsPanelProps {
  kodeEquipment: string;
  equipmentName: string;
  subEquipments: Array<{ kode_sub_equipment: string; sub_equipment: string }>;
  userRole: string;
  isSystemAdmin?: boolean;
  currentUserNames?: string[];
  onCountChanged?: (activeCount: number) => void;
}

interface DocsApiResponse {
  data: EquipmentDocumentRow[];
  counts: {
    active: number;
    superseded: number;
    archived: number;
    byCategory: Record<string, number>;
  };
  storage: {
    nextcloudConfigured: boolean;
    docsRootDir: string;
    maxDirectBytes: number;
    maxChunkedBytes: number;
  };
  permissions: {
    canUpload: boolean;
    canViewArchived: boolean;
    canHardDelete: boolean;
  };
}

function getFileTypeBadge(doc: EquipmentDocumentRow): { label: string; cls: string } {
  if (doc.storage_type === 'EXTERNAL_LINK') {
    return { label: 'LINK', cls: 'bg-violet-50 text-violet-700 border-violet-200' };
  }
  const f = String(doc.file_name || doc.storage_path || '').toLowerCase();
  const m = String(doc.mime_type || '').toLowerCase();
  if (m === 'application/pdf' || f.endsWith('.pdf')) {
    return { label: 'PDF', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (m.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(f)) {
    return { label: 'IMG', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (f.endsWith('.xlsx')) {
    return { label: 'XLSX', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (f.endsWith('.docx')) {
    return { label: 'DOCX', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
  }
  return { label: 'FILE', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
}

export default function EquipmentDocumentsPanel({
  kodeEquipment,
  equipmentName,
  subEquipments,
  userRole,
  isSystemAdmin = false,
  onCountChanged,
}: EquipmentDocumentsPanelProps) {
  const { lang, tr } = useAppPreferences();
  const canUpload = canUploadEquipmentDoc(userRole, isSystemAdmin);
  const allowArchived = canViewArchivedDocs(userRole, isSystemAdmin);
  const canHardDelete = canHardDeleteEquipmentDoc(userRole, isSystemAdmin);

  const [docs, setDocs] = useState<EquipmentDocumentRow[]>([]);
  const [counts, setCounts] = useState({
    active: 0,
    superseded: 0,
    archived: 0,
    byCategory: {} as Record<string, number>,
  });
  const [storageInfo, setStorageInfo] = useState({
    nextcloudConfigured: true,
    docsRootDir: 'SUQMA CMMS DOCS',
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [subFilter, setSubFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [includeHistory, setIncludeHistory] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);

  // Busy actions
  const [syncing, setSyncing] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<number | null>(null);

  // Upload / Revision Modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [revisionParent, setRevisionParent] = useState<EquipmentDocumentRow | null>(null);
  const [uploadMode, setUploadMode] = useState<'FILE' | 'LINK'>('FILE');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<EquipmentDocCategory>('WIRING_DIAGRAM');
  const [formSubKode, setFormSubKode] = useState('');
  const [formDocNo, setFormDocNo] = useState('');
  const [formRevNo, setFormRevNo] = useState('Rev 00');
  const [formRevisionNote, setFormRevisionNote] = useState('');
  const [formExternalUrl, setFormExternalUrl] = useState('');
  const [formPinned, setFormPinned] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Metadata Modal
  const [editingDoc, setEditingDoc] = useState<EquipmentDocumentRow | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);

  // Preview Modal
  const [previewDoc, setPreviewDoc] = useState<EquipmentDocumentRow | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(false);

  const onCountChangedRef = useRef(onCountChanged);
  useEffect(() => {
    onCountChangedRef.current = onCountChanged;
  }, [onCountChanged]);

  useEffect(() => {
    if (!kodeEquipment) return;
    const controller = new AbortController();
    const qs = new URLSearchParams();
    if (includeHistory) qs.set('includeHistory', '1');
    if (includeArchived && allowArchived) qs.set('includeArchived', '1');

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError(null);
      }
    });

    fetch(`/api/machines/${encodeURIComponent(kodeEquipment)}/documents?${qs.toString()}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Gagal memuat dokumen teknis mesin.');
        return json as DocsApiResponse;
      })
      .then((json) => {
        if (controller.signal.aborted) return;
        setDocs(Array.isArray(json.data) ? json.data : []);
        setCounts(json.counts || { active: 0, superseded: 0, archived: 0, byCategory: {} });
        if (json.storage) {
          setStorageInfo({
            nextcloudConfigured: Boolean(json.storage.nextcloudConfigured),
            docsRootDir: json.storage.docsRootDir || 'SUQMA CMMS DOCS',
          });
        }
        onCountChangedRef.current?.(Number(json.counts?.active ?? 0));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat dokumen teknis.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [kodeEquipment, includeHistory, includeArchived, allowArchived, reloadTick]);

  const filteredDocs = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return docs.filter((d) => {
      if (categoryFilter !== 'ALL' && d.doc_category !== categoryFilter) return false;
      if (subFilter !== 'ALL') {
        if (subFilter === '__MACHINE_WIDE__') {
          if (d.kode_sub_equipment) return false;
        } else {
          const matchSub =
            String(d.kode_sub_equipment || '').toUpperCase() === subFilter.toUpperCase() ||
            String(d.sub_equipment || '').toUpperCase() === subFilter.toUpperCase();
          if (!matchSub) return false;
        }
      }
      if (q) {
        const hay = `${d.title} ${d.doc_no || ''} ${d.rev_no} ${d.file_name || ''} ${d.sub_equipment || ''} ${d.revision_note || ''} ${d.uploaded_by}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, categoryFilter, subFilter, searchInput]);

  const openNewUploadModal = useCallback(() => {
    setRevisionParent(null);
    setUploadMode(storageInfo.nextcloudConfigured ? 'FILE' : 'LINK');
    setSelectedFile(null);
    setFormTitle('');
    setFormCategory('WIRING_DIAGRAM');
    setFormSubKode('');
    setFormDocNo('');
    setFormRevNo('Rev 00');
    setFormRevisionNote('');
    setFormExternalUrl('');
    setFormPinned(false);
    setUploadProgress(0);
    setUploadErr(null);
    setUploadModalOpen(true);
  }, [storageInfo.nextcloudConfigured]);

  const openRevisionModal = useCallback(
    (parent: EquipmentDocumentRow) => {
      setRevisionParent(parent);
      setUploadMode(
        parent.storage_type === 'EXTERNAL_LINK' || !storageInfo.nextcloudConfigured ? 'LINK' : 'FILE'
      );
      setSelectedFile(null);
      setFormTitle(parent.title);
      setFormCategory(parent.doc_category);
      setFormSubKode(parent.kode_sub_equipment || '');
      setFormDocNo(parent.doc_no || '');
      setFormRevNo(nextRevisionLabel(parent.rev_no));
      setFormRevisionNote('');
      setFormExternalUrl(parent.external_url || '');
      setFormPinned(parent.is_pinned);
      setUploadProgress(0);
      setUploadErr(null);
      setUploadModalOpen(true);
    },
    [storageInfo.nextcloudConfigured]
  );

  const openEditModal = useCallback((doc: EquipmentDocumentRow) => {
    setEditingDoc(doc);
    setFormTitle(doc.title);
    setFormCategory(doc.doc_category);
    setFormSubKode(doc.kode_sub_equipment || '');
    setFormDocNo(doc.doc_no || '');
    setFormRevNo(doc.rev_no);
    setFormRevisionNote(doc.revision_note || '');
    setFormExternalUrl(doc.external_url || '');
    setEditErr(null);
  }, []);

  function handleFilePicked(file: File | null) {
    setSelectedFile(file);
    setUploadErr(null);
    if (!file) return;
    if (file.size > MAX_CHUNKED_DOC_BYTES) {
      setUploadErr(
        tr(
          'Ukuran file melebihi 50 MB. Taruh file di folder Nextcloud lalu gunakan tombol "Sync Nextcloud".',
          'File exceeds 50 MB. Place it in the Nextcloud folder and click "Sync Nextcloud".'
        )
      );
      return;
    }
    if (!revisionParent) {
      if (!formTitle.trim()) {
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setFormTitle(cleanTitle);
      }
      setFormCategory(inferCategoryFromFileName(file.name));
    }
  }

  async function handleSubmitUpload(e: React.FormEvent) {
    e.preventDefault();
    setUploadErr(null);

    const cleanTitle = formTitle.trim();
    if (!cleanTitle) {
      setUploadErr(tr('Judul dokumen wajib diisi.', 'Document title is required.'));
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    const baseUrl = `/api/machines/${encodeURIComponent(kodeEquipment)}/documents`;

    try {
      if (uploadMode === 'LINK') {
        const res = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'EXTERNAL_LINK',
            title: cleanTitle,
            doc_category: formCategory,
            doc_no: formDocNo.trim() || null,
            rev_no: formRevNo.trim() || 'Rev 00',
            revision_note: formRevisionNote.trim() || null,
            kode_sub_equipment: formSubKode || null,
            external_url: formExternalUrl.trim(),
            is_pinned: formPinned,
            parent_doc_id: revisionParent?.id_doc ?? null,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Gagal menyimpan tautan dokumen.');
        setNotice({ tone: 'ok', text: json.message || 'Tautan dokumen berhasil disimpan.' });
        setUploadModalOpen(false);
        setReloadTick((n) => n + 1);
        return;
      }

      if (!selectedFile) {
        setUploadErr(tr('Pilih file dokumen terlebih dahulu.', 'Please select a document file first.'));
        return;
      }
      if (selectedFile.size > MAX_CHUNKED_DOC_BYTES) {
        setUploadErr(
          tr(
            'Ukuran file melebihi batas 50 MB. Gunakan folder Nextcloud + tombol Sync Nextcloud.',
            'File exceeds 50 MB limit. Use Nextcloud folder + Sync Nextcloud.'
          )
        );
        return;
      }

      // Jalur 1: Upload langsung (<= 3.5 MB)
      if (selectedFile.size <= MAX_DIRECT_DOC_BYTES) {
        setUploadProgress(35);
        const fd = new FormData();
        fd.append('file', selectedFile);
        fd.append('title', cleanTitle);
        fd.append('doc_category', formCategory);
        if (formDocNo.trim()) fd.append('doc_no', formDocNo.trim());
        fd.append('rev_no', formRevNo.trim() || 'Rev 00');
        if (formRevisionNote.trim()) fd.append('revision_note', formRevisionNote.trim());
        if (formSubKode) fd.append('kode_sub_equipment', formSubKode);
        fd.append('is_pinned', String(formPinned));
        if (revisionParent) fd.append('parent_doc_id', String(revisionParent.id_doc));

        const res = await fetch(baseUrl, { method: 'POST', body: fd });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Gagal mengunggah dokumen.');
        setUploadProgress(100);
        setNotice({ tone: 'ok', text: json.message || 'Dokumen berhasil diunggah.' });
        setUploadModalOpen(false);
        setReloadTick((n) => n + 1);
        return;
      }

      // Jalur 2: Nextcloud WebDAV Chunked Upload (> 3.5 MB s/d 50 MB)
      const initRes = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'CHUNK_INIT',
          file_name: selectedFile.name,
          file_size_bytes: selectedFile.size,
        }),
      });
      const initJson = await initRes.json();
      if (!initRes.ok) throw new Error(initJson?.error || 'Gagal memulai sesi upload file besar.');

      const uploadId = String(initJson.uploadId);
      const storagePath = String(initJson.storagePath);
      const totalChunks = Math.ceil(selectedFile.size / DOC_CHUNK_SIZE_BYTES);

      try {
        for (let idx = 0; idx < totalChunks; idx += 1) {
          const start = idx * DOC_CHUNK_SIZE_BYTES;
          const end = Math.min(selectedFile.size, start + DOC_CHUNK_SIZE_BYTES);
          const slice = selectedFile.slice(start, end);
          const chunkRes = await fetch(`${baseUrl}/chunk`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-upload-id': uploadId,
              'x-chunk-index': String(idx),
              'x-file-name': encodeURIComponent(selectedFile.name),
            },
            body: slice,
          });
          if (!chunkRes.ok) {
            const cj = await chunkRes.json().catch(() => ({}));
            throw new Error(cj?.error || `Gagal mengunggah bagian ${idx + 1}/${totalChunks}.`);
          }
          setUploadProgress(Math.min(92, Math.round(((idx + 1) / totalChunks) * 90)));
        }

        const completeRes = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'CHUNK_COMPLETE',
            upload_id: uploadId,
            storage_path: storagePath,
            file_name: selectedFile.name,
            file_size_bytes: selectedFile.size,
            title: cleanTitle,
            doc_category: formCategory,
            doc_no: formDocNo.trim() || null,
            rev_no: formRevNo.trim() || 'Rev 00',
            revision_note: formRevisionNote.trim() || null,
            kode_sub_equipment: formSubKode || null,
            is_pinned: formPinned,
            parent_doc_id: revisionParent?.id_doc ?? null,
          }),
        });
        const completeJson = await completeRes.json();
        if (!completeRes.ok) throw new Error(completeJson?.error || 'Gagal menggabungkan file di Nextcloud.');

        setUploadProgress(100);
        setNotice({ tone: 'ok', text: completeJson.message || 'Dokumen besar berhasil diunggah.' });
        setUploadModalOpen(false);
        setReloadTick((n) => n + 1);
      } catch (chunkErr) {
        await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'CHUNK_ABORT', upload_id: uploadId }),
        }).catch(() => {});
        throw chunkErr;
      }
    } catch (err: unknown) {
      setUploadErr(err instanceof Error ? err.message : 'Gagal menyimpan dokumen.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoc) return;
    setEditBusy(true);
    setEditErr(null);
    try {
      const res = await fetch(
        `/api/machines/${encodeURIComponent(kodeEquipment)}/documents/${editingDoc.id_doc}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'EDIT',
            title: formTitle.trim(),
            doc_category: formCategory,
            doc_no: formDocNo.trim() || null,
            rev_no: formRevNo.trim() || editingDoc.rev_no,
            revision_note: formRevisionNote.trim() || null,
            kode_sub_equipment: formSubKode || '',
            external_url: editingDoc.storage_type === 'EXTERNAL_LINK' ? formExternalUrl.trim() : undefined,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal menyimpan perubahan metadata.');
      setNotice({ tone: 'ok', text: json.message || 'Metadata dokumen diperbarui.' });
      setEditingDoc(null);
      setReloadTick((n) => n + 1);
    } catch (err: unknown) {
      setEditErr(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.');
    } finally {
      setEditBusy(false);
    }
  }

  async function handleRowAction(
    doc: EquipmentDocumentRow,
    action: 'TOGGLE_PIN' | 'ARCHIVE' | 'RESTORE' | 'HARD_DELETE'
  ) {
    if (action === 'ARCHIVE') {
      const ok = window.confirm(
        tr(
          `Arsipkan dokumen "${doc.title}" (${doc.rev_no})? Dokumen tidak akan tampil ke teknisi tetapi dapat dipulihkan oleh Manager/Admin.`,
          `Archive document "${doc.title}" (${doc.rev_no})? It will be hidden from technicians and can be restored later.`
        )
      );
      if (!ok) return;
    }
    if (action === 'HARD_DELETE') {
      const ok = window.confirm(
        tr(
          `HAPUS PERMANEN dokumen "${doc.title}" (${doc.rev_no}) dari database & Nextcloud? Tindakan ini tidak dapat dibatalkan.`,
          `PERMANENTLY DELETE "${doc.title}" (${doc.rev_no}) from database & Nextcloud? This cannot be undone.`
        )
      );
      if (!ok) return;
    }

    setRowBusyId(doc.id_doc);
    setNotice(null);
    try {
      const url = `/api/machines/${encodeURIComponent(kodeEquipment)}/documents/${doc.id_doc}`;
      const res =
        action === 'HARD_DELETE'
          ? await fetch(url, { method: 'DELETE' })
          : await fetch(url, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action }),
            });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal memproses dokumen.');
      setNotice({ tone: 'ok', text: json.message || 'Dokumen diperbarui.' });
      setReloadTick((n) => n + 1);
    } catch (err: unknown) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses dokumen.',
      });
    } finally {
      setRowBusyId(null);
    }
  }

  async function handleSyncNextcloud() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/machines/${encodeURIComponent(kodeEquipment)}/documents/sync`,
        { method: 'POST' }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Gagal menyinkronkan folder Nextcloud.');
      setNotice({ tone: 'ok', text: json.message || 'Sinkronisasi Nextcloud selesai.' });
      setReloadTick((n) => n + 1);
    } catch (err: unknown) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi Nextcloud.',
      });
    } finally {
      setSyncing(false);
    }
  }

  function getDocProxyUrl(doc: EquipmentDocumentRow, download = false): string {
    if (doc.storage_type === 'EXTERNAL_LINK' && doc.external_url) {
      return doc.external_url;
    }
    const base = `/api/machines/${encodeURIComponent(kodeEquipment)}/documents/${doc.id_doc}`;
    return download ? `${base}?download=1` : base;
  }

  return (
    <div className="space-y-3.5">
      {/* Header Toolbar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0F172A]">
              {tr('Repositori Dokumen Teknis Mesin', 'Machine Technical Document Repository')}
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {tr(
                `Manual OEM, wiring diagram, parts catalog & SOP untuk ${equipmentName} (${kodeEquipment}). Teknisi melihat versi ACTIVE terbaru secara default.`,
                `OEM manuals, wiring diagrams, parts catalogs & SOPs for ${equipmentName} (${kodeEquipment}). Technicians see latest ACTIVE revisions by default.`
              )}
            </p>
          </div>

          {canUpload && (
            <div className="flex flex-wrap items-center gap-2">
              {storageInfo.nextcloudConfigured && (
                <ActionButton
                  variant="secondary"
                  size="sm"
                  disabled={syncing}
                  onClick={() => void handleSyncNextcloud()}
                >
                  {syncing
                    ? tr('Menyinkronkan...', 'Syncing...')
                    : tr('Sync Nextcloud', 'Sync Nextcloud')}
                </ActionButton>
              )}
              <ActionButton variant="primary" size="sm" onClick={openNewUploadModal}>
                {tr('+ Unggah Dokumen / Link', '+ Upload Document / Link')}
              </ActionButton>
            </div>
          )}
        </div>

        {/* Search, Sub-Equipment & Revision Toggles */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={tr('Cari judul, no. dokumen, revisi, nama file...', 'Search title, doc no, revision, filename...')}
            className="min-h-[36px] min-w-[200px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
          />

          <select
            aria-label={tr('Filter Cakupan Sub-Equipment', 'Filter Sub-Equipment Scope')}
            value={subFilter}
            onChange={(e) => setSubFilter(e.target.value)}
            className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#334155]"
          >
            <option value="ALL">{tr('Semua Cakupan Aset', 'All Asset Scopes')}</option>
            <option value="__MACHINE_WIDE__">{tr('Umum / Seluruh Mesin', 'Machine-Wide')}</option>
            {subEquipments.map((s) => (
              <option key={s.kode_sub_equipment} value={s.kode_sub_equipment}>
                {s.sub_equipment}
              </option>
            ))}
          </select>

          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-slate-50 px-2.5 text-xs font-semibold text-[#334155]">
            <input
              type="checkbox"
              checked={includeHistory}
              onChange={(e) => setIncludeHistory(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#0284C7]"
            />
            <span>
              {tr('Riwayat Revisi', 'Revision History')} ({counts.superseded})
            </span>
          </label>

          {allowArchived && (
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-slate-50 px-2.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#0284C7]"
              />
              <span>
                {tr('Arsip', 'Archived')} ({counts.archived})
              </span>
            </label>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
              categoryFilter === 'ALL'
                ? 'border-[#0284C7] bg-[#0284C7] text-white'
                : 'border-[#CBD5E1] bg-slate-50 text-[#334155] hover:bg-slate-100'
            }`}
          >
            {tr('Semua', 'All')} ({counts.active})
          </button>
          {DOC_CATEGORIES.map((catKey) => {
            const meta = DOC_CATEGORY_META[catKey];
            const catCount = counts.byCategory[catKey] || 0;
            const active = categoryFilter === catKey;
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => setCategoryFilter(catKey)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? 'border-[#0284C7] bg-[#0284C7] text-white'
                    : 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50'
                }`}
              >
                {lang === 'en' ? meta.shortEn : meta.shortId}
                {catCount > 0 ? ` (${catCount})` : ''}
              </button>
            );
          })}
        </div>

        {canUpload && storageInfo.nextcloudConfigured && (
          <p className="mt-2.5 text-[11px] text-[#64748B]">
            {tr(
              `Tip file >50 MB: simpan langsung di folder Nextcloud "${storageInfo.docsRootDir}/${kodeEquipment.toUpperCase()}" lalu klik Sync Nextcloud.`,
              `Tip for files >50 MB: drop directly into Nextcloud folder "${storageInfo.docsRootDir}/${kodeEquipment.toUpperCase()}" then click Sync Nextcloud.`
            )}
          </p>
        )}
      </div>

      {/* Notices & Errors */}
      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            notice.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Document List */}
      {loading ? (
        <LoadingSkeleton variant="card" count={2} />
      ) : filteredDocs.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6">
          <EmptyState
            title={
              docs.length === 0
                ? tr('Belum Ada Dokumen Teknis untuk Mesin Ini', 'No Technical Documents Uploaded Yet')
                : tr('Tidak Ada Dokumen Sesuai Filter', 'No Documents Match Current Filters')
            }
            description={
              docs.length === 0
                ? canUpload
                  ? tr(
                      'Unggah manual operasi (PDF), wiring diagram, parts catalog, SOP/LOTO, atau tautan eksternal agar teknisi dapat membukanya cepat saat scan QR mesin.',
                      'Upload OEM manuals (PDF), wiring diagrams, parts catalogs, SOP/LOTO, or external links for rapid field access.'
                    )
                  : tr(
                      'Belum ada dokumen teknis aktif yang diunggah oleh Admin Sistem untuk mesin ini.',
                      'No active technical documents have been uploaded by System Admin for this machine yet.'
                    )
                : tr('Coba ubah kategori, sub-equipment, atau kata kunci pencarian.', 'Try adjusting category, sub-equipment, or search keywords.')
            }
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredDocs.map((doc) => {
            const catMeta = DOC_CATEGORY_META[doc.doc_category] || DOC_CATEGORY_META.MANUAL_BOOK;
            const typeBadge = getFileTypeBadge(doc);
            const previewKind = doc.storage_type === 'NEXTCLOUD' ? isPreviewableMime(doc.mime_type, doc.file_name) : null;
            const isSuperseded = doc.status === 'SUPERSEDED';
            const isArchived = doc.status === 'ARCHIVED';
            const canArchiveRow = canArchiveEquipmentDoc(userRole, isSystemAdmin);
            const busy = rowBusyId === doc.id_doc;

            return (
              <div
                key={doc.id_doc}
                className={`rounded-xl border bg-white p-3.5 shadow-xs transition ${
                  isArchived
                    ? 'border-rose-200/80 opacity-75'
                    : isSuperseded
                      ? 'border-amber-200/80 bg-amber-50/30'
                      : doc.is_pinned
                        ? 'border-sky-300 ring-1 ring-sky-200/60'
                        : 'border-[#E2E8F0]'
                }`}
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  {/* Left Info */}
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`mt-0.5 inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-lg border text-[11px] font-black tracking-tight ${typeBadge.cls}`}
                    >
                      {typeBadge.label}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {doc.is_pinned && doc.status === 'ACTIVE' && (
                          <span className="inline-flex items-center rounded-md border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-800">
                            PIN
                          </span>
                        )}
                        <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${catMeta.badgeCls}`}>
                          {lang === 'en' ? catMeta.shortEn : catMeta.shortId}
                        </span>
                        <span className="inline-flex items-center rounded-md border border-[#CBD5E1] bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#0F172A]">
                          {doc.rev_no}
                        </span>
                        {doc.doc_no && (
                          <span className="font-mono text-[11px] font-bold text-[#0369A1]">
                            {doc.doc_no}
                          </span>
                        )}
                        {isSuperseded && (
                          <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                            {tr('VERSI LAMA (DIGANTIKAN)', 'SUPERSEDED')}
                          </span>
                        )}
                        {isArchived && (
                          <span className="inline-flex items-center rounded-md border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-800">
                            {tr('DIARSIPKAN', 'ARCHIVED')}
                          </span>
                        )}
                      </div>

                      <h4 className="mt-1 text-sm font-extrabold text-[#0F172A] break-words">
                        {doc.title}
                      </h4>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#64748B]">
                        <span>
                          <strong>{tr('Cakupan', 'Scope')}:</strong>{' '}
                          {doc.sub_equipment || tr('Seluruh Mesin', 'Machine-Wide')}
                        </span>
                        {doc.file_name && <span className="truncate max-w-[240px]">{doc.file_name}</span>}
                        {doc.file_size_bytes !== null && (
                          <span className="font-semibold text-[#475569]">{formatFileSize(doc.file_size_bytes)}</span>
                        )}
                        <span>
                          {tr('Diunggah', 'Uploaded')}: <strong>{doc.uploaded_by}</strong> ·{' '}
                          {formatLocaleDate(doc.uploaded_at, lang)}
                        </span>
                      </div>

                      {doc.revision_note && (
                        <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11.5px] text-[#334155]">
                          <strong>{tr('Catatan', 'Note')}:</strong> {doc.revision_note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
                    {doc.storage_type === 'EXTERNAL_LINK' ? (
                      <a
                        href={getDocProxyUrl(doc, false)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0369A1]"
                      >
                        {tr('Buka Tautan ↗', 'Open Link ↗')}
                      </a>
                    ) : (
                      <>
                        {previewKind && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="inline-flex min-h-[34px] items-center rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0369A1]"
                          >
                            {tr('Pratinjau', 'Preview')}
                          </button>
                        )}
                        <a
                          href={getDocProxyUrl(doc, true)}
                          download={doc.file_name || undefined}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-slate-50"
                        >
                          {tr('Unduh', 'Download')}
                        </a>
                      </>
                    )}

                    {canUpload && doc.status === 'ACTIVE' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openRevisionModal(doc)}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-[#0369A1] hover:bg-sky-100 disabled:opacity-50"
                        >
                          {tr('+ Revisi', '+ Revision')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRowAction(doc, 'TOGGLE_PIN')}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] hover:bg-slate-50 disabled:opacity-50"
                        >
                          {doc.is_pinned ? tr('Lepas Pin', 'Unpin') : 'Pin'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEditModal(doc)}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] hover:bg-slate-50 disabled:opacity-50"
                        >
                          Edit
                        </button>
                      </>
                    )}

                    {canArchiveRow && doc.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRowAction(doc, 'ARCHIVE')}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        {tr('Arsipkan', 'Archive')}
                      </button>
                    )}

                    {canArchiveRow && doc.status === 'ARCHIVED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRowAction(doc, 'RESTORE')}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        {tr('Pulihkan', 'Restore')}
                      </button>
                    )}

                    {canHardDelete && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRowAction(doc, 'HARD_DELETE')}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        {tr('Hapus', 'Delete')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL UNGGAH DOKUMEN / REVISI BARU / TAUTAN EKSTERNAL             */}
      {/* ================================================================= */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={revisionParent ? 'Upload Revisi Dokumen' : 'Unggah Dokumen Teknis'}
          onClick={() => !uploading && setUploadModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitUpload}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:max-w-xl md:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  {revisionParent
                    ? tr(`Upload Revisi Baru — ${revisionParent.title}`, `Upload New Revision — ${revisionParent.title}`)
                    : tr('Unggah Dokumen Teknis Mesin', 'Upload Machine Technical Document')}
                </h3>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  {kodeEquipment} — {equipmentName}
                  {revisionParent
                    ? ` · ${tr('Versi sebelumnya otomatis menjadi SUPERSEDED', 'Previous revision automatically becomes SUPERSEDED')}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                disabled={!storageInfo.nextcloudConfigured || uploading}
                onClick={() => setUploadMode('FILE')}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  uploadMode === 'FILE'
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A] disabled:opacity-40'
                }`}
              >
                {tr('Upload File (Nextcloud ≤ 50 MB)', 'Upload File (Nextcloud ≤ 50 MB)')}
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadMode('LINK')}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  uploadMode === 'LINK'
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tr('Tautan Eksternal (Drive / Nextcloud)', 'External Link (Drive / Nextcloud)')}
              </button>
            </div>

            {uploadErr && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {uploadErr}
              </div>
            )}

            <div className="mt-3.5 space-y-3">
              {uploadMode === 'FILE' ? (
                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('Pilih File Dokumen *', 'Select Document File *')}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ALLOWED_DOC_EXTENSIONS.map((e) => `.${e}`).join(',')}
                    disabled={uploading}
                    onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                    className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-slate-50 p-2 text-xs text-[#0F172A] file:mr-3 file:rounded-md file:border-0 file:bg-[#0284C7] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
                  />
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    {tr(
                      'Format: PDF, PNG, JPG, WebP, XLSX, DOCX · Maksimal 50 MB (file >3,5 MB diunggah otomatis per potongan).',
                      'Formats: PDF, PNG, JPG, WebP, XLSX, DOCX · Max 50 MB (files >3.5 MB auto-chunked).'
                    )}
                  </p>
                  {selectedFile && (
                    <p className="mt-1 text-xs font-semibold text-[#0369A1]">
                      {selectedFile.name} ({formatFileSize(selectedFile.size)})
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('URL Tautan Dokumen (https://) *', 'Document Link URL (https://) *')}
                  </label>
                  <input
                    type="url"
                    required
                    disabled={uploading}
                    value={formExternalUrl}
                    onChange={(e) => setFormExternalUrl(e.target.value)}
                    placeholder="https://cloud.perusahaan.co.id/s/... atau https://drive.google.com/..."
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#334155]">
                  {tr('Judul Dokumen *', 'Document Title *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={255}
                  disabled={uploading}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={tr('Contoh: Wiring Diagram Panel Utama BOW 1+1', 'Example: Main Panel Wiring Diagram')}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('Kategori Dokumen *', 'Category *')}
                  </label>
                  <select
                    value={formCategory}
                    disabled={uploading}
                    onChange={(e) => setFormCategory(e.target.value as EquipmentDocCategory)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-semibold text-[#0F172A]"
                  >
                    {DOC_CATEGORIES.map((k) => (
                      <option key={k} value={k}>
                        {lang === 'en' ? DOC_CATEGORY_META[k].labelEn : DOC_CATEGORY_META[k].labelId}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('Cakupan Sub-Equipment (Opsional)', 'Sub-Equipment Scope (Optional)')}
                  </label>
                  <select
                    value={formSubKode}
                    disabled={uploading}
                    onChange={(e) => setFormSubKode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-semibold text-[#0F172A]"
                  >
                    <option value="">{tr('Umum / Seluruh Mesin', 'General / Machine-Wide')}</option>
                    {subEquipments.map((s) => (
                      <option key={s.kode_sub_equipment} value={s.kode_sub_equipment}>
                        {s.sub_equipment}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('No. Dokumen ISO / Internal (Opsional)', 'ISO / Internal Doc No. (Optional)')}
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    disabled={uploading}
                    value={formDocNo}
                    onChange={(e) => setFormDocNo(e.target.value)}
                    placeholder="Contoh: WI-MTC-BWA-01"
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#334155]">
                    {tr('Nomor Revisi', 'Revision No.')}
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    disabled={uploading}
                    value={formRevNo}
                    onChange={(e) => setFormRevNo(e.target.value)}
                    placeholder="Rev 00"
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#334155]">
                  {tr('Catatan / Ringkasan Perubahan (Opsional)', 'Revision Note / Summary (Optional)')}
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={uploading}
                  value={formRevisionNote}
                  onChange={(e) => setFormRevisionNote(e.target.value)}
                  placeholder={tr(
                    'Contoh: Update wiring setelah penggantian inverter Yaskawa A1000 → GA700',
                    'Example: Updated wiring after inverter upgrade'
                  )}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E2E8F0] bg-slate-50 px-3 py-2 text-xs font-semibold text-[#334155]">
                <input
                  type="checkbox"
                  checked={formPinned}
                  disabled={uploading}
                  onChange={(e) => setFormPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
                />
                <span>{tr('Sematkan (Pin) di posisi teratas untuk akses cepat teknisi', 'Pin to top for quick technician access')}</span>
              </label>

              {uploading && uploadMode === 'FILE' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-bold text-[#0369A1]">
                    <span>{tr('Mengunggah ke Nextcloud...', 'Uploading to Nextcloud...')}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-[#0284C7] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadModalOpen(false)}
                className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-bold text-[#475569]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="min-h-[38px] rounded-lg bg-[#0284C7] px-4 text-xs font-bold text-white hover:bg-[#0369A1] disabled:opacity-50"
              >
                {uploading
                  ? tr('Menyimpan...', 'Saving...')
                  : revisionParent
                    ? tr('Simpan Revisi Baru', 'Save New Revision')
                    : tr('Simpan Dokumen', 'Save Document')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL EDIT METADATA                                               */}
      {/* ================================================================= */}
      {editingDoc && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Metadata Dokumen"
          onClick={() => !editBusy && setEditingDoc(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:max-w-lg md:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#0F172A]">
                {tr('Edit Metadata Dokumen', 'Edit Document Metadata')}
              </h3>
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditingDoc(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B]"
              >
                ✕
              </button>
            </div>

            {editErr && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {editErr}
              </div>
            )}

            <div className="mt-3 space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#334155]">Judul *</label>
                <input
                  type="text"
                  required
                  maxLength={255}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#334155]">Kategori</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as EquipmentDocCategory)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-semibold text-[#0F172A]"
                  >
                    {DOC_CATEGORIES.map((k) => (
                      <option key={k} value={k}>
                        {lang === 'en' ? DOC_CATEGORY_META[k].labelEn : DOC_CATEGORY_META[k].labelId}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#334155]">Sub-Equipment</label>
                  <select
                    value={formSubKode}
                    onChange={(e) => setFormSubKode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-semibold text-[#0F172A]"
                  >
                    <option value="">{tr('Umum / Seluruh Mesin', 'General / Machine-Wide')}</option>
                    {subEquipments.map((s) => (
                      <option key={s.kode_sub_equipment} value={s.kode_sub_equipment}>
                        {s.sub_equipment}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#334155]">No. Dokumen</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formDocNo}
                    onChange={(e) => setFormDocNo(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#334155]">Revisi</label>
                  <input
                    type="text"
                    maxLength={24}
                    value={formRevNo}
                    onChange={(e) => setFormRevNo(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-bold text-[#0F172A]"
                  />
                </div>
              </div>

              {editingDoc.storage_type === 'EXTERNAL_LINK' && (
                <div>
                  <label className="block text-xs font-bold text-[#334155]">URL Tautan *</label>
                  <input
                    type="url"
                    required
                    value={formExternalUrl}
                    onChange={(e) => setFormExternalUrl(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#334155]">Catatan Revisi</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={formRevisionNote}
                  onChange={(e) => setFormRevisionNote(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditingDoc(null)}
                className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-bold text-[#475569]"
              >
                {tr('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="min-h-[38px] rounded-lg bg-[#0284C7] px-4 text-xs font-bold text-white hover:bg-[#0369A1] disabled:opacity-50"
              >
                {editBusy ? tr('Menyimpan...', 'Saving...') : tr('Simpan Perubahan', 'Save Changes')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL PRATINJAU PDF & GAMBAR                                      */}
      {/* ================================================================= */}
      {previewDoc && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 ${
            previewExpanded ? 'p-0' : 'p-3 md:p-6'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={previewDoc.title}
          onClick={() => {
            setPreviewDoc(null);
            setPreviewExpanded(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`flex flex-col overflow-hidden border border-[#CBD5E1] bg-white shadow-2xl ${
              previewExpanded
                ? 'h-screen w-screen rounded-none border-0'
                : 'h-[88vh] w-full max-w-5xl rounded-2xl'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-slate-50 px-4 py-2.5">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-extrabold text-[#0F172A]">
                  {previewDoc.title}{' '}
                  <span className="text-xs font-bold text-[#0369A1]">({previewDoc.rev_no})</span>
                </h4>
                <p className="truncate text-[11px] text-[#64748B]">
                  {previewDoc.file_name || previewDoc.kode_equipment}
                  {previewDoc.file_size_bytes !== null ? ` · ${formatFileSize(previewDoc.file_size_bytes)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-slate-100"
                >
                  {previewExpanded ? tr('Perkecil', 'Restore') : tr('Layar Penuh', 'Fullscreen')}
                </button>
                <a
                  href={getDocProxyUrl(previewDoc, false)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#0F172A] hover:bg-slate-100"
                >
                  {tr('Tab Baru ↗', 'New Tab ↗')}
                </a>
                <a
                  href={getDocProxyUrl(previewDoc, true)}
                  download={previewDoc.file_name || undefined}
                  className="rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0369A1]"
                >
                  {tr('Unduh', 'Download')}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDoc(null);
                    setPreviewExpanded(false);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-xs font-bold text-[#334155]"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-2">
              {isPreviewableMime(previewDoc.mime_type, previewDoc.file_name) === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getDocProxyUrl(previewDoc, false)}
                  alt={previewDoc.title}
                  className="max-h-full max-w-full rounded-lg object-contain shadow-sm"
                />
              ) : (
                <iframe
                  src={getDocProxyUrl(previewDoc, false)}
                  title={previewDoc.title}
                  className="h-full w-full rounded-lg border border-[#CBD5E1] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
