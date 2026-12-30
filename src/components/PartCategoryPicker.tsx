'use client';

import { useMemo, useState } from 'react';

export interface CategoryPickerOption {
  sub_cat_code?: string | null;
  category?: string | null;
  type_code?: string | null;
  type_name?: string | null;
  sub_category?: string | null;
  description?: string | null;
}

export interface CreatedPartCategory {
  sub_cat_code: string;
  category: string;
  type_code: string;
  type_name: string;
  sub_category: string;
  description: string;
}

const ADD_SUB_SENTINEL = '__ADD_NEW_SUB__';
const ADD_FAMILY_SENTINEL = '__ADD_NEW_FAMILY__';

interface PartCategoryPickerProps {
  category: string;
  typeName: string;
  subCategory: string;
  categories: CategoryPickerOption[];
  onChange: (nextType: string, nextSub: string) => void;
  onCategoryCreated?: (item: CreatedPartCategory) => void;
  canAddSub?: boolean;
  canAddFamily?: boolean;
  required?: boolean;
  showLegacyFallback?: boolean;
  className?: string;
}

export default function PartCategoryPicker(props: PartCategoryPickerProps) {
  return <PartCategoryPickerInner key={props.category} {...props} />;
}

function PartCategoryPickerInner({
  category,
  typeName,
  subCategory,
  categories,
  onChange,
  onCategoryCreated,
  canAddSub = false,
  canAddFamily = false,
  required = false,
  showLegacyFallback = false,
  className = '',
}: PartCategoryPickerProps) {
  const [subSearch, setSubSearch] = useState('');
  const [addMode, setAddMode] = useState<null | 'SUB' | 'FAMILY'>(null);
  const [newFamilyInput, setNewFamilyInput] = useState('');
  const [newSubInput, setNewSubInput] = useState('');
  const [newDescInput, setNewDescInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const catUpper = category.trim().toUpperCase();

  const catRows = useMemo(
    () =>
      categories.filter(
        (c) => String(c.category || '').trim().toUpperCase() === catUpper
      ),
    [categories, catUpper]
  );

  const families = useMemo(() => {
    const set = new Set<string>();
    for (const r of catRows) {
      const t = String(r.type_name || '').trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => {
      const aOther = /lainnya$/i.test(a) ? 1 : 0;
      const bOther = /lainnya$/i.test(b) ? 1 : 0;
      if (aOther !== bOther) return aOther - bOther;
      return a.localeCompare(b);
    });
  }, [catRows]);

  const subCategoriesForFamily = useMemo(() => {
    const tUpper = typeName.trim().toUpperCase();
    if (!tUpper) return [];
    const set = new Set<string>();
    for (const r of catRows) {
      if (String(r.type_name || '').trim().toUpperCase() === tUpper) {
        const sc = String(r.sub_category || '').trim();
        if (sc) set.add(sc);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catRows, typeName]);

  const filteredSubCategories = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subCategoriesForFamily;
    return subCategoriesForFamily.filter((sc) => sc.toLowerCase().includes(q));
  }, [subCategoriesForFamily, subSearch]);

  // Cek kemiripan langsung saat pengguna mengetik jenis baru
  const similarExisting = useMemo(() => {
    const q = newSubInput.trim().toLowerCase();
    if (!addMode || q.length < 3) return [];
    return catRows
      .filter((r) => String(r.sub_category || '').toLowerCase().includes(q))
      .slice(0, 5);
  }, [catRows, addMode, newSubInput]);

  async function handleSaveInline() {
    const targetFamily = addMode === 'FAMILY' ? newFamilyInput.trim() : typeName.trim();
    const targetSub = newSubInput.trim();
    if (!targetFamily) {
      setFeedback({ type: 'err', text: 'Isi atau pilih Kelompok Barang terlebih dahulu.' });
      return;
    }
    if (!targetSub) {
      setFeedback({ type: 'err', text: 'Nama Jenis / Sub-Kategori baru wajib diisi.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/sparepart/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: catUpper,
          type_name: targetFamily,
          sub_category: targetSub,
          description: newDescInput.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: d.error || 'Gagal menyimpan kategori baru.' });
        return;
      }

      if (d.item) {
        onCategoryCreated?.(d.item);
        onChange(String(d.item.type_name), String(d.item.sub_category));
      }
      window.dispatchEvent(new Event('suqma:refresh-part-categories'));
      setAddMode(null);
      setNewFamilyInput('');
      setNewSubInput('');
      setNewDescInput('');
      setSubSearch('');
      setFeedback({ type: 'ok', text: d.message || 'Kategori baru tersimpan dan langsung dipilih.' });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={className}>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {/* Level 2: Kelompok Barang */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="block text-[11px] font-semibold text-slate-700">
              Kelompok Barang {required ? '*' : ''}{' '}
              <span className="font-normal text-slate-400">({families.length} kelompok)</span>
            </label>
            {canAddFamily && (
              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setAddMode((m) => (m === 'FAMILY' ? null : 'FAMILY'));
                  setNewFamilyInput('');
                  setNewSubInput('');
                }}
                className="text-[11px] font-bold text-sky-700 hover:underline"
              >
                {addMode === 'FAMILY' ? 'Batal' : '+ Kelompok Baru'}
              </button>
            )}
          </div>
          <select
            required={required}
            value={typeName}
            onChange={(e) => {
              const val = e.target.value;
              if (val === ADD_FAMILY_SENTINEL) {
                setFeedback(null);
                setAddMode('FAMILY');
                setNewFamilyInput('');
                setNewSubInput('');
                return;
              }
              setSubSearch('');
              setAddMode(null);
              setFeedback(null);
              onChange(val, '');
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">-- Pilih Kelompok Barang --</option>
            {showLegacyFallback &&
              typeName.trim() &&
              !families.some((t) => t.toLowerCase() === typeName.trim().toLowerCase()) && (
                <option value={typeName}>{typeName} (Data lama)</option>
              )}
            {families.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            {canAddFamily && (
              <option value={ADD_FAMILY_SENTINEL}>+ Tambah Kelompok Barang Baru...</option>
            )}
          </select>
        </div>

        {/* Level 3: Jenis / Sub-Kategori */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="block text-[11px] font-semibold text-slate-700">
              Jenis / Sub-Kategori {required ? '*' : ''}{' '}
              {typeName && (
                <span className="font-normal text-slate-400">
                  ({filteredSubCategories.length}
                  {subSearch.trim() ? `/${subCategoriesForFamily.length}` : ''} jenis)
                </span>
              )}
            </label>
            {canAddSub && typeName && (
              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setAddMode((m) => (m === 'SUB' ? null : 'SUB'));
                  setNewSubInput(subSearch.trim());
                }}
                className="text-[11px] font-bold text-emerald-700 hover:underline"
              >
                {addMode === 'SUB' ? 'Batal' : '+ Jenis Baru'}
              </button>
            )}
          </div>

          {typeName && subCategoriesForFamily.length > 8 && (
            <input
              type="text"
              value={subSearch}
              onChange={(e) => setSubSearch(e.target.value)}
              placeholder="Cari cepat jenis di kelompok ini..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 focus:border-sky-400 focus:bg-white focus:outline-none"
            />
          )}

          <select
            required={required}
            disabled={!typeName && !subCategory}
            value={subCategory}
            onChange={(e) => {
              const val = e.target.value;
              if (val === ADD_SUB_SENTINEL) {
                setFeedback(null);
                setAddMode('SUB');
                setNewSubInput(subSearch.trim());
                return;
              }
              setAddMode(null);
              onChange(typeName, val);
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="">
              {typeName
                ? filteredSubCategories.length > 0
                  ? '-- Pilih Jenis / Sub-Kategori --'
                  : '-- Tidak ada jenis yang cocok --'
                : '-- Pilih Kelompok Barang terlebih dahulu --'}
            </option>
            {showLegacyFallback &&
              subCategory.trim() &&
              !subCategoriesForFamily.some(
                (sc) => sc.toLowerCase() === subCategory.trim().toLowerCase()
              ) && <option value={subCategory}>{subCategory} (Data lama)</option>}
            {filteredSubCategories.map((sc) => (
              <option key={sc} value={sc}>
                {sc}
              </option>
            ))}
            {canAddSub && typeName && (
              <option value={ADD_SUB_SENTINEL}>+ Tambah Jenis Baru di kelompok ini...</option>
            )}
          </select>
        </div>
      </div>

      {/* Panel Inline Tambah Jenis / Kelompok Baru (tanpa nested <form>) */}
      {addMode && (
        <div className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <p className="text-[11px] font-bold text-sky-950">
              {addMode === 'FAMILY'
                ? `Tambah Kelompok Barang & Jenis Baru (${catUpper})`
                : `Tambah Jenis Baru di "${typeName}"`}
            </p>
            <button
              type="button"
              onClick={() => setAddMode(null)}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
            >
              Tutup
            </button>
          </div>

          <p className="text-[11px] text-slate-600">
            Gunakan nama generik (contoh: <strong>Proximity Sensor</strong>, <strong>Timing Pulley</strong>) — merk dan ukuran cukup diisi di kolom <strong>Deskripsi Barang</strong>.
          </p>

          <div className={`grid grid-cols-1 gap-2 ${addMode === 'FAMILY' ? 'sm:grid-cols-2' : ''}`}>
            {addMode === 'FAMILY' && (
              <input
                type="text"
                value={newFamilyInput}
                onChange={(e) => setNewFamilyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveInline();
                  }
                }}
                placeholder="Nama Kelompok Barang baru *"
                className="w-full rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs"
              />
            )}
            <input
              type="text"
              value={newSubInput}
              onChange={(e) => setNewSubInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveInline();
                }
              }}
              placeholder="Nama Jenis / Sub-Kategori baru *"
              className="w-full rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>

          {similarExisting.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
              <p className="font-semibold">Jenis mirip sudah ada di {catUpper} (klik untuk langsung pakai):</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {similarExisting.map((m, idx) => (
                  <button
                    key={`${m.sub_cat_code || idx}`}
                    type="button"
                    onClick={() => {
                      onChange(String(m.type_name || ''), String(m.sub_category || ''));
                      setAddMode(null);
                      setFeedback({
                        type: 'ok',
                        text: `Menggunakan kategori yang sudah ada: ${m.type_name} → ${m.sub_category}.`,
                      });
                    }}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    {m.type_name} → {m.sub_category}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newDescInput}
              onChange={(e) => setNewDescInput(e.target.value)}
              placeholder="Catatan singkat (opsional)"
              className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveInline()}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan & Pilih'}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          className={`mt-2 text-[11px] font-semibold ${
            feedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-700'
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
