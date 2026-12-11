'use client';

import { useEffect, useMemo, useState } from 'react';
import MasterSparepartListView from '@/components/MasterSparepartListView';
import AddPersonnelModal from '@/components/AddPersonnelModal';
import MasterPartCategoryManager from '@/components/MasterPartCategoryManager';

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

interface TemplatePayload {
  rows: Array<{
    kode_task: string;
    equipment: string;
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
  }>;
  pagination: { page: number; pageSize: number; totalRows: number };
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

export default function MasterDataView({
  isAdmin,
  canEditPartCategories = false,
  canAddPartSubCategories = false,
  canAddPersonnel = false,
  onPersonnelAdded,
  onOpenSettings,
}: {
  isAdmin: boolean;
  canEditPartCategories?: boolean;
  canAddPartSubCategories?: boolean;
  canAddPersonnel?: boolean;
  onPersonnelAdded?: () => void;
  onOpenSettings: () => void;
}) {
  const [subTab, setSubTab] = useState<'ASET' | 'DEPT' | 'TEKNISI' | 'TEMPLATE' | 'SPAREPART_CAT' | 'SPAREPART_LIST'>('ASET');
  const [master, setMaster] = useState<MasterDataPayload | null>(null);
  const [masterReloadKey, setMasterReloadKey] = useState(0);
  const [showAddPersonnel, setShowAddPersonnel] = useState(false);
  const [personnelNotice, setPersonnelNotice] = useState<string | null>(null);
  const [assetSearch, setAssetSearch] = useState('');

  const [tplSearch, setTplSearch] = useState('');
  const [tplFreq, setTplFreq] = useState('ALL');
  const [tplPage, setTplPage] = useState(1);
  const [templates, setTemplates] = useState<TemplatePayload | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/master', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat master data.'))))
      .then((d: MasterDataPayload) => {
        if (!controller.signal.aborted) setMaster(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [masterReloadKey]);

  useEffect(() => {
    if (subTab !== 'TEMPLATE') return;
    const controller = new AbortController();
    const qs = new URLSearchParams({ type: 'templates', q: tplSearch, freq: tplFreq, page: String(tplPage), pageSize: '20' });
    fetch('/api/reports?' + qs.toString(), { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat template PM.'))))
      .then((d: TemplatePayload) => {
        if (!controller.signal.aborted) setTemplates(d);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [subTab, tplSearch, tplFreq, tplPage]);

  const groupedAssets = useMemo(() => {
    const rows = master?.equipmentSub ?? [];
    const q = assetSearch.trim().toLowerCase();
    const map = new Map<string, { kode: string; nama: string; grup: string; subs: Array<{ kode: string; nama: string }> }>();
    for (const r of rows) {
      if (q && !`${r.grup_equipment} ${r.equipment} ${r.kode_equipment} ${r.sub_equipment} ${r.kode_sub_equipment}`.toLowerCase().includes(q)) {
        continue;
      }
      if (!map.has(r.kode_equipment)) {
        map.set(r.kode_equipment, { kode: r.kode_equipment, nama: r.equipment, grup: r.grup_equipment, subs: [] });
      }
      map.get(r.kode_equipment)!.subs.push({ kode: r.kode_sub_equipment, nama: r.sub_equipment });
    }
    return Array.from(map.values());
  }, [master, assetSearch]);

  const tplPages = templates ? Math.max(1, Math.ceil(templates.pagination.totalRows / templates.pagination.pageSize)) : 1;

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Master Data</h1>
          <p className="text-xs text-slate-500">
            Sumber tunggal tabel Neon operasional · Hak akses Anda: <span className="font-semibold">{isAdmin ? 'ADMIN (Kelola Akun & Lihat Master)' : 'TEKNISI (Hanya Lihat)'}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ASET', 'Struktur Aset'],
              ['DEPT', 'Departemen'],
              ['TEKNISI', 'Teknisi'],
              ['TEMPLATE', 'Template PM'],
              ['SPAREPART_LIST', 'Master Sparepart'],
              ['SPAREPART_CAT', 'Kategori Sparepart'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                subTab === k ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'ASET' && (
        <div className="space-y-3">
          <div className={cardCls}>
            <input
              type="text"
              value={assetSearch}
              onChange={(e) => setAssetSearch(e.target.value)}
              placeholder="Cari grup, mesin, kode mesin, atau sub-equipment..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="mt-2 text-xs text-slate-500">
              Menampilkan {groupedAssets.length} mesin unik ({master?.equipmentSub.length ?? 0} total sub-equipment).
            </p>
          </div>
          <div className="space-y-2.5">
            {groupedAssets.map((eq) => (
              <details key={eq.kode} className={cardCls}>
                <summary className="cursor-pointer list-none">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{eq.nama}</p>
                      <p className="text-xs text-slate-500">{eq.kode} · {eq.grup}</p>
                    </div>
                    <span className="rounded-md bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                      {eq.subs.length} sub-equipment
                    </span>
                  </div>
                </summary>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100 pt-2">
                  {eq.subs.map((s) => (
                    <div key={s.kode} className="flex flex-wrap justify-between gap-2 py-1.5 text-xs">
                      <span className="text-slate-800">{s.nama}</span>
                      <span className="font-mono text-slate-500">{s.kode}</span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {subTab === 'DEPT' && (
        <div className={cardCls}>
          <h2 className="text-sm font-bold text-slate-900">Master Departemen ({master?.departemen.length ?? 0})</h2>
          <div className="mt-2 divide-y divide-slate-100">
            {(master?.departemen ?? []).map((d) => (
              <div key={d.id_departemen} className="py-2 text-sm text-slate-800">{d.nama_departemen}</div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'TEKNISI' && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Master Teknisi Aktif ({master?.teknisi.length ?? 0})</h2>
            <div className="flex flex-wrap items-center gap-2">
              {canAddPersonnel && (
                <button
                  type="button"
                  onClick={() => {
                    setPersonnelNotice(null);
                    setShowAddPersonnel(true);
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  + Tambah Personel
                </button>
              )}
              {isAdmin && (
                <button type="button" onClick={onOpenSettings} className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700">
                  Kelola Akun &amp; Peran di Pengaturan
                </button>
              )}
            </div>
          </div>
          {personnelNotice && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {personnelNotice}
            </div>
          )}
          <div className="mt-3 divide-y divide-slate-100">
            {(master?.teknisi ?? []).map((t) => (
              <div key={t.id_teknisi} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs sm:text-sm">
                <div>
                  <p className="font-bold text-slate-900">{t.nama_karyawan} ({t.nama_panggilan})</p>
                  <p className="text-xs text-slate-500">{t.jabatan_role} · {t.seksi_line}</p>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">AKTIF</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'TEMPLATE' && (
        <div className="space-y-3">
          <div className={cardCls}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={tplSearch}
                onChange={(e) => { setTplSearch(e.target.value); setTplPage(1); }}
                placeholder="Cari kode task, mesin, atau pekerjaan PM..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={tplFreq}
                onChange={(e) => { setTplFreq(e.target.value); setTplPage(1); }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">Semua Frekuensi</option>
                <option value="Harian">Harian</option>
                <option value="Mingguan">Mingguan</option>
                <option value="Bulanan">Bulanan</option>
                <option value="3 Bulanan">3 Bulanan</option>
                <option value="Semester">Semester</option>
                <option value="Tahunan">Tahunan</option>
                <option value="2 Tahunan">2 Tahunan</option>
              </select>
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Template PM ({templates?.pagination.totalRows ?? 0})</h2>
              <div className="flex items-center gap-2 text-xs">
                <button type="button" disabled={tplPage <= 1} onClick={() => setTplPage((p) => Math.max(1, p - 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Prev</button>
                <span>Hal {tplPage}/{tplPages}</span>
                <button type="button" disabled={tplPage >= tplPages} onClick={() => setTplPage((p) => Math.min(tplPages, p + 1))} className="rounded border px-2.5 py-1 disabled:opacity-40">Next</button>
              </div>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {(templates?.rows ?? []).map((t) => (
                <div key={t.kode_task} className="space-y-1 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-900">{t.kode_task} · {t.equipment}</p>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{t.frekuensi} · {t.durasi_estimasi_menit} mnt ({t.jumlah_personel} org)</span>
                  </div>
                  <p className="text-slate-800">{t.pekerjaan_pm}</p>
                  <p className="text-slate-500">Metode: {t.metode_pemeriksaan || '—'} · Kriteria: {t.kriteria_standar || '—'}</p>
                  {t.is_predictive && (
                    <span className="inline-block rounded bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                      Prediktif: {t.parameter_ukur || 'Parameter'} ({t.satuan_ukur || '—'})
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
          {subTab === 'SPAREPART_CAT' && (
        <MasterPartCategoryManager
          canEdit={canEditPartCategories}
          canAddSub={canAddPartSubCategories}
        />
      )}
          {showAddPersonnel && canAddPersonnel && (
        <AddPersonnelModal
          onClose={() => setShowAddPersonnel(false)}
          onCreated={(msg) => {
            setShowAddPersonnel(false);
            setPersonnelNotice(msg);
            setMasterReloadKey((k) => k + 1);
            onPersonnelAdded?.();
          }}
        />
      )}
          {subTab === 'SPAREPART_LIST' && <MasterSparepartListView />}
    </section>
  );
}
