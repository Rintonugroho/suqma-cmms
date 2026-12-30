'use client';
import { invalidateMasterCache } from '@/lib/clientCache';

import { useCallback, useEffect, useMemo, useState } from 'react';

export interface MasterPartCatRow {
  sub_cat_code: string;
  category: string;
  type_code: string;
  type_name: string;
  sub_category: string;
  description: string;
  sku_count: number;
}

const CATEGORIES = ['MECHANICAL', 'ELECTRICAL', 'CONSUMABLE', 'SERVICE'] as const;

export default function MasterPartCategoryManager({
  canEdit,
  canAddSub,
  canExport,
}: {
  canEdit: boolean;
  canAddSub: boolean;
  canExport?: boolean;
}) {
  const [rows, setRows] = useState<MasterPartCatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const allowExport = typeof canExport === 'boolean' ? canExport : canEdit;
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filter
  const [catFilter, setCatFilter] = useState<string>('MECHANICAL');
  const [familyFilter, setFamilyFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Form tambah baru
  const [showAdd, setShowAdd] = useState(false);
  const [addCat, setAddCat] = useState<string>('MECHANICAL');
  const [addFamilyMode, setAddFamilyMode] = useState<'EXISTING' | 'NEW'>('EXISTING');
  const [addFamily, setAddFamily] = useState('');
  const [addNewFamily, setAddNewFamily] = useState('');
  const [addSub, setAddSub] = useState('');
  const [addDesc, setAddDesc] = useState('');

  // Modal Edit / Pindah Kelompok
  const [editing, setEditing] = useState<MasterPartCatRow | null>(null);
  const [editTypeName, setEditTypeName] = useState('');
  const [editNewFamilyMode, setEditNewFamilyMode] = useState(false);
  const [editSub, setEditSub] = useState('');
  const [editDesc, setEditDesc] = useState('');

  // Modal Merge
  const [merging, setMerging] = useState<MasterPartCatRow | null>(null);
  const [mergeTargetCode, setMergeTargetCode] = useState('');
  const [mergeSearch, setMergeSearch] = useState('');

  // Modal Rename Family
  const [renamingFamily, setRenamingFamily] = useState<string | null>(null);
  const [renameFamilyTo, setRenameFamilyTo] = useState('');

  async function handleExportExcel() {
    setExporting(true);
    setNotice(null);
    try {
      const qs = new URLSearchParams({ type: 'kategori_sparepart', category: catFilter });
      if (catFilter !== 'ALL' && familyFilter !== 'ALL') qs.set('family', familyFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await fetch('/api/master/export?' + qs.toString(), { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: err.error || 'Gagal mengekspor Kategori Sparepart.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Master_Kategori_Sparepart_SUQMA_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  async function loadData() {
    setLoading(true);
    try {
      const res = await fetch('/api/sparepart/categories', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat kategori sparepart.' });
        return;
      }
      setRows(Array.isArray(d.data) ? d.data : []);
    } catch {
      setNotice({ type: 'err', text: 'Gagal terhubung ke server.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch('/api/sparepart/categories', { cache: 'no-store' })
      .then(async (res) => ({ ok: res.ok, d: await res.json() }))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok) {
          setNotice({ type: 'err', text: d.error || 'Gagal memuat kategori sparepart.' });
          return;
        }
        setRows(Array.isArray(d.data) ? d.data : []);
      })
      .catch(() => {
        if (active) setNotice({ type: 'err', text: 'Gagal terhubung ke server.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function notifyChanged() {
    invalidateMasterCache();
    window.dispatchEvent(new Event('suqma:refresh-part-categories'));
  }

  const countsByCat = useMemo(() => {
    const map: Record<string, { rows: number; families: Set<string>; skus: number }> = {};
    for (const c of CATEGORIES) {
      map[c] = { rows: 0, families: new Set<string>(), skus: 0 };
    }
    for (const r of rows) {
      const bucket = map[r.category];
      if (!bucket) continue;
      bucket.rows += 1;
      bucket.families.add(r.type_name);
      bucket.skus += r.sku_count;
    }
    return map;
  }, [rows]);

  const familiesForCat = useCallback(
    (cat: string) => {
      const set = new Set<string>();
      for (const r of rows) {
        if (r.category === cat && r.type_name) set.add(r.type_name);
      }
      return Array.from(set).sort((a, b) => a.localeCompare(b));
    },
    [rows]
  );

  const filterFamilies = useMemo(() => familiesForCat(catFilter), [familiesForCat, catFilter]);
  const addFamilies = useMemo(() => familiesForCat(addCat), [familiesForCat, addCat]);
  const editFamilies = useMemo(
    () => (editing ? familiesForCat(editing.category) : []),
    [familiesForCat, editing]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (familyFilter !== 'ALL' && r.type_name !== familyFilter) return false;
      if (q) {
        const hay = `${r.type_name} ${r.sub_category} ${r.sub_cat_code} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, catFilter, familyFilter, search]);

  const mergeCandidates = useMemo(() => {
    if (!merging) return [];
    const q = mergeSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (r.category !== merging.category || r.sub_cat_code === merging.sub_cat_code) return false;
      if (!q) return true;
      return `${r.type_name} ${r.sub_category} ${r.sub_cat_code}`.toLowerCase().includes(q);
    });
  }, [rows, merging, mergeSearch]);

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    const chosenFamily =
      addCat === 'SERVICE'
        ? 'Jasa / Service'
        : addFamilyMode === 'NEW'
          ? addNewFamily.trim()
          : addFamily.trim();

    if (!chosenFamily || !addSub.trim()) {
      setNotice({ type: 'err', text: 'Kelompok Barang dan Jenis / Sub-Kategori wajib diisi.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: addCat,
          type_name: chosenFamily,
          sub_category: addSub.trim(),
          description: addDesc.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menambah kategori.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Kategori berhasil ditambahkan.' });
      setAddSub('');
      setAddDesc('');
      setAddNewFamily('');
      setAddFamilyMode('EXISTING');
      setShowAdd(false);
      await loadData();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_SUB',
          sub_cat_code: editing.sub_cat_code,
          type_name: editing.category === 'SERVICE' ? 'Jasa / Service' : editTypeName.trim(),
          sub_category: editSub.trim(),
          description: editDesc.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memperbarui kategori.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Kategori berhasil diperbarui.' });
      setEditing(null);
      await loadData();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleRenameFamilySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renamingFamily || !renameFamilyTo.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RENAME_FAMILY',
          category: catFilter,
          old_type_name: renamingFamily,
          new_type_name: renameFamilyTo.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal mengubah nama kelompok.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Nama kelompok diperbarui.' });
      setFamilyFilter(renameFamilyTo.trim());
      setRenamingFamily(null);
      await loadData();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleMergeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!merging || !mergeTargetCode) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/sparepart/categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MERGE_SUB',
          source_sub_cat_code: merging.sub_cat_code,
          target_sub_cat_code: mergeTargetCode,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menggabungkan kategori.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Kategori berhasil digabungkan.' });
      setMerging(null);
      setMergeTargetCode('');
      setMergeSearch('');
      await loadData();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(row: MasterPartCatRow) {
    if (!confirm(`Hapus jenis "${row.sub_category}" (${row.sub_cat_code}) dari kelompok "${row.type_name}"?`)) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/sparepart/categories?code=${encodeURIComponent(row.sub_cat_code)}`,
        { method: 'DELETE' }
      );
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menghapus kategori.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Kategori dihapus.' });
      await loadData();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Ringkasan 4 Kategori */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CATEGORIES.map((c) => {
          const stat = countsByCat[c];
          const active = catFilter === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCatFilter(c);
                setFamilyFilter('ALL');
              }}
              className={`rounded-xl border p-3 text-left transition ${
                active
                  ? 'border-sky-500 bg-sky-50/70 ring-1 ring-sky-400'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="text-[11px] font-bold tracking-wide text-slate-600">{c}</p>
              <p className="mt-1 text-lg font-extrabold text-slate-900">
                {stat.families.size} Kelompok
              </p>
              <p className="text-[11px] text-slate-500">
                {stat.rows} jenis · {stat.skus} SKU terpakai
              </p>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Filter & Tombol Aksi */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Kategori Utama
              <select
                value={catFilter}
                onChange={(e) => {
                  setCatFilter(e.target.value);
                  setFamilyFilter('ALL');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="ALL">Semua Kategori</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Kelompok Barang
              <select
                value={familyFilter}
                disabled={catFilter === 'ALL'}
                onChange={(e) => setFamilyFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium disabled:bg-slate-100"
              >
                <option value="ALL">
                  {catFilter === 'ALL'
                    ? 'Pilih Kategori Utama dulu'
                    : `Semua Kelompok (${filterFamilies.length})`}
                </option>
                {filterFamilies.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Cari Jenis / Kode
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Contoh: V-Belt, Valve, Sensor..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {canEdit && catFilter !== 'ALL' && catFilter !== 'SERVICE' && familyFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setRenamingFamily(familyFilter);
                  setRenameFamilyTo(familyFilter);
                }}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                Ubah Nama Kelompok
              </button>
            )}
            {allowExport && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportExcel()}
              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              {exporting ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
            </button>
          )}
          {canAddSub && (
              <button
                type="button"
                onClick={() => {
                  const defaultCat = catFilter === 'ALL' ? 'MECHANICAL' : catFilter;
                  setAddCat(defaultCat);
                  setAddFamily(familyFilter !== 'ALL' ? familyFilter : '');
                  setAddFamilyMode('EXISTING');
                  setShowAdd((v) => !v);
                }}
                className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                {showAdd ? 'Tutup Form' : '+ Tambah Jenis / Kelompok'}
              </button>
            )}
          </div>
        </div>

        {/* Form Tambah Kategori Baru */}
        {showAdd && canAddSub && (
          <form
            onSubmit={handleAddSubmit}
            className="rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-sky-950">
                Tambah Master Jenis / Kelompok Sparepart
              </p>
              <span className="text-[11px] text-slate-600">
                Anti-duplikat otomatis · Kode sub-kategori dibuat otomatis
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Kategori Utama *
                <select
                  value={addCat}
                  onChange={(e) => {
                    setAddCat(e.target.value);
                    setAddFamily('');
                    setAddFamilyMode('EXISTING');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              {addCat !== 'SERVICE' && (
                <div className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                  <div className="flex items-center justify-between">
                    <span>Kelompok Barang *</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setAddFamilyMode((m) => (m === 'EXISTING' ? 'NEW' : 'EXISTING'))
                        }
                        className="text-[11px] font-bold text-sky-700 hover:underline"
                      >
                        {addFamilyMode === 'EXISTING' ? '+ Kelompok Baru' : 'Pilih Kelompok Lama'}
                      </button>
                    )}
                  </div>
                  {addFamilyMode === 'EXISTING' ? (
                    <select
                      required
                      value={addFamily}
                      onChange={(e) => setAddFamily(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal"
                    >
                      <option value="">-- Pilih Kelompok Barang --</option>
                      {addFamilies.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      type="text"
                      value={addNewFamily}
                      onChange={(e) => setAddNewFamily(e.target.value)}
                      placeholder="Nama kelompok induk baru..."
                      className="rounded-lg border border-sky-400 bg-white px-2.5 py-1.5 text-xs font-normal"
                    />
                  )}
                </div>
              )}

              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Nama Jenis / Sub-Kategori Baru *
                <input
                  required
                  type="text"
                  value={addSub}
                  onChange={(e) => setAddSub(e.target.value)}
                  placeholder="Contoh: Timing Pulley / Thermal Camera"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={addDesc}
                onChange={(e) => setAddDesc(e.target.value)}
                placeholder="Catatan / contoh pemakaian (opsional)..."
                className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan ke Master'}
              </button>
            </div>
          </form>
        )}

        {/* Daftar Tabel Kategori */}
        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Memuat master kategori sparepart...</p>
        ) : visibleRows.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Tidak ada kategori yang cocok dengan filter ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <p className="mb-2 text-[11px] text-slate-500">
              Menampilkan <strong>{visibleRows.length}</strong> dari {rows.length} jenis kategori.
            </p>
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                  <th className="px-3 py-2">Kategori</th>
                  <th className="px-3 py-2">Kelompok Barang (Induk)</th>
                  <th className="px-3 py-2">Jenis / Sub-Kategori</th>
                  <th className="px-3 py-2">Kode</th>
                  <th className="px-3 py-2 text-right">SKU</th>
                  {canEdit && <th className="px-3 py-2 text-right">Aksi Admin</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((r) => (
                  <tr key={r.sub_cat_code} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-semibold text-slate-700">{r.category}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{r.type_name}</td>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-900">{r.sub_category}</p>
                      {r.description && (
                        <p className="text-[11px] text-slate-500">{r.description}</p>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                      {r.sub_cat_code}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          r.sku_count > 0
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {r.sku_count}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(r);
                              setEditTypeName(r.type_name);
                              setEditNewFamilyMode(false);
                              setEditSub(r.sub_category);
                              setEditDesc(r.description || '');
                            }}
                            className="rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                          >
                            Edit / Pindah
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMerging(r);
                              setMergeTargetCode('');
                              setMergeSearch('');
                            }}
                            className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            Gabung
                          </button>
                          <button
                            type="button"
                            disabled={busy || r.sku_count > 0}
                            title={
                              r.sku_count > 0
                                ? 'Masih dipakai oleh SKU di katalog — gunakan Gabung (Merge)'
                                : 'Hapus jenis tidak terpakai'
                            }
                            onClick={() => void handleDelete(r)}
                            className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Edit / Pindah Kelompok */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Edit / Pindah Kelompok — {editing.sub_cat_code}
            </h3>
            <p className="text-[11px] text-slate-600">
              Perubahan akan otomatis menyinkronkan <strong>{editing.sku_count} SKU</strong> di Katalog.
            </p>

            {editing.category !== 'SERVICE' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Kelompok Barang *</span>
                  <button
                    type="button"
                    onClick={() => setEditNewFamilyMode((v) => !v)}
                    className="text-[11px] font-bold text-sky-700 hover:underline"
                  >
                    {editNewFamilyMode ? 'Pilih Kelompok Ada' : '+ Kelompok Baru'}
                  </button>
                </div>
                {editNewFamilyMode ? (
                  <input
                    required
                    type="text"
                    value={editTypeName}
                    onChange={(e) => setEditTypeName(e.target.value)}
                    className="w-full rounded-lg border border-sky-400 px-3 py-2 text-xs"
                  />
                ) : (
                  <select
                    required
                    value={editTypeName}
                    onChange={(e) => setEditTypeName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {editFamilies.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <label className="block text-xs font-semibold text-slate-700">
              Nama Jenis / Sub-Kategori *
              <input
                required
                type="text"
                value={editSub}
                onChange={(e) => setEditSub(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Catatan / Deskripsi (Opsional)
              <input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Rename Family */}
      {renamingFamily && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleRenameFamilySubmit}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Ubah Nama Kelompok Barang ({catFilter})
            </h3>
            <p className="text-xs text-slate-600">
              Nama lama: <strong>{renamingFamily}</strong>. Seluruh jenis dan SKU di bawah kelompok ini ikut diperbarui.
            </p>
            <input
              required
              type="text"
              value={renameFamilyTo}
              onChange={(e) => setRenameFamilyTo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRenamingFamily(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Ubah Nama Kelompok'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Gabung (Merge) */}
      {merging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleMergeSubmit}
            className="w-full max-w-md space-y-3 rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Gabung (Merge) Jenis Kategori
            </h3>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p>
                Sumber: <strong>{merging.type_name} → {merging.sub_category}</strong> ({merging.sku_count} SKU)
              </p>
              <p className="mt-1 text-[11px]">
                Seluruh SKU akan dipindahkan ke jenis target, lalu baris sumber akan dihapus.
              </p>
            </div>

            <input
              type="text"
              value={mergeSearch}
              onChange={(e) => setMergeSearch(e.target.value)}
              placeholder="Cari jenis target..."
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />

            <select
              required
              value={mergeTargetCode}
              onChange={(e) => setMergeTargetCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">-- Pilih Jenis Target ({mergeCandidates.length} pilihan) --</option>
              {mergeCandidates.map((c) => (
                <option key={c.sub_cat_code} value={c.sub_cat_code}>
                  [{c.type_name}] {c.sub_category} ({c.sku_count} SKU)
                </option>
              ))}
            </select>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setMerging(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy || !mergeTargetCode}
                className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {busy ? 'Menggabungkan...' : 'Ya, Gabungkan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
