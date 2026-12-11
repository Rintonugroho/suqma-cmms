'use client';

import { useEffect, useMemo, useState } from 'react';
import { MASTER_UNIT_GROUPS, findMasterUnit } from '@/lib/units';

export interface EditablePartUsage {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment?: string | null;
  sub_equipment?: string | null;
}

export interface EditablePartRow {
  item_id: string;
  category: string;
  type_name?: string | null;
  sub_category?: string | null;
  descriptions: string;
  unit: string;
  kode_equipment: string | null;
  equipment: string | null;
  sub_equipment?: string | null;
  usages?: EditablePartUsage[];
  location: string | null;
  min_stock: number;
  max_stock?: number | null;
  lead_time_days: number;
  local_import: string;
  risk_level?: string | null;
  default_supplier?: string | null;
  current_stock: number;
  is_critical: boolean;
  aktif?: boolean;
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

export interface PartCategoryOption {
  sub_cat_code?: string | null;
  category: string;
  type_name: string | null;
  sub_category: string | null;
}

interface PartEditModalProps {
  part: EditablePartRow | null;
  equipOptions: EquipOption[];
  subEquipOptions: SubEquipOption[];
  partCategories?: PartCategoryOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

const SERVICE_GROUPS: Array<{ code: string; label: string; examples: string }> = [
  { code: 'SVC-MCH', label: 'Machining / Bubut', examples: 'Perbaikan shaft, bubut ulir, boring housing, grinding shaft' },
  { code: 'SVC-FAB', label: 'Fabrikasi & Welding', examples: 'Pembuatan bracket, cover mesin, frame, pengelasan komponen' },
  { code: 'SVC-MTR', label: 'Motor & Generator', examples: 'Rewinding motor, overhaul motor, pengujian insulasi' },
  { code: 'SVC-ELK', label: 'Perbaikan Elektronik', examples: 'Perbaikan inverter, PLC, HMI, power supply' },
  { code: 'SVC-OVH', label: 'Overhaul Mesin', examples: 'Overhaul bunching, gearbox, extruder, kompresor' },
  { code: 'SVC-HYP', label: 'Hidrolik & Pneumatik', examples: 'Overhaul cylinder, perbaikan hydraulic pump, pengujian kebocoran' },
  { code: 'SVC-ALB', label: 'Alignment & Balancing', examples: 'Shaft alignment, dynamic balancing rotor, pemeriksaan vibrasi' },
  { code: 'SVC-KAL', label: 'Kalibrasi & Pengujian', examples: 'Kalibrasi alat ukur, pengujian kelistrikan, pengujian material' },
  { code: 'SVC-INS', label: 'Instalasi & Relokasi', examples: 'Instalasi mesin, pembongkaran, pemindahan, pemasangan kembali' },
  { code: 'SVC-KEL', label: 'Kelistrikan & Otomasi', examples: 'Modifikasi panel, instalasi kabel, pemrograman PLC/HMI' },
  { code: 'SVC-CLN', label: 'Pembersihan Industri', examples: 'Cleaning heat exchanger, cooling tower, tangki, pipa' },
  { code: 'SVC-TNA', label: 'Tenaga Ahli & Sewa Alat', examples: 'Kunjungan engineer maker, jasa teknisi, sewa crane/forklift' },
];

export default function PartEditModal({
  part,
  equipOptions,
  subEquipOptions,
  partCategories = [],
  onClose,
  onSaved,
}: PartEditModalProps) {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [category, setCategory] = useState('MECHANICAL');
  const [descriptions, setDescriptions] = useState('');
  const [typeName, setTypeName] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [location, setLocation] = useState('');
  const [minStock, setMinStock] = useState('0');
  const [maxStock, setMaxStock] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('7');
  const [localImport, setLocalImport] = useState('Local');
  const [riskLevel, setRiskLevel] = useState('Medium');
  const [defaultSupplier, setDefaultSupplier] = useState('');
  const [isCritical, setIsCritical] = useState(false);

  const [usages, setUsages] = useState<EditablePartUsage[]>([]);
  const [pickKodeEq, setPickKodeEq] = useState('SMP-GEN');
  const [pickEqName, setPickEqName] = useState('GENERAL');
  const [pickKodeSub, setPickKodeSub] = useState('');
  const [pickSubName, setPickSubName] = useState('');

  useEffect(() => {
    if (!part) return;
    setErr(null);
    const cat = String(part.category || 'MECHANICAL').trim().toUpperCase();
    setCategory(cat);
    setDescriptions(part.descriptions || '');
    setTypeName(part.type_name || (cat === 'SERVICE' ? 'Jasa / Service' : ''));
    setSubCategory(part.sub_category || '');
    setUnit(part.unit || (cat === 'SERVICE' ? 'lot' : 'pcs'));
    setLocation(part.location || '');
    setMinStock(String(part.min_stock ?? 0));
    setMaxStock(part.max_stock !== null && part.max_stock !== undefined ? String(part.max_stock) : '');
    setLeadTimeDays(String(part.lead_time_days ?? 7));
    setLocalImport(part.local_import || 'Local');
    setRiskLevel(part.risk_level || 'Medium');
    setDefaultSupplier(part.default_supplier || '');
    setIsCritical(Boolean(part.is_critical));

    if (Array.isArray(part.usages) && part.usages.length > 0) {
      setUsages(part.usages);
    } else if (
      part.kode_equipment &&
      !['SMP-GEN', 'MULTI'].includes(part.kode_equipment.trim().toUpperCase()) &&
      part.equipment &&
      part.equipment.trim().toUpperCase() !== 'GENERAL'
    ) {
      setUsages([
        {
          kode_equipment: part.kode_equipment.trim(),
          equipment: part.equipment.trim(),
          kode_sub_equipment: null,
          sub_equipment: part.sub_equipment ? part.sub_equipment.trim() : null,
        },
      ]);
    } else {
      setUsages([]);
    }

    setPickKodeEq('SMP-GEN');
    setPickEqName('GENERAL');
    setPickKodeSub('');
    setPickSubName('');
  }, [part]);

  const filteredSubs = useMemo(() => {
    const k = pickKodeEq.trim().toUpperCase();
    const n = pickEqName.trim().toUpperCase();
    if ((!k || k === 'SMP-GEN') && (!n || n === 'GENERAL')) return [];
    return subEquipOptions.filter(
      (s) =>
        (k && k !== 'SMP-GEN' && s.kode_equipment.trim().toUpperCase() === k) ||
        (n && n !== 'GENERAL' && s.equipment.trim().toUpperCase() === n)
    );
  }, [subEquipOptions, pickKodeEq, pickEqName]);

  const selectedUnitInfo = useMemo(() => findMasterUnit(unit), [unit]);

  const categoryRowsForSelected = useMemo(() => {
    const catUpper = category.trim().toUpperCase();
    return partCategories.filter(
      (c) => String(c.category || '').trim().toUpperCase() === catUpper
    );
  }, [partCategories, category]);

  const filteredCategoryTypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of categoryRowsForSelected) {
      const t = String(r.type_name || '').trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categoryRowsForSelected]);

