'use client';

import { useEffect, useState } from 'react';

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

export default function MasterSparepartListView() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('SPAREPART');
  const [equipment, setEquipment] = useState('ALL');
  const [page, setPage] = useState(1);

  const [equipOptions, setEquipOptions] = useState<EquipOption[]>([]);
  const [payload, setPayload] = useState<SparepartListPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const needMeta = equipOptions.length === 0;
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: '50',
      category,
      equipment,
      ...(search.trim() ? { q: search.trim() } : {}),
      ...(needMeta ? { meta: '1' } : {}),
    });

    setLoading(true);
    fetch('/api/master/spareparts?' + qs.toString(), {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat daftar master sparepart.'))))
      .then((d: SparepartListPayload) => {
        if (!controller.signal.aborted) {
          setPayload(d);
          if (Array.isArray(d.equipments) && d.equipments.length > 0) {
            setEquipOptions(d.equipments);
          }
          setError('');
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Gagal memuat data.');
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [search, category, equipment, page, equipOptions.length]);

  async function handleExportExcel() {
    setExporting(true);
    setError('');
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
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal mengekspor data ke Excel.');
      }

      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = cd.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || 'Master_Sparepart_SUQMA.xlsx';

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengunduh file Excel.');
    } finally {
      setExporting(false);
    }
  }

  const totalRows = payload?.pagination.totalRows ?? 0;
  const totalPages = payload?.pagination.totalPages ?? 1;
  const pageSize = payload?.pagination.pageSize ?? 50;
  const startNo = (page - 1) * pageSize;

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Daftar Master Sparepart ({totalRows.toLocaleString('id-ID')} Item)
            </h2>
            <p className="text-xs text-slate-500">
              Mode referensi (hanya lihat) · Menampilkan pemetaan Item ID, Nama Part, Equipment, dan Sub Equipment
            </p>
          </div>
          <button
            type="button"
            disabled={exporting || totalRows === 0}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            {exporting ? 'Menyiapkan Excel...' : 'Export Excel (.xlsx)'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari Item ID, Nama Part, Equipment, Sub Equipment..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
          />

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          >
            <option value="SPAREPART">Semua Sparepart (M / E / C)</option>
            <option value="MECHANICAL">MECHANICAL</option>
            <option value="ELECTRICAL">ELECTRICAL</option>
            <option value="CONSUMABLE">CONSUMABLE</option>
            <option value="ALL">Semua (Termasuk Jasa / Service)</option>
          </select>

          <select
            value={equipment}
            onChange={(e) => {
              setEquipment(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
          >
            <option value="ALL">Semua Equipment</option>
            <option value="GENERAL">GENERAL (Umum)</option>
            {equipOptions.map((eq) => (
              <option key={eq.kode_equipment} value={eq.kode_equipment}>
                [{eq.kode_equipment}] {eq.equipment}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        {loading && !payload ? (
          <p className="py-8 text-center text-xs text-slate-500">Memuat daftar master sparepart...</p>
        ) : payload && payload.data.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Tidak ada data sparepart yang cocok dengan filter ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700">
                  <th className="w-12 px-3 py-2.5 text-center">No</th>
                  <th className="w-28 px-3 py-2.5">Item ID</th>
                  <th className="px-3 py-2.5">Nama Part</th>
                  <th className="w-56 px-3 py-2.5">Equipment</th>
                  <th className="w-64 px-3 py-2.5">Sub Equipment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(payload?.data ?? []).map((item, idx) => (
                  <tr key={item.item_id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 text-center text-slate-500">{startNo + idx + 1}</td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{item.item_id}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{item.nama_part}</td>
                    <td className="px-3 py-2 text-slate-700">{item.equipment}</td>
                    <td className="px-3 py-2 text-slate-600">{item.sub_equipment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">
              Menampilkan {startNo + 1}–{Math.min(startNo + (payload?.data.length ?? 0), totalRows)} dari{' '}
              <strong>{totalRows.toLocaleString('id-ID')}</strong> item
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                ← Sebelumnya
              </button>
              <span className="font-semibold text-slate-700">
                Hal {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Berikutnya →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
