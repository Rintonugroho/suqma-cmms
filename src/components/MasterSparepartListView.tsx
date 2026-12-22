'use client';
import InstantQrModal, { type InstantQrItem } from '@/components/InstantQrModal';
import { fetchMasterCached, getCachedPartCategories, setCachedPartCategories, useDebouncedValue } from '@/lib/clientCache';

import { useCallback, useEffect, useMemo, useState } from 'react';
import PartEditModal, { type PartCategoryOption } from '@/components/PartEditModal';

interface MasterSparepartItem {
  item_id: string;
  nama_part: string;
  equipment: string;
  sub_equipment: string;
}

interface EquipOption {
  kode_equipment: string;
  equipment: string;
}

interface SubEquipOption {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
}

interface SparepartListPayload {
  data: MasterSparepartItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalRows: number;
    totalPages: number;
  };
  equipments?: EquipOption[];
}

interface FullPartRow {
  item_id: string;
  category: string;
  type_name: string | null;
  sub_category: string | null;
  descriptions: string;
  unit: string;
  kode_equipment: string | null;
  equipment: string | null;
  sub_equipment?: string | null;
  usages?: Array<{
    kode_equipment: string;
    equipment: string;
    kode_sub_equipment?: string | null;
    sub_equipment?: string | null;
  }>;
  location: string | null;
  min_stock: number;
  max_stock: number | null;
  lead_time_days: number;
  local_import: string;
  risk_level: string;
  default_supplier: string | null;
  current_stock: number;
  is_critical: boolean;
  aktif: boolean;
}

