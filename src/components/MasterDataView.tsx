'use client';
import InstantQrModal, { type InstantQrItem } from '@/components/InstantQrModal';
import { buildEquipmentPublicQrUrl, buildInternalQrPayload } from '@/lib/qrParser';
import { fetchMasterCached, invalidateMasterCache, useDebouncedValue } from '@/lib/clientCache';
import dynamic from 'next/dynamic';

import { useEffect, useMemo, useRef, useState } from 'react';

const DynamicModuleLoader = () => (
  <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500 shadow-sm">
    Memuat modul...
  </div>
);
const MasterSparepartListView = dynamic(() => import('@/components/MasterSparepartListView'), { loading: DynamicModuleLoader });
const AddPersonnelModal = dynamic(() => import('@/components/AddPersonnelModal'), { loading: () => null });
const MasterPartCategoryManager = dynamic(() => import('@/components/MasterPartCategoryManager'), { loading: DynamicModuleLoader });
const PmMeasurementPointsModal = dynamic(() => import('@/components/PmMeasurementPointsModal'), { loading: () => null });

interface MasterDataPayload {
  departemen: Array<{ id_departemen: number; nama_departemen: string }>;
  teknisi: Array<{
    id_teknisi: number;
    nama_karyawan: string;
    nama_panggilan: string;
    jabatan_role: string;
    seksi_line: string;
    aktif: boolean;
  }>;
  equipmentSub: Array<{
    no_urut: number;
    grup_equipment: string;
    equipment: string;
    kode_equipment: string;
    sub_equipment: string;
    kode_sub_equipment: string;
  }>;
}

interface TemplateRow {
  kode_task: string;
  kode_equipment?: string;
  equipment: string;
  kode_sub_equipment?: string;
  sub_equipment: string;
  frekuensi: string;
  pekerjaan_pm: string;
  metode_pemeriksaan: string | null;
  kriteria_standar: string | null;
  pelaksana_usulan: string | null;
  durasi_estimasi_menit: number;
  jumlah_personel: number;
  is_predictive: boolean;
  parameter_ukur: string | null;
  satuan_ukur: string | null;
}

interface TemplatePayload {
  rows: TemplateRow[];
  pagination: { page: number; pageSize: number; totalRows: number };
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';
const FREQ_OPTIONS = ['Harian', 'Mingguan', '2 Mingguan', 'Bulanan', '3 Bulanan', 'Semester', 'Tahunan', '2 Tahunan'];
const KONDISI_PRESETS = ['Running', 'Running / pengukuran dari titik akses aman sesuai IK', 'Standby / Aman', 'Shutdown / LOTO', 'Major Shutdown (LOTO)'];

export default function MasterDataView({
  isAdmin,
  isSystemAdmin,
  canEditPartCategories = false,
  canAddPartSubCategories = false,
  canAddPersonnel = false,
  onPersonnelAdded,
  onOpenSettings,
}: {
  isAdmin: boolean;
  isSystemAdmin?: boolean;
  canEditPartCategories?: boolean;
  canAddPartSubCategories?: boolean;
  canAddPersonnel?: boolean;
  onPersonnelAdded?: () => void;
  onOpenSettings: () => void;
}) {
  const isSysAdmin =
    typeof isSystemAdmin === 'boolean'
      ? isSystemAdmin
      : Boolean(canAddPersonnel || canEditPartCategories);

  const [subTab, setSubTab] = useState<
    'ASET' | 'DEPT' | 'TEKNISI' | 'TEMPLATE' | 'SPAREPART_LIST' | 'SPAREPART_CAT'
  >('ASET');
  const [master, setMaster] = useState<MasterDataPayload | null>(null);
  const [masterReloadKey, setMasterReloadKey] = useState(0);
  const [tplReloadKey, setTplReloadKey] = useState(0);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportingType, setExportingType] = useState<string | null>(null);

  // Filters
  const [assetSearch, setAssetSearch] = useState('');
  const [deptSearch, setDeptSearch] = useState('');
  const [techSearch, setTechSearch] = useState('');
  const [tplSearch, setTplSearch] = useState('');
  const debouncedTplSearch = useDebouncedValue(tplSearch, 300);
  const [tplFreq, setTplFreq] = useState('ALL');
  const [tplPage, setTplPage] = useState(1);
  const [templates, setTemplates] = useState<TemplatePayload | null>(null);

  // Modals: Teknisi Add (existing) + Edit
  const [showAddPersonnel, setShowAddPersonnel] = useState(false);
  const [editingTech, setEditingTech] = useState<{
    id_teknisi: number;
    nama_karyawan: string;
    nama_panggilan: string;
    jabatan_role: string;
    seksi_line: string;
    aktif: boolean;
  } | null>(null);

