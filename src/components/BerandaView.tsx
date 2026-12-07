'use client';

import { useEffect, useState } from 'react';
import type { AnalisisSubTab, NavSectionKey } from '@/components/AppShell';

interface OverviewData {
  today: string;
  assets: {
    totalMachines: number;
    productionMachines: number;
    utilityMachines: number;
    totalSubEquipments: number;
  };
  spk: {
    open: number;
    inProgress: number;
    pendingPart: number;
    unassignedOpen: number;
    stoppedNow: number;
  };
  pm: {
    todayTotal: number;
    todayDone: number;
    nearestDate: string | null;
  };
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

export default function BerandaView({
  userName,
  userRole,
  onNavigate,
  onJumpPmDate,
}: {
  userName: string;
  userRole: string;
  onNavigate: (section: NavSectionKey, subTab?: AnalisisSubTab) => void;
  onJumpPmDate: (dateStr: string) => void;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/reports?type=overview', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat ringkasan beranda.'))))
      .then((d: OverviewData) => {
        if (!controller.signal.aborted) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Gagal memuat ringkasan.');
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className={cardCls}>
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Beranda Operasional</h1>
            <p className="text-xs text-slate-500">
              Selamat datang, <span className="font-semibold text-slate-700">{userName}</span> ({userRole}) · Ringkasan kondisi pabrik saat ini
            </p>
          </div>
          {data?.today && (
            <span className="inline-flex w-fit rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
              Tanggal WIB: {data.today}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {!data && !error && (
        <div className={cardCls}>
          <p className="text-sm text-slate-500">Memuat ringkasan data dari database…</p>
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className={`${cardCls} border-l-4 border-l-sky-600`}>
              <p className="text-xs font-semibold text-slate-500">Total Mesin Terdaftar</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.assets.totalMachines}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Produksi: {data.assets.productionMachines} · Utility: {data.assets.utilityMachines} ({data.assets.totalSubEquipments} sub-unit)
              </p>
            </div>

            <div className={`${cardCls} border-l-4 border-l-rose-600`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-500">Mesin Masih Stop</p>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">Saat ini</span>
              </div>
              <p className="mt-1 text-2xl font-bold text-rose-700">{data.spk.stoppedNow}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                SPK Open: {data.spk.open} · Pending Part: {data.spk.pendingPart}
              </p>
            </div>

            <div className={`${cardCls} border-l-4 border-l-amber-500`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-500">SPK Tanpa PIC</p>
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Saat ini</span>
              </div>
              <p className="mt-1 text-2xl font-bold text-amber-700">{data.spk.unassignedOpen}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Sedang dikerjakan: {data.spk.inProgress} tiket
              </p>
            </div>

            <div className={`${cardCls} border-l-4 border-l-teal-600`}>
              <p className="text-xs font-semibold text-slate-500">Jadwal PM Hari Ini</p>
              <p className="mt-1 text-2xl font-bold text-teal-700">
                {data.pm.todayDone} / {data.pm.todayTotal}
              </p>
              {data.pm.todayTotal === 0 && data.pm.nearestDate ? (
                <button
                  type="button"
                  onClick={() => onJumpPmDate(data.pm.nearestDate!)}
                  className="mt-1 text-left text-[11px] font-semibold text-sky-700 underline"
                >
                  Ke jadwal terdekat ({data.pm.nearestDate})
                </button>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">Selesai / total jadwal hari ini</p>
              )}
            </div>
          </div>

          <div className={cardCls}>
            <h2 className="text-sm font-bold text-slate-900">Akses Cepat Modul Operasional</h2>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['analisis', 'AVAILABILITY', 'Analisis Availability', 'Pantau tren availability harian, top downtime, dan mesin stop'],
                  ['spk', undefined, 'Manajemen SPK', 'Ambil SPK OPEN tanpa PIC, kelola Tugas Saya, dan tutup pekerjaan'],
                  ['pm', undefined, 'Preventive Maintenance', 'Eksekusi checklist PM, input nilai prediktif, dan cek grafik tren'],
                  ['mesin', undefined, 'Data Mesin', 'Lihat status seluruh mesin unik dan buka Profil Mesin 4 tab'],
                  ['laporan', undefined, 'Serah Terima Shift & Laporan', 'Ringkasan lintas shift dan ekspor Excel sesuai filter layar'],
                  ['master', undefined, 'Master Data', 'Struktur aset, departemen, teknisi, dan template task PM'],
                ] as Array<[NavSectionKey, AnalisisSubTab | undefined, string, string]>
              ).map(([sec, sub, title, desc]) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => onNavigate(sec, sub)}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition hover:border-sky-400 hover:bg-sky-50/50"
                >
                  <p className="text-sm font-bold text-slate-900">{title}</p>
                  <p className="mt-1 text-xs text-slate-600">{desc}</p>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