export default function MasterSparepartListView({
  isSystemAdmin = false,
}: {
  isSystemAdmin?: boolean;
}) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [category, setCategory] = useState('SPAREPART');
  const [equipment, setEquipment] = useState('ALL');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [equipOptions, setEquipOptions] = useState<EquipOption[]>([]);
  const [subEquipOptions, setSubEquipOptions] = useState<SubEquipOption[]>([]);
  const [partCategories, setPartCategories] = useState<PartCategoryOption[]>([]);
  const [payload, setPayload] = useState<SparepartListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal Edit (memakai PartEditModal yang sudah teruji)
  const [editingPart, setEditingPart] = useState<FullPartRow | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);

  // Modal Tambah Part Baru
  const [showAdd, setShowAdd] = useState(false);
  const [instantQr, setInstantQr] = useState<{ heading: string; items: InstantQrItem[] } | null>(null);
  const [savingAdd, setSavingAdd] = useState(false);
  const [generatingId, setGeneratingId] = useState(false);
  const [addForm, setAddForm] = useState({
    item_id: '',
    category: 'MECHANICAL',
    type_name: '',
    sub_category: '',
    descriptions: '',
    unit: 'pcs',
    kode_equipment: 'SMP-GEN',
    equipment: 'GENERAL',
    kode_sub_equipment: '',
    sub_equipment: '',
    location: '',
    min_stock: '1',
    current_stock: '0',
    lead_time_days: '7',
    local_import: 'Local',
    is_critical: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    const needMeta = equipOptions.length === 0;
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: '50',
      category,
      equipment,
      ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
      ...(needMeta ? { meta: '1' } : {}),
    });

    queueMicrotask(() => {
      if (!controller.signal.aborted) setLoading(true);
    });
    fetch('/api/master/spareparts?' + qs.toString(), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat Master Sparepart.'))))
      .then((d: SparepartListPayload) => {
        if (controller.signal.aborted) return;
        setPayload(d);
        if (Array.isArray(d.equipments) && d.equipments.length > 0) {
          setEquipOptions(d.equipments);
        }
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setNotice({
          type: 'err',
          text: e instanceof Error ? e.message : 'Gagal memuat Master Sparepart.',
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [page, category, equipment, debouncedSearch, reloadKey, equipOptions.length]);

  const ensureAdminMeta = useCallback(async () => {
    if (subEquipOptions.length > 0 && partCategories.length > 0) return;
    const cachedCats = getCachedPartCategories<PartCategoryOption>();
    if (cachedCats && cachedCats.length > 0) {
      setPartCategories(cachedCats);
      try {
        const masterData = await fetchMasterCached<{
          equipmentSub?: Array<{
            kode_equipment: string;
            equipment: string;
            kode_sub_equipment: string;
            sub_equipment: string;
          }>;
        }>(false);
        const eqSubs = Array.isArray(masterData?.equipmentSub) ? masterData.equipmentSub : [];
        if (eqSubs.length > 0) {
          const eqMap = new Map<string, EquipOption>();
          for (const r of eqSubs) {
            if (r.kode_equipment && r.equipment && !eqMap.has(r.kode_equipment)) {
              eqMap.set(r.kode_equipment, { kode_equipment: r.kode_equipment, equipment: r.equipment });
            }
          }
          if (eqMap.size > 0) setEquipOptions(Array.from(eqMap.values()));
          setSubEquipOptions(eqSubs);
          return;
        }
      } catch {
        // fallback ke endpoint parts meta
      }
    }
    const res = await fetch('/api/sparepart/parts?limit=1&meta=1', { cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      if (Array.isArray(d.equipments) && d.equipments.length > 0) setEquipOptions(d.equipments);
      if (Array.isArray(d.subEquipments)) setSubEquipOptions(d.subEquipments);
      if (Array.isArray(d.categories)) {
        setPartCategories(d.categories);
        setCachedPartCategories(d.categories);
      }
    }
  }, [subEquipOptions.length, partCategories.length]);

  const fetchNextItemId = useCallback(async (cat: string) => {
    setGeneratingId(true);
    try {
      const res = await fetch(`/api/sparepart/parts/next-id?category=${encodeURIComponent(cat)}`, {
        cache: 'no-store',
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.item_id) {
        setAddForm((prev) => ({ ...prev, category: cat, item_id: String(d.item_id) }));
      }
    } finally {
      setGeneratingId(false);
    }
  }, []);

  async function openAddModal() {
    setNotice(null);
    setAddForm({
      item_id: '',
      category: 'MECHANICAL',
      type_name: '',
      sub_category: '',
      descriptions: '',
      unit: 'pcs',
      kode_equipment: 'SMP-GEN',
      equipment: 'GENERAL',
      kode_sub_equipment: '',
      sub_equipment: '',
      location: '',
      min_stock: '1',
      current_stock: '0',
      lead_time_days: '7',
      local_import: 'Local',
      is_critical: false,
    });
    setShowAdd(true);
    await Promise.all([ensureAdminMeta(), fetchNextItemId('MECHANICAL')]);
  }

  async function openEditPart(itemId: string) {
    setLoadingEditId(itemId);
    setNotice(null);
    try {
      await ensureAdminMeta();
      const res = await fetch(
        `/api/sparepart/parts?limit=15&includeInactive=1&q=${encodeURIComponent(itemId)}`,
        { cache: 'no-store' }
      );
      const d = await res.json().catch(() => ({}));
      const rows: FullPartRow[] = res.ok && Array.isArray(d.data) ? d.data : [];
      const exact = rows.find((r) => r.item_id.trim().toUpperCase() === itemId.trim().toUpperCase());
      if (!exact) {
        setNotice({ type: 'err', text: `Detail part ${itemId} tidak ditemukan.` });
        return;
      }
      setEditingPart(exact);
    } finally {
      setLoadingEditId(null);
    }
  }

  async function handleSaveNewPart(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.descriptions.trim()) {
      setNotice({ type: 'err', text: 'Nama / deskripsi part wajib diisi.' });
      return;
    }
    setSavingAdd(true);
    setNotice(null);
    try {
      const usages =
        addForm.kode_equipment && addForm.kode_equipment !== 'SMP-GEN'
          ? [
              {
                kode_equipment: addForm.kode_equipment,
                equipment: addForm.equipment,
                kode_sub_equipment: addForm.kode_sub_equipment || null,
                sub_equipment: addForm.sub_equipment || null,
              },
            ]
          : [];
      const res = await fetch('/api/sparepart/parts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...addForm,
          auto_generated: true,
          usages,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menambahkan sparepart baru.' });
        return;
      }
      setShowAdd(false);
      setNotice({
        type: 'ok',
        text: `Sparepart ${d.part?.item_id || addForm.item_id} berhasil ditambahkan ke Master Sparepart.`,
      });
      const createdId = String(d.part?.item_id || addForm.item_id || '').trim().toUpperCase();
      if (createdId) {
        const partRec = (d.part || {}) as Record<string, unknown>;
        const formRec = addForm as unknown as Record<string, unknown>;
        setInstantQr({
          heading: `QR Code Sparepart Baru (${createdId})`,
          items: [
            {
              badgeLabel: 'QR Sparepart',
              code: createdId,
              title: String(partRec.descriptions || formRec.descriptions || createdId).trim(),
              subtitle: String(partRec.category || formRec.category || 'SPAREPART').trim(),
              location: String(partRec.location || formRec.location || '').trim(),
              qrPayload: createdId,
            },
          ],
        });
      }
      setReloadKey((k) => k + 1);
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    setNotice(null);
    try {
      const qs = new URLSearchParams({
        category,
        equipment,
        ...(search.trim() ? { q: search.trim() } : {}),
      });
      const res = await fetch('/api/master/spareparts/export?' + qs.toString(), {
        cache: 'no-store',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Gagal mengekspor Master Sparepart.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Master_Sparepart_SUQMA_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  const filteredTypes = useMemo(() => {
    const catU = addForm.category.trim().toUpperCase();
    const set = new Set<string>();
    for (const c of partCategories) {
      if (String(c.category || '').trim().toUpperCase() === catU && c.type_name) {
        set.add(c.type_name.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [partCategories, addForm.category]);

  const filteredSubs = useMemo(() => {
    const catU = addForm.category.trim().toUpperCase();
    const tU = addForm.type_name.trim().toUpperCase();
    const set = new Set<string>();
    for (const c of partCategories) {
      if (String(c.category || '').trim().toUpperCase() !== catU) continue;
      if (tU && String(c.type_name || '').trim().toUpperCase() !== tU) continue;
      if (c.sub_category) set.add(c.sub_category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [partCategories, addForm.category, addForm.type_name]);

  const filteredSubEquipments = useMemo(() => {
    const kode = addForm.kode_equipment.trim().toUpperCase();
    if (!kode || kode === 'SMP-GEN') return [];
    return subEquipOptions.filter((s) => s.kode_equipment.trim().toUpperCase() === kode);
  }, [subEquipOptions, addForm.kode_equipment]);

  const rows = payload?.data ?? [];
  const pag = payload?.pagination ?? { page: 1, pageSize: 50, totalRows: 0, totalPages: 1 };
  const startNo = (pag.page - 1) * pag.pageSize;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Master Sparepart ({pag.totalRows} item)
          </h2>
          <p className="text-xs text-slate-500">
            {isSystemAdmin
              ? 'Admin Sistem: dapat menambah, mengedit, dan mengekspor daftar Master Sparepart ke Excel.'
              : 'Mode lihat saja (read-only). Tambah, edit, dan export Excel khusus Admin Sistem.'}
          </p>
        </div>
        {isSystemAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void openAddModal()}
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
            >
              + Tambah Part
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportExcel()}
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              {exporting ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="px-1 text-[11px]">
            ✕
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Cari Item ID, Nama Part, Equipment, atau Sub Equipment..."
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        />
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="SPAREPART">Sparepart Fisik (Mech/Elec/Cons)</option>
          <option value="ALL">Semua Kategori (Termasuk Jasa)</option>
          <option value="MECHANICAL">MECHANICAL</option>
          <option value="ELECTRICAL">ELECTRICAL</option>
          <option value="CONSUMABLE">CONSUMABLE</option>
          <option value="SERVICE">SERVICE / JASA</option>
        </select>
        <select
          value={equipment}
          onChange={(e) => {
            setEquipment(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">Semua Mesin</option>
          <option value="SMP-GEN">GENERAL (Umum)</option>
          {equipOptions.map((eq) => (
            <option key={eq.kode_equipment} value={eq.kode_equipment}>
              {eq.equipment} ({eq.kode_equipment})
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[680px] border-collapse text-xs">
          <thead className="bg-slate-900 text-left text-[11px] text-white">
            <tr>
              <th className="w-12 px-3 py-2 text-center">No</th>
              <th className="w-28 px-3 py-2">Item ID</th>
              <th className="px-3 py-2">Nama Part</th>
              <th className="w-48 px-3 py-2">Equipment</th>
              <th className="w-56 px-3 py-2">Sub Equipment</th>
              {isSystemAdmin && <th className="w-20 px-3 py-2 text-center">Aksi</th>}
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 transition-opacity duration-150 ${loading && rows.length > 0 ? 'opacity-60 pointer-events-none' : ''}`}>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={isSystemAdmin ? 6 : 5} className="px-3 py-8 text-center text-slate-500">
                  Memuat daftar Master Sparepart...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={isSystemAdmin ? 6 : 5} className="px-3 py-8 text-center text-slate-500">
                  Tidak ada data sparepart sesuai filter.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={r.item_id} className="hover:bg-slate-50/80">
                  <td className="px-3 py-2 text-center text-slate-500">{startNo + idx + 1}</td>
                  <td className="px-3 py-2 font-mono font-bold text-slate-900">{r.item_id}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{r.nama_part}</td>
                  <td className="px-3 py-2 text-slate-700">{r.equipment || 'GENERAL'}</td>
                  <td className="px-3 py-2 text-slate-600">{r.sub_equipment || '-'}</td>
                  {isSystemAdmin && (
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        disabled={loadingEditId === r.item_id}
                        onClick={() => void openEditPart(r.item_id)}
                        className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                      >
                        {loadingEditId === r.item_id ? '...' : 'Edit'}
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between pt-1 text-xs">
        <button
          type="button"
          disabled={pag.page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
        >
          ← Sebelumnya
        </button>
        <span className="text-slate-600">
          Hal {pag.page} / {pag.totalPages} ({pag.totalRows} item)
        </span>
        <button
          type="button"
          disabled={pag.page >= pag.totalPages}
          onClick={() => setPage((p) => Math.min(pag.totalPages, p + 1))}
          className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
        >
          Berikutnya →
        </button>
      </div>

      {/* Pop-up Modal Tambah Part Baru (Admin Sistem) */}
      {showAdd && isSystemAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingAdd) setShowAdd(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <form
            onSubmit={handleSaveNewPart}
            className="max-h-[90vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">Tambah Master Sparepart Baru</h3>
              <button
                type="button"
                disabled={savingAdd}
                onClick={() => setShowAdd(false)}
                className="rounded-md px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kategori *</label>
                <select
                  value={addForm.category}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setAddForm((prev) => ({
                      ...prev,
                      category: cat,
                      type_name: '',
                      sub_category: '',
                      unit: cat === 'SERVICE' ? 'lot' : prev.unit || 'pcs',
                    }));
                    void fetchNextItemId(cat);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="MECHANICAL">MECHANICAL</option>
                  <option value="ELECTRICAL">ELECTRICAL</option>
                  <option value="CONSUMABLE">CONSUMABLE</option>
                  <option value="SERVICE">SERVICE / JASA</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Item ID (Otomatis)</label>
                <input
                  required
                  value={generatingId ? 'Membuat ID...' : addForm.item_id}
                  onChange={(e) => setAddForm({ ...addForm, item_id: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-bold"
                />
              </div>

              {addForm.category !== 'SERVICE' && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Tipe / Kelompok</label>
                    <select
                      value={addForm.type_name}
                      onChange={(e) =>
                        setAddForm({ ...addForm, type_name: e.target.value, sub_category: '' })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- Pilih Kelompok --</option>
                      {filteredTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Sub-Kategori</label>
                    <select
                      value={addForm.sub_category}
                      onChange={(e) => setAddForm({ ...addForm, sub_category: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- Pilih Sub-Kategori --</option>
                      {filteredSubs.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Nama / Deskripsi Part *</label>
                <input
                  required
                  value={addForm.descriptions}
                  onChange={(e) => setAddForm({ ...addForm, descriptions: e.target.value })}
                  placeholder="Contoh: Ball Bearing SKF 6207-2Z/C3"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Equipment</label>
                <select
                  value={addForm.kode_equipment}
                  onChange={(e) => {
                    const kode = e.target.value;
                    const hit = equipOptions.find((eq) => eq.kode_equipment === kode);
                    setAddForm({
                      ...addForm,
                      kode_equipment: kode,
                      equipment: kode === 'SMP-GEN' ? 'GENERAL' : hit?.equipment || 'GENERAL',
                      kode_sub_equipment: '',
                      sub_equipment: '',
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="SMP-GEN">GENERAL (Umum)</option>
                  {equipOptions.map((eq) => (
                    <option key={eq.kode_equipment} value={eq.kode_equipment}>
                      {eq.equipment} ({eq.kode_equipment})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Sub-Equipment</label>
                <select
                  value={addForm.kode_sub_equipment}
                  disabled={filteredSubEquipments.length === 0}
                  onChange={(e) => {
                    const subKode = e.target.value;
                    const hit = filteredSubEquipments.find((s) => s.kode_sub_equipment === subKode);
                    setAddForm({
                      ...addForm,
                      kode_sub_equipment: subKode,
                      sub_equipment: hit?.sub_equipment || '',
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                >
                  <option value="">-- Opsional / Umum Mesin --</option>
                  {filteredSubEquipments.map((s) => (
                    <option key={s.kode_sub_equipment} value={s.kode_sub_equipment}>
                      {s.sub_equipment} ({s.kode_sub_equipment})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Satuan</label>
                <input
                  value={addForm.unit}
                  onChange={(e) => setAddForm({ ...addForm, unit: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Lokasi Rak</label>
                <input
                  value={addForm.location}
                  onChange={(e) => setAddForm({ ...addForm, location: e.target.value })}
                  placeholder="Contoh: R1-A2"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Stok Awal</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={addForm.current_stock}
                  onChange={(e) => setAddForm({ ...addForm, current_stock: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Minimum Stok</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={addForm.min_stock}
                  onChange={(e) => setAddForm({ ...addForm, min_stock: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={addForm.is_critical}
                onChange={(e) => setAddForm({ ...addForm, is_critical: e.target.checked })}
              />
              Tandai sebagai Sparepart Kritis
            </label>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={savingAdd}
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingAdd || generatingId}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {savingAdd ? 'Menyimpan...' : 'Simpan Part Baru'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Part (Admin Sistem) */}
      <PartEditModal
        part={editingPart}
        equipOptions={equipOptions}
        subEquipOptions={subEquipOptions}
        partCategories={partCategories}
        onClose={() => setEditingPart(null)}
        onSaved={(msg) => {
          setEditingPart(null);
          setNotice({ type: 'ok', text: msg });
          setReloadKey((k) => k + 1);
        }}
      />
      {instantQr && (
        <InstantQrModal
          heading={instantQr.heading}
          items={instantQr.items}
          defaultSize="70x40"
          onClose={() => setInstantQr(null)}
        />
      )}
    </div>
  );
}