  // Modal: Struktur Aset (Add/Edit)
  const [instantQr, setInstantQr] = useState<{ heading: string; items: InstantQrItem[] } | null>(null);
  const [asetModal, setAsetModal] = useState<{
    mode: 'ADD' | 'EDIT';
    no_urut: string;
    grup_equipment: string;
    kode_equipment: string;
    equipment: string;
    kode_sub_equipment: string;
    sub_equipment: string;
  } | null>(null);

  // Modal: Departemen (Add/Edit)
  const [deptModal, setDeptModal] = useState<{
    mode: 'ADD' | 'EDIT';
    id_departemen?: number;
    nama_departemen: string;
  } | null>(null);

  // Modal: Template PM (Add/Edit)
  const [tplModal, setTplModal] = useState<{
    mode: 'ADD' | 'EDIT';
    kode_task: string;
    kode_sub_equipment: string;
    frekuensi: string;
    pekerjaan_pm: string;
    metode_pemeriksaan: string;
    kriteria_standar: string;
    pelaksana_usulan: string;
    durasi_estimasi_menit: string;
    jumlah_personel: string;
    kondisi_mesin: string;
    sync_open_jadwal: boolean;
    is_predictive: boolean;
    parameter_ukur: string;
    satuan_ukur: string;
    aturan_eval: string;
    batas_min: string;
    batas_warning: string;
    batas_max: string;
  } | null>(null);
  const [tplLoadingMeta, setTplLoadingMeta] = useState(false);
  const tplMetaSeqRef = useRef(0);
  const tplTouchedMetaRef = useRef<Set<string>>(new Set());
  const [pointsModal, setPointsModal] = useState<{ kode_task: string; equipmentLabel: string } | null>(null);

