'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

interface PushDeviceRow {
  id_teknisi: number;
  nama_panggilan: string | null;
  role_akses: string | null;
  platform: string;
  token_suffix: string;
  updated_at: string;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

export default function PengaturanView({
  isAdmin,
  userName,
  userRole,
  adminUsersSlot,
}: {
  isAdmin: boolean;
  userName: string;
  userRole: string;
  adminUsersSlot?: ReactNode;
}) {
  const [devices, setDevices] = useState<PushDeviceRow[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/push/register', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat perangkat.'))))
      .then((d: { devices?: PushDeviceRow[] }) => {
        if (!controller.signal.aborted) {
          setDevices(d.devices || []);
          setLoadingDevices(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadingDevices(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className={cardCls}>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Pengaturan Sistem</h1>
        <p className="text-xs text-slate-500">
          Profil aktif: <span className="font-semibold text-slate-700">{userName}</span> ({userRole})
        </p>
      </div>

      {isAdmin && adminUsersSlot}

      <div className={cardCls}>
        <h2 className="text-base font-bold text-slate-900">
          Status Registrasi Perangkat Push Notification ({devices.length})
        </h2>
        <p className="text-xs text-slate-500">
          Sumber: tabel <code className="rounded bg-slate-100 px-1">device_push_tokens</code> (digunakan APK Android &amp; badge SPK)
        </p>
        {loadingDevices ? (
          <p className="mt-3 text-sm text-slate-500">Memuat daftar perangkat…</p>
        ) : !devices.length ? (
          <p className="mt-3 text-sm text-slate-500">Belum ada perangkat Android yang terdaftar untuk akun ini.</p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {devices.map((d, i) => (
              <div key={`${d.id_teknisi}-${d.token_suffix}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-slate-900">
                    {d.nama_panggilan || `Teknisi #${d.id_teknisi}`} ({d.role_akses || 'TEKNISI'})
                  </p>
                  <p className="text-slate-500">Platform: {d.platform} · Token: …{d.token_suffix}</p>
                </div>
                <span className="rounded bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">
                  Aktif · {new Date(d.updated_at).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={cardCls}>
        <h2 className="text-base font-bold text-slate-900">Konfigurasi Operasional &amp; Usulan Penyimpanan Neon</h2>
        <div className="mt-3 space-y-2.5 text-xs text-slate-700">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="font-bold text-slate-900">Target KPI Availability (Garis Target Grafik)</p>
            <p className="mt-0.5 text-slate-600">
              Status aktif: <strong>Disembunyikan</strong> sesuai keputusan bisnis. Penyimpanan target KPI dinamis belum memiliki tabel khusus di Neon dan dicatat sebagai usulan terpisah (tabel <code className="rounded bg-white px-1">app_settings</code>).
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="font-bold text-slate-900">Kalender Shift &amp; Kapasitas Hari Libur</p>
            <p className="mt-0.5 text-slate-600">
              Aturan aktif: Hari produksi mulai <strong>08.00 WIB</strong> (Shift 1: 08.00–16.00, Shift 2: 16.00–00.00, Shift 3: 00.00–08.00) dan <strong>hari libur tetap dihitung</strong> dalam kapasitas 24 jam/mesin. Editor kalender shift permanen dicatat sebagai usulan terpisah.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="font-bold text-slate-900">Preferensi Notifikasi Per Pengguna</p>
            <p className="mt-0.5 text-slate-600">
              Push notification SPK aktif mengikuti token perangkat pada <code className="rounded bg-white px-1">device_push_tokens</code>. Pengaturan mute/preferensi per pengguna belum memiliki kolom penyimpanan di Neon dan dicatat sebagai usulan terpisah.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