  const filteredSubCategories = useMemo(() => {
    const tUpper = typeName.trim().toUpperCase();
    const scoped = tUpper
      ? categoryRowsForSelected.filter(
          (r) => String(r.type_name || '').trim().toUpperCase() === tUpper
        )
      : categoryRowsForSelected;
    const sourceRows = scoped.length > 0 ? scoped : categoryRowsForSelected;
    const set = new Set<string>();
    for (const r of sourceRows) {
      const sc = String(r.sub_category || '').trim();
      if (sc) set.add(sc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categoryRowsForSelected, typeName]);

    const selectedServiceGroup = useMemo(
    () => SERVICE_GROUPS.find((g) => g.label === subCategory) || null,
    [subCategory]
  );

  if (!part) return null;

  const isService = category === 'SERVICE';

  function handleAddUsage() {
    if (!pickKodeEq || pickKodeEq === 'SMP-GEN') {
      setErr('Pilih mesin spesifik terlebih dahulu sebelum menekan + Tambah.');
      return;
    }
    setErr(null);
    const nextItem: EditablePartUsage = {
      kode_equipment: pickKodeEq.trim(),
      equipment: pickEqName.trim(),
      kode_sub_equipment: pickKodeSub ? pickKodeSub.trim() : null,
      sub_equipment: pickSubName ? pickSubName.trim() : null,
    };
    setUsages((prev) => {
      const exists = prev.some(
        (u) =>
          u.kode_equipment.toUpperCase() === nextItem.kode_equipment.toUpperCase() &&
          (u.kode_sub_equipment || '').toUpperCase() === (nextItem.kode_sub_equipment || '').toUpperCase() &&
          (u.sub_equipment || '').toUpperCase() === (nextItem.sub_equipment || '').toUpperCase()
      );
      return exists ? prev : [...prev, nextItem];
    });
    setPickKodeEq('SMP-GEN');
    setPickEqName('GENERAL');
    setPickKodeSub('');
    setPickSubName('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!part) return;
    if (!descriptions.trim()) {
      setErr('Deskripsi wajib diisi.');
      return;
    }
    if (isService && !subCategory.trim()) {
      setErr('Pilih Kelompok Jasa terlebih dahulu.');
      return;
    }

    const finalUsages = [...usages];
    if (pickKodeEq && pickKodeEq !== 'SMP-GEN') {
      const cur: EditablePartUsage = {
        kode_equipment: pickKodeEq.trim(),
        equipment: pickEqName.trim(),
        kode_sub_equipment: pickKodeSub ? pickKodeSub.trim() : null,
        sub_equipment: pickSubName ? pickSubName.trim() : null,
      };
      const dup = finalUsages.some(
        (u) =>
          u.kode_equipment.toUpperCase() === cur.kode_equipment.toUpperCase() &&
          (u.kode_sub_equipment || '').toUpperCase() === (cur.kode_sub_equipment || '').toUpperCase() &&
          (u.sub_equipment || '').toUpperCase() === (cur.sub_equipment || '').toUpperCase()
      );
      if (!dup) finalUsages.push(cur);
    }

    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/sparepart/parts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_id: part.item_id,
          category,
          descriptions: descriptions.trim(),
          type_name: isService ? 'Jasa / Service' : typeName.trim(),
          sub_category: subCategory.trim(),
          unit: unit.trim() || (isService ? 'lot' : 'pcs'),
          location: location.trim(),
          min_stock: isService ? 0 : Number(minStock || 0),
          max_stock: isService || maxStock.trim() === '' ? null : Number(maxStock),
          lead_time_days: Number(leadTimeDays || 7),
          local_import: localImport,
          risk_level: riskLevel,
          default_supplier: defaultSupplier.trim(),
          is_critical: isService ? false : isCritical,
          usages: finalUsages,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setErr(d.error || 'Gagal menyimpan perubahan part.');
        return;
      }
      onSaved(d.message || `Master item ${part.item_id} berhasil diperbarui.`);
    } catch {
      setErr('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div>
            <h3 className="text-sm font-bold">Edit Master Sparepart / Jasa</h3>
            <p className="text-[11px] text-sky-200">
              Item ID <span className="font-mono font-bold text-white">{part.item_id}</span> dikunci agar histori SPK, PP, PO &amp; Opname tidak terputus.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          {err && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {err}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Item ID (Terkunci)</label>
              <input
                readOnly
                value={part.item_id}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Kategori *</label>
              <select
                value={category}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setCategory(nextCat);
                  if (nextCat === 'SERVICE') {
                    setTypeName('Jasa / Service');
                    if (!SERVICE_GROUPS.some((g) => g.label === subCategory)) {
                      setSubCategory(SERVICE_GROUPS[0].label);
                    }
                    setIsCritical(false);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="MECHANICAL">MECHANICAL</option>
                <option value="ELECTRICAL">ELECTRICAL</option>
                <option value="CONSUMABLE">CONSUMABLE</option>
                <option value="SERVICE">JASA / SERVICE</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Stok Saat Ini (Terkunci)</label>
              <input
                readOnly
                value={isService ? 'NON-STOK (BAST)' : `${part.current_stock} ${unit}`}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700"
              />
            </div>
          </div>

          {isService ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
              <label className="block text-[11px] font-bold text-indigo-950">Kelompok Jasa *</label>
              <select
                required
                value={subCategory}
                onChange={(e) => setSubCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">-- Pilih Kelompok Jasa --</option>
                {SERVICE_GROUPS.map((g) => (
                  <option key={g.code} value={g.label}>
                    {g.label} — ({g.examples})
                  </option>
                ))}
              </select>
              {selectedServiceGroup && (
                <p className="mt-1 text-[11px] text-indigo-800">
                  Contoh lingkup: <strong>{selectedServiceGroup.examples}</strong>
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Kelompok Barang{' '}
                  <span className="font-normal text-slate-400">
                    ({filteredCategoryTypes.length} kelompok)
                  </span>
                </label>
                <select
                  value={typeName}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setTypeName(nextType);
                    setSubCategory('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Pilih Kelompok Barang --</option>
                  {typeName.trim() &&
                    !filteredCategoryTypes.some(
                      (t) => t.toLowerCase() === typeName.trim().toLowerCase()
                    ) && <option value={typeName}>{typeName} (Data lama)</option>}
                  {filteredCategoryTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Jenis / Sub-Kategori{' '}
                  {typeName && (
                    <span className="font-normal text-slate-400">
                      ({filteredSubCategories.length} jenis)
                    </span>
                  )}
                </label>
                <select
                  disabled={!typeName && !subCategory}
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">
                    {typeName
                      ? '-- Pilih Jenis / Sub-Kategori --'
                      : '-- Pilih Kelompok Barang terlebih dahulu --'}
                  </option>
                  {subCategory.trim() &&
                    !filteredSubCategories.some(
                      (sc) => sc.toLowerCase() === subCategory.trim().toLowerCase()
                    ) && <option value={subCategory}>{subCategory} (Data lama)</option>}
                  {filteredSubCategories.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-700">
              {isService ? 'Deskripsi Pekerjaan Jasa *' : 'Nama / Deskripsi Barang *'}
            </label>
            <input
              required
              value={descriptions}
              onChange={(e) => setDescriptions(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>

          {/* Pemakaian Mesin & Sub-Mesin (Multi-Mesin BOM) */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-800">
                Pemakaian Mesin &amp; Sub-Mesin (Mendukung Multi-Mesin)
              </span>
              {usages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUsages([])}
                  className="text-[10px] font-bold text-rose-700 hover:underline"
                >
                  Reset ke GENERAL
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700">Mesin / Equipment</label>
                <select
                  value={pickKodeEq}
                  onChange={(e) => {
                    const val = e.target.value;
                    const found = equipOptions.find((eq) => eq.kode_equipment.trim() === val.trim());
                    setPickKodeEq(val);
                    setPickEqName(found ? found.equipment : 'GENERAL');
                    setPickKodeSub('');
                    setPickSubName('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="SMP-GEN">GENERAL (Semua Mesin / Umum)</option>
                  {equipOptions.map((eq) => (
                    <option key={eq.kode_equipment} value={eq.kode_equipment}>
                      {eq.equipment} ({eq.kode_equipment})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700">Sub Mesin / Sub-Equipment</label>
                <select
                  disabled={pickKodeEq === 'SMP-GEN'}
                  value={pickKodeSub}
                  onChange={(e) => {
                    const val = e.target.value;
                    const found = filteredSubs.find((s) => s.kode_sub_equipment === val);
                    setPickKodeSub(val);
                    setPickSubName(found ? found.sub_equipment : '');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">
                    {pickKodeEq === 'SMP-GEN'
                      ? '-- Pilih mesin terlebih dahulu --'
                      : filteredSubs.length === 0
                        ? '-- Tidak ada sub-mesin terdaftar --'
                        : '-- Umum / Seluruh Bagian Mesin Ini --'}
                  </option>
                  {filteredSubs.map((sub) => (
                    <option key={sub.kode_sub_equipment} value={sub.kode_sub_equipment}>
                      {sub.sub_equipment} ({sub.kode_sub_equipment})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="button"
                  disabled={pickKodeEq === 'SMP-GEN'}
                  onClick={handleAddUsage}
                  className="w-full rounded-lg border border-sky-300 bg-sky-100 px-2.5 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-200 disabled:opacity-40"
                >
                  + Tambah
                </button>
              </div>
            </div>

            <div className="mt-2.5 border-t border-sky-100 pt-2">
              {usages.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Daftar mesin kosong → tersimpan sebagai <strong>GENERAL</strong> (kecuali ada mesin terpilih di dropdown di atas).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {usages.map((u, idx) => (
                    <span
                      key={`${u.kode_equipment}-${u.kode_sub_equipment || 'all'}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900"
                    >
                      <span>
                        {u.equipment}
                        {u.sub_equipment ? ` → ${u.sub_equipment}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => setUsages((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-full px-1 text-rose-600 hover:bg-rose-100"
                        title="Hapus dari daftar"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Satuan *</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {unit.trim() && !selectedUnitInfo && (
                  <option value={unit}>{unit} (Satuan lama — pilih standar)</option>
                )}
                {MASTER_UNIT_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.units.map((u) => (
                      <option key={u.code} value={u.code}>
                        {u.code} — {u.keterangan}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {selectedUnitInfo && (
                <p className="mt-1 text-[10px] leading-snug text-slate-500">
                  <strong>{selectedUnitInfo.keterangan}:</strong> {selectedUnitInfo.contoh}
                </p>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">
                {isService ? 'Area / Keterangan Lokasi' : 'Lokasi Rak'}
              </label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                placeholder="Contoh: R1 / L2"
              />
            </div>
          </div>

          {!isService && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Stok Minimum</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Stok Maksimum</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={maxStock}
                  onChange={(e) => setMaxStock(e.target.value)}
                  placeholder="Opsional"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Lead Time (Hari)</label>
                <input
                  type="number"
                  min="1"
                  value={leadTimeDays}
                  onChange={(e) => setLeadTimeDays(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Lokal / Import</label>
                <select
                  value={localImport}
                  onChange={(e) => setLocalImport(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="Local">Local</option>
                  <option value="Import">Import</option>
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {!isService && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Tingkat Risiko</label>
                <select
                  value={riskLevel}
                  onChange={(e) => setRiskLevel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Extreme">Extreme</option>
                </select>
              </div>
            )}
            <div className={isService ? 'sm:col-span-3' : 'sm:col-span-2'}>
              <label className="block text-[11px] font-semibold text-slate-700">Supplier Utama (Opsional)</label>
              <input
                value={defaultSupplier}
                onChange={(e) => setDefaultSupplier(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                placeholder="Nama vendor / supplier rujukan"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            {!isService ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isCritical}
                  onChange={(e) => setIsCritical(e.target.checked)}
                />
                Tandai sebagai Part Kritis (Critical Sparepart)
              </label>
            ) : (
              <span className="text-[11px] font-semibold text-indigo-800">
                Kategori Jasa diselesaikan via BAST (tidak mengubah stok gudang)
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