  useEffect(() => {
    let active = true;
    fetchMasterCached<MasterDataPayload>(masterReloadKey > 0)
      .then((d) => {
        if (active) setMaster(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [masterReloadKey]);

  useEffect(() => {
    if (subTab !== 'TEMPLATE') return;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      type: 'templates',
      q: debouncedTplSearch,
      freq: tplFreq,
      page: String(tplPage),
      pageSize: '20',
    });
    fetch('/api/reports?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat template PM.'))))
      .then((d: TemplatePayload) => {
        if (!controller.signal.aborted) setTemplates(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [subTab, debouncedTplSearch, tplFreq, tplPage, tplReloadKey]);

  const groupedAssets = useMemo(() => {
    const rows = master?.equipmentSub ?? [];
    const q = assetSearch.trim().toLowerCase();
    const map = new Map<
      string,
      {
        kode: string;
        nama: string;
        grup: string;
        subs: Array<{ no_urut: number; kode: string; nama: string }>;
      }
    >();
    for (const r of rows) {
      if (
        q &&
        !`${r.grup_equipment} ${r.equipment} ${r.kode_equipment} ${r.sub_equipment} ${r.kode_sub_equipment}`
          .toLowerCase()
          .includes(q)
      ) {
        continue;
      }
      if (!map.has(r.kode_equipment)) {
        map.set(r.kode_equipment, {
          kode: r.kode_equipment,
          nama: r.equipment,
          grup: r.grup_equipment,
          subs: [],
        });
      }
      map.get(r.kode_equipment)!.subs.push({
        no_urut: r.no_urut,
        kode: r.kode_sub_equipment,
        nama: r.sub_equipment,
      });
    }
    return Array.from(map.values());
  }, [master, assetSearch]);

  const filteredDepts = useMemo(() => {
    const rows = master?.departemen ?? [];
    const q = deptSearch.trim().toLowerCase();
    return q ? rows.filter((d) => d.nama_departemen.toLowerCase().includes(q)) : rows;
  }, [master, deptSearch]);

  const filteredTechs = useMemo(() => {
    const rows = master?.teknisi ?? [];
    const q = techSearch.trim().toLowerCase();
    return q
      ? rows.filter((t) =>
          `${t.nama_karyawan} ${t.nama_panggilan} ${t.jabatan_role} ${t.seksi_line}`
            .toLowerCase()
            .includes(q)
        )
      : rows;
  }, [master, techSearch]);

  const tplPages = templates
    ? Math.max(1, Math.ceil(templates.pagination.totalRows / templates.pagination.pageSize))
    : 1;

  async function handleExport(
    type: 'aset' | 'departemen' | 'teknisi' | 'template_pm',
    extraParams?: Record<string, string>
  ) {
    setExportingType(type);
    setNotice(null);
    try {
      const qs = new URLSearchParams({ type, ...(extraParams || {}) });
      const res = await fetch('/api/master/export?' + qs.toString(), { cache: 'no-store' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setNotice({ type: 'err', text: d.error || 'Gagal mengekspor Excel.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const labels: Record<string, string> = {
        aset: 'Master_Struktur_Aset',
        departemen: 'Master_Departemen',
        teknisi: 'Master_Teknisi',
        template_pm: 'Master_Template_PM',
      };
      a.href = url;
      a.download = `${labels[type]}_SUQMA_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExportingType(null);
    }
  }

  async function handleSaveAset(e: React.FormEvent) {
    e.preventDefault();
    if (!asetModal) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/master', {
        method: asetModal.mode === 'ADD' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: 'ASET', ...asetModal }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan Struktur Aset.' });
        return;
      }
      const isAddMode = asetModal.mode === 'ADD';
      const savedRow = d.row || asetModal;
      const eqCode = String(savedRow.kode_equipment || asetModal.kode_equipment || '').trim().toUpperCase();
      const eqName = String(savedRow.equipment || asetModal.equipment || '').trim();
      const subCode = String(savedRow.kode_sub_equipment || asetModal.kode_sub_equipment || '').trim().toUpperCase();
      const subName = String(savedRow.sub_equipment || asetModal.sub_equipment || '').trim();
      const grup = String(savedRow.grup_equipment || asetModal.grup_equipment || 'LAINNYA').trim();
      setAsetModal(null);
      setNotice({ type: 'ok', text: d.message || 'Struktur Aset tersimpan.' });
      if (isAddMode && eqCode) {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const qrItems: InstantQrItem[] = [
          {
            badgeLabel: 'QR Equipment (Mesin)',
            code: eqCode,
            title: eqName || eqCode,
            subtitle: grup,
            qrPayload: buildEquipmentPublicQrUrl(eqCode, origin),
          },
        ];
        if (subName) {
          qrItems.push({
            badgeLabel: 'QR Sub-Equipment',
            code: subCode || eqCode,
            title: subName,
            subtitle: `${eqCode} — ${eqName}`,
            qrPayload: buildInternalQrPayload('SUB_EQUIPMENT', subName, eqCode),
          });
        }
        setInstantQr({
          heading: `QR Code Mesin & Sub-Equipment (${eqCode})`,
          items: qrItems,
        });
      }
      invalidateMasterCache();
      setMasterReloadKey((k) => k + 1);
      onPersonnelAdded?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDept(e: React.FormEvent) {
    e.preventDefault();
    if (!deptModal) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/master', {
        method: deptModal.mode === 'ADD' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: 'DEPT', ...deptModal }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan Departemen.' });
        return;
      }
      setDeptModal(null);
      setNotice({ type: 'ok', text: d.message || 'Departemen tersimpan.' });
      invalidateMasterCache();
      setMasterReloadKey((k) => k + 1);
      onPersonnelAdded?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTechEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTech) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/master', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity: 'TEKNISI', ...editingTech }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memperbarui Teknisi.' });
        return;
      }
      setEditingTech(null);
      setNotice({ type: 'ok', text: d.message || 'Data Teknisi diperbarui.' });
      invalidateMasterCache();
      setMasterReloadKey((k) => k + 1);
      onPersonnelAdded?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplModal || tplLoadingMeta) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/master', {
        method: tplModal.mode === 'ADD' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: 'TEMPLATE',
          ...tplModal,
          durasi_estimasi_menit: Number(tplModal.durasi_estimasi_menit) || 0,
          jumlah_personel: Number(tplModal.jumlah_personel) || 1,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal menyimpan Template PM.' });
        return;
      }
      tplMetaSeqRef.current += 1;
      setTplLoadingMeta(false);
      setTplModal(null);
      setNotice({ type: 'ok', text: d.message || 'Template PM tersimpan.' });
      setTplReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{
    key: 'ASET' | 'DEPT' | 'TEKNISI' | 'TEMPLATE' | 'SPAREPART_LIST' | 'SPAREPART_CAT';
    label: string;
  }> = [
    { key: 'ASET', label: 'Struktur Aset' },
    { key: 'DEPT', label: 'Departemen' },
    { key: 'TEKNISI', label: 'Teknisi' },
    { key: 'TEMPLATE', label: 'Template PM' },
    { key: 'SPAREPART_LIST', label: 'Master Sparepart' },
    { key: 'SPAREPART_CAT', label: 'Kategori Sparepart' },
  ];

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">Master Data</h1>
          <p className="text-xs text-slate-500">
            Sumber tunggal tabel Neon operasional · Hak akses Anda:{' '}
            <strong className="text-slate-700">
              {isSysAdmin
                ? 'ADMIN SISTEM (Tambah, Edit & Export Excel)'
                : isAdmin
                  ? 'ADMIN OPERASIONAL (Lihat Master)'
                  : 'READ-ONLY'}
            </strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setSubTab(t.key);
                setNotice(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                subTab === t.key
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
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

      {/* TAB 1: STRUKTUR ASET */}
      {subTab === 'ASET' && (
        <div className="space-y-3">
          <div className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                placeholder="Cari grup, mesin, kode mesin, atau sub-equipment..."
                className="min-w-52 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
              {isSysAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setAsetModal({
                        mode: 'ADD',
                        no_urut: '',
                        grup_equipment: '',
                        kode_equipment: '',
                        equipment: '',
                        kode_sub_equipment: '',
                        sub_equipment: '',
                      })
                    }
                    className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
                  >
                    + Tambah Aset / Sub-Mesin
                  </button>
                  <button
                    type="button"
                    disabled={exportingType === 'aset'}
                    onClick={() =>
                      void handleExport('aset', assetSearch.trim() ? { q: assetSearch.trim() } : undefined)
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {exportingType === 'aset' ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {groupedAssets.map((eq) => (
              <div key={eq.kode} className={cardCls}>
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700">
                      {eq.grup}
                    </p>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {eq.nama} <span className="font-mono text-xs text-slate-500">({eq.kode})</span>
                    </h3>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                    {eq.subs.length} sub
                  </span>
                </div>
                <div className="mt-2 divide-y divide-slate-100">
                  {eq.subs.map((s) => (
                    <div
                      key={s.kode}
                      className="flex items-center justify-between gap-2 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-bold text-slate-600">
                          {s.kode}
                        </span>{' '}
                        <span className="text-slate-800">— {s.nama}</span>
                      </div>
                      {isSysAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            setAsetModal({
                              mode: 'EDIT',
                              no_urut: String(s.no_urut ?? ''),
                              grup_equipment: eq.grup,
                              kode_equipment: eq.kode,
                              equipment: eq.nama,
                              kode_sub_equipment: s.kode,
                              sub_equipment: s.nama,
                            })
                          }
                          className="shrink-0 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: DEPARTEMEN */}
      {subTab === 'DEPT' && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Master Departemen ({filteredDepts.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Cari departemen..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              {isSysAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => setDeptModal({ mode: 'ADD', nama_departemen: '' })}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                  >
                    + Tambah Departemen
                  </button>
                  <button
                    type="button"
                    disabled={exportingType === 'departemen'}
                    onClick={() =>
                      void handleExport(
                        'departemen',
                        deptSearch.trim() ? { q: deptSearch.trim() } : undefined
                      )
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {exportingType === 'departemen' ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {filteredDepts.map((d, idx) => (
              <div
                key={d.id_departemen}
                className="flex items-center justify-between gap-2 py-2.5 text-xs sm:text-sm"
              >
                <div>
                  <span className="mr-2 font-mono text-xs text-slate-400">{idx + 1}.</span>
                  <span className="font-semibold text-slate-800">{d.nama_departemen}</span>
                </div>
                {isSysAdmin && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeptModal({
                        mode: 'EDIT',
                        id_departemen: d.id_departemen,
                        nama_departemen: d.nama_departemen,
                      })
                    }
                    className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    Edit
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: TEKNISI */}
      {subTab === 'TEKNISI' && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Master Teknisi Aktif ({filteredTechs.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={techSearch}
                onChange={(e) => setTechSearch(e.target.value)}
                placeholder="Cari teknisi / seksi..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              {isSysAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setNotice(null);
                      setShowAddPersonnel(true);
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    + Tambah Personel
                  </button>
                  <button
                    type="button"
                    disabled={exportingType === 'teknisi'}
                    onClick={() =>
                      void handleExport(
                        'teknisi',
                        techSearch.trim() ? { q: techSearch.trim() } : undefined
                      )
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {exportingType === 'teknisi' ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
                  </button>
                </>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  Kelola Akun &amp; Peran di Pengaturan
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {filteredTechs.map((t) => (
              <div
                key={t.id_teknisi}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs sm:text-sm"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {t.nama_karyawan} ({t.nama_panggilan})
                  </p>
                  <p className="text-xs text-slate-500">
                    {t.jabatan_role || '-'} · {t.seksi_line || '-'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    {t.aktif ? 'AKTIF' : 'NONAKTIF'}
                  </span>
                  {isSysAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTech({
                          id_teknisi: t.id_teknisi,
                          nama_karyawan: t.nama_karyawan,
                          nama_panggilan: t.nama_panggilan,
                          jabatan_role: t.jabatan_role || '',
                          seksi_line: t.seksi_line || '',
                          aktif: Boolean(t.aktif),
                        })
                      }
                      className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: TEMPLATE PM */}
      {subTab === 'TEMPLATE' && (
        <div className="space-y-3">
          <div className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={tplSearch}
                  onChange={(e) => {
                    setTplSearch(e.target.value);
                    setTplPage(1);
                  }}
                  placeholder="Cari kode task, mesin, atau pekerjaan PM..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
                />
                <select
                  value={tplFreq}
                  onChange={(e) => {
                    setTplFreq(e.target.value);
                    setTplPage(1);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  <option value="ALL">Semua Frekuensi</option>
                  {FREQ_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              {isSysAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      tplMetaSeqRef.current += 1;
                      tplTouchedMetaRef.current = new Set();
                      setTplLoadingMeta(false);
                      setTplModal({
                        mode: 'ADD',
                        kode_task: '',
                        kode_sub_equipment: master?.equipmentSub[0]?.kode_sub_equipment || '',
                        frekuensi: 'Bulanan',
                        pekerjaan_pm: '',
                        metode_pemeriksaan: '',
                        kriteria_standar: '',
                        pelaksana_usulan: '',
                        durasi_estimasi_menit: '15',
                        jumlah_personel: '1',
                        kondisi_mesin: 'Running',
                        sync_open_jadwal: true,
                        is_predictive: false,
                        parameter_ukur: '',
                        satuan_ukur: '',
                        aturan_eval: 'MAX_ONLY',
                        batas_min: '',
                        batas_warning: '',
                        batas_max: '',
                      });
                    }}
                    className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
                  >
                    + Tambah Template PM
                  </button>
                  <button
                    type="button"
                    disabled={exportingType === 'template_pm'}
                    onClick={() =>
                      void handleExport('template_pm', {
                        freq: tplFreq,
                        ...(tplSearch.trim() ? { q: tplSearch.trim() } : {}),
                      })
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {exportingType === 'template_pm' ? 'Mengekspor...' : 'Export Excel (.xlsx)'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={cardCls}>
            <div className="divide-y divide-slate-100">
              {(templates?.rows ?? []).map((t) => {
                const matchedSub = master?.equipmentSub.find(
                  (e) =>
                    (t.kode_sub_equipment && e.kode_sub_equipment === t.kode_sub_equipment) ||
                    (e.equipment === t.equipment && e.sub_equipment === t.sub_equipment)
                );
                return (
                  <div
                    key={t.kode_task}
                    className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-start"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                          {t.kode_task}
                        </span>
                        <span className="rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                          {t.frekuensi}
                        </span>
                        {t.is_predictive && (
                          <span className="rounded bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                            Predictive: {t.parameter_ukur || 'Ukur'}{' '}
                            {t.satuan_ukur ? `(${t.satuan_ukur})` : ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900">
                        {t.equipment} · <span className="text-slate-600">{t.sub_equipment}</span>
                      </p>
                      <p className="text-xs text-slate-800">{t.pekerjaan_pm}</p>
                      <p className="text-[11px] text-slate-500">
                        Metode: {t.metode_pemeriksaan || '-'} · Standar: {t.kriteria_standar || '-'} · PIC:{' '}
                        {t.pelaksana_usulan || '-'} · {t.durasi_estimasi_menit} mnt / {t.jumlah_personel} org
                      </p>
                    </div>
                    {isSysAdmin && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPointsModal({
                              kode_task: t.kode_task,
                              equipmentLabel: `${t.equipment} · ${t.sub_equipment} (${t.frekuensi})`,
                            })
                          }
                          className="rounded border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-800 hover:bg-violet-100"
                        >
                          Titik Ukur &amp; Batas
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const reqSeq = ++tplMetaSeqRef.current;
                            tplTouchedMetaRef.current = new Set();
                            setTplLoadingMeta(true);
                            setTplModal({
                              mode: 'EDIT',
                              kode_task: t.kode_task,
                              kode_sub_equipment:
                                t.kode_sub_equipment || matchedSub?.kode_sub_equipment || '',
                              frekuensi: t.frekuensi,
                              kondisi_mesin: '',
                              sync_open_jadwal: true,
                              pekerjaan_pm: t.pekerjaan_pm,
                              metode_pemeriksaan: t.metode_pemeriksaan || '',
                              kriteria_standar: t.kriteria_standar || '',
                              pelaksana_usulan: t.pelaksana_usulan || '',
                              durasi_estimasi_menit: String(t.durasi_estimasi_menit ?? 0),
                              jumlah_personel: String(t.jumlah_personel ?? 1),
                              is_predictive: Boolean(t.is_predictive),
                              parameter_ukur: t.parameter_ukur || '',
                              satuan_ukur: t.satuan_ukur || '',
                              aturan_eval: 'MAX_ONLY',
                              batas_min: '',
                              batas_warning: '',
                              batas_max: '',
                            });
                            fetch(`/api/master/measurement-points?kode_task=${encodeURIComponent(t.kode_task)}`, { cache: 'no-store' })
                              .then((r) => (r.ok ? r.json() : null))
                              .then((d) => {
                                if (tplMetaSeqRef.current !== reqSeq || !d?.task) return;
                                const touched = tplTouchedMetaRef.current;
                                setTplModal((prev) =>
                                  prev && prev.kode_task === t.kode_task
                                    ? {
                                        ...prev,
                                        kondisi_mesin: touched.has('kondisi_mesin')
                                          ? prev.kondisi_mesin
                                          : d.task.kondisi_mesin || '',
                                        aturan_eval: touched.has('aturan_eval')
                                          ? prev.aturan_eval
                                          : d.task.aturan_eval || 'MAX_ONLY',
                                        batas_min: touched.has('batas_min')
                                          ? prev.batas_min
                                          : d.task.batas_min != null
                                            ? String(d.task.batas_min)
                                            : '',
                                        batas_warning: touched.has('batas_warning')
                                          ? prev.batas_warning
                                          : d.task.batas_warning != null
                                            ? String(d.task.batas_warning)
                                            : '',
                                        batas_max: touched.has('batas_max')
                                          ? prev.batas_max
                                          : d.task.batas_max != null
                                            ? String(d.task.batas_max)
                                            : '',
                                      }
                                    : prev
                                );
                              })
                              .catch(() => {})
                              .finally(() => {
                                if (tplMetaSeqRef.current === reqSeq) {
                                  setTplLoadingMeta(false);
                                }
                              });
                          }}
                          className="rounded border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          Edit
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
              <button
                type="button"
                disabled={tplPage <= 1}
                onClick={() => setTplPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                ← Sebelumnya
              </button>
              <span className="text-slate-600">
                Hal {tplPage} / {tplPages} ({templates?.pagination.totalRows ?? 0} task)
              </span>
              <button
                type="button"
                disabled={tplPage >= tplPages}
                onClick={() => setTplPage((p) => Math.min(tplPages, p + 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Berikutnya →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: MASTER SPAREPART */}
      {subTab === 'SPAREPART_LIST' && <MasterSparepartListView isSystemAdmin={isSysAdmin} />}

      {/* TAB 6: KATEGORI SPAREPART */}
      {subTab === 'SPAREPART_CAT' && (
        <MasterPartCategoryManager
          canEdit={isSysAdmin && (canEditPartCategories || isSysAdmin)}
          canAddSub={isSysAdmin || canAddPartSubCategories}
          canExport={isSysAdmin}
        />
      )}

      {/* MODAL TAMBAH / EDIT STRUKTUR ASET */}
      {asetModal && isSysAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setAsetModal(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <form
            onSubmit={handleSaveAset}
            className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {asetModal.mode === 'ADD' ? 'Tambah Struktur Aset / Sub-Mesin' : `Edit Aset — ${asetModal.kode_sub_equipment}`}
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Grup Equipment *</label>
                <input
                  required
                  value={asetModal.grup_equipment}
                  onChange={(e) => setAsetModal({ ...asetModal, grup_equipment: e.target.value })}
                  placeholder="Contoh: EXTRUSION & SHEATING"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">No. Urut</label>
                <input
                  type="number"
                  min="1"
                  value={asetModal.no_urut}
                  onChange={(e) => setAsetModal({ ...asetModal, no_urut: e.target.value })}
                  placeholder="Otomatis jika kosong"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kode Equipment *</label>
                <input
                  required
                  value={asetModal.kode_equipment}
                  onChange={(e) => setAsetModal({ ...asetModal, kode_equipment: e.target.value.toUpperCase() })}
                  placeholder="Contoh: SMP-EXA"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Nama Equipment *</label>
                <input
                  required
                  value={asetModal.equipment}
                  onChange={(e) => setAsetModal({ ...asetModal, equipment: e.target.value })}
                  placeholder="Contoh: EXTRUDER 100+45"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kode Sub-Equipment *</label>
                <input
                  required
                  readOnly={asetModal.mode === 'EDIT'}
                  value={asetModal.kode_sub_equipment}
                  onChange={(e) =>
                    setAsetModal({ ...asetModal, kode_sub_equipment: e.target.value.toUpperCase() })
                  }
                  placeholder="Contoh: SMP-EXA-ME1"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs read-only:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Nama Sub-Equipment *</label>
                <input
                  required
                  value={asetModal.sub_equipment}
                  onChange={(e) => setAsetModal({ ...asetModal, sub_equipment: e.target.value })}
                  placeholder="Contoh: MAIN EXTRUDER 100MM"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAsetModal(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT DEPARTEMEN */}
      {deptModal && isSysAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setDeptModal(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <form
            onSubmit={handleSaveDept}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {deptModal.mode === 'ADD' ? 'Tambah Departemen Baru' : 'Edit Nama Departemen'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Nama Departemen *</label>
              <input
                required
                value={deptModal.nama_departemen}
                onChange={(e) => setDeptModal({ ...deptModal, nama_departemen: e.target.value })}
                placeholder="Contoh: Produksi / Maintenance / QC"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeptModal(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDIT TEKNISI */}
      {editingTech && isSysAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setEditingTech(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <form
            onSubmit={handleSaveTechEdit}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">Edit Data Teknisi / Personel</h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Nama Karyawan *</label>
                <input
                  required
                  value={editingTech.nama_karyawan}
                  onChange={(e) => setEditingTech({ ...editingTech, nama_karyawan: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Nama Panggilan *</label>
                <input
                  required
                  value={editingTech.nama_panggilan}
                  onChange={(e) => setEditingTech({ ...editingTech, nama_panggilan: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Jabatan / Role</label>
                <input
                  value={editingTech.jabatan_role}
                  onChange={(e) => setEditingTech({ ...editingTech, jabatan_role: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Seksi / Line</label>
                <input
                  value={editingTech.seksi_line}
                  onChange={(e) => setEditingTech({ ...editingTech, seksi_line: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={editingTech.aktif}
                onChange={(e) => setEditingTech({ ...editingTech, aktif: e.target.checked })}
              />
              Status Aktif
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditingTech(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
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

      {/* MODAL TAMBAH / EDIT TEMPLATE PM */}
      {tplModal && isSysAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              tplMetaSeqRef.current += 1;
              setTplLoadingMeta(false);
              setTplModal(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
        >
          <form
            onSubmit={handleSaveTemplate}
            className="max-h-[90vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {tplModal.mode === 'ADD'
                ? 'Tambah Template PM Baru'
                : `Edit Template PM — ${tplModal.kode_task}`}
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kode Task *</label>
                <input
                  required
                  readOnly={tplModal.mode === 'EDIT'}
                  value={tplModal.kode_task}
                  onChange={(e) => setTplModal({ ...tplModal, kode_task: e.target.value.toUpperCase() })}
                  placeholder="Contoh: SMP-EXA-ME1-B-01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs read-only:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Frekuensi *</label>
                <select
                  value={tplModal.frekuensi}
                  onChange={(e) => setTplModal({ ...tplModal, frekuensi: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {FREQ_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">
                  Equipment &amp; Sub-Equipment *
                </label>
                <select
                  required={tplModal.mode === 'ADD'}
                  value={tplModal.kode_sub_equipment}
                  onChange={(e) => setTplModal({ ...tplModal, kode_sub_equipment: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Pilih Sub-Equipment --</option>
                  {(master?.equipmentSub ?? []).map((eq) => (
                    <option key={eq.kode_sub_equipment} value={eq.kode_sub_equipment}>
                      {eq.equipment} — {eq.sub_equipment} ({eq.kode_sub_equipment})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">
                  Kondisi Mesin Saat Pengecekan (Running / Standby / Stop LOTO)
                </label>
                <input
                  list="suqma-kondisi-presets"
                  value={tplModal.kondisi_mesin}
                  onChange={(e) => {
                    tplTouchedMetaRef.current.add('kondisi_mesin');
                    setTplModal({ ...tplModal, kondisi_mesin: e.target.value });
                  }}
                  placeholder="Pilih atau ketik: Running / Standby / Shutdown (LOTO)"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <datalist id="suqma-kondisi-presets">
                  {KONDISI_PRESETS.map((k) => (
                    <option key={k} value={k} />
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700">Pekerjaan PM *</label>
                <textarea
                  required
                  rows={2}
                  value={tplModal.pekerjaan_pm}
                  onChange={(e) => setTplModal({ ...tplModal, pekerjaan_pm: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Metode Pemeriksaan</label>
                <input
                  value={tplModal.metode_pemeriksaan}
                  onChange={(e) => setTplModal({ ...tplModal, metode_pemeriksaan: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Kriteria Standar</label>
                <input
                  value={tplModal.kriteria_standar}
                  onChange={(e) => setTplModal({ ...tplModal, kriteria_standar: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700">Pelaksana Usulan</label>
                <select
                  value={tplModal.pelaksana_usulan}
                  onChange={(e) => setTplModal({ ...tplModal, pelaksana_usulan: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Opsional --</option>
                  {(master?.teknisi ?? []).map((t) => (
                    <option key={t.id_teknisi} value={t.nama_panggilan}>
                      {t.nama_panggilan} ({t.nama_karyawan})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Durasi (Menit)</label>
                  <input
                    type="number"
                    min="0"
                    value={tplModal.durasi_estimasi_menit}
                    onChange={(e) =>
                      setTplModal({ ...tplModal, durasi_estimasi_menit: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">Personel</label>
                  <input
                    type="number"
                    min="1"
                    value={tplModal.jumlah_personel}
                    onChange={(e) => setTplModal({ ...tplModal, jumlah_personel: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-violet-950">
                <input
                  type="checkbox"
                  checked={tplModal.is_predictive}
                  onChange={(e) => setTplModal({ ...tplModal, is_predictive: e.target.checked })}
                />
                Task Predictive (Wajib Input Nilai Ukur Numerik)
              </label>
              {tplModal.is_predictive && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Parameter Ukur</label>
                    <input
                      value={tplModal.parameter_ukur}
                      onChange={(e) => setTplModal({ ...tplModal, parameter_ukur: e.target.value })}
                      placeholder="Contoh: Suhu Bearing / Vibrasi"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Satuan Ukur</label>
                    <input
                      value={tplModal.satuan_ukur}
                      onChange={(e) => setTplModal({ ...tplModal, satuan_ukur: e.target.value })}
                      placeholder="Contoh: °C / mm/s / Bar"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">Aturan Evaluasi</label>
                    <select
                      value={tplModal.aturan_eval}
                      onChange={(e) => {
                        tplTouchedMetaRef.current.add('aturan_eval');
                        setTplModal({ ...tplModal, aturan_eval: e.target.value });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="MAX_ONLY">MAX_ONLY</option>
                      <option value="MIN_ONLY">MIN_ONLY</option>
                      <option value="RANGE">RANGE</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Min</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={tplModal.batas_min}
                        onChange={(e) => {
                          tplTouchedMetaRef.current.add('batas_min');
                          setTplModal({ ...tplModal, batas_min: e.target.value });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Warn</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={tplModal.batas_warning}
                        onChange={(e) => {
                          tplTouchedMetaRef.current.add('batas_warning');
                          setTplModal({ ...tplModal, batas_warning: e.target.value });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">Max</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={tplModal.batas_max}
                        onChange={(e) => {
                          tplTouchedMetaRef.current.add('batas_max');
                          setTplModal({ ...tplModal, batas_max: e.target.value });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {tplModal.mode === 'EDIT' && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={tplModal.sync_open_jadwal}
                  onChange={(e) => setTplModal({ ...tplModal, sync_open_jadwal: e.target.checked })}
                />
                Sinkronkan perubahan kondisi mesin, pekerjaan, durasi &amp; PIC ke jadwal PM yang masih Open
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  tplMetaSeqRef.current += 1;
                  setTplLoadingMeta(false);
                  setTplModal(null);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy || tplLoadingMeta}
                className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {tplLoadingMeta ? 'Memuat detail...' : busy ? 'Menyimpan...' : 'Simpan Template PM'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL EDITOR TITIK UKUR & BATAS */}
      {pointsModal && isSysAdmin && (
        <PmMeasurementPointsModal
          kodeTask={pointsModal.kode_task}
          equipmentLabel={pointsModal.equipmentLabel}
          onClose={() => setPointsModal(null)}
        />
      )}

      {/* MODAL QR OTOMATIS ASET / MESIN BARU */}
      {instantQr && (
        <InstantQrModal
          heading={instantQr.heading}
          items={instantQr.items}
          defaultSize="100x60"
          onClose={() => setInstantQr(null)}
        />
      )}

      {/* MODAL TAMBAH PERSONEL (EKSISTING) */}
      {showAddPersonnel && isSysAdmin && (
        <AddPersonnelModal
          onClose={() => setShowAddPersonnel(false)}
          onCreated={(msg) => {
            setShowAddPersonnel(false);
            setNotice({ type: 'ok', text: msg });
            invalidateMasterCache();
      setMasterReloadKey((k) => k + 1);
            onPersonnelAdded?.();
          }}
        />
      )}
    </section>
  );
}
