'use client';

import { useState } from 'react';
import {
  ALL_USER_ROLES,
  getDefaultDepartmentForRole,
  getRoleLabel,
  isFieldRole,
  type UserRole,
} from '@/lib/roles';

const SEKSI_PRESETS = [
  { seksi: 'Mekanik', jabatan: 'Teknisi Mekanik', role: 'TEKNISI' as UserRole },
  { seksi: 'Elektrik', jabatan: 'Teknisi Elektrik', role: 'TEKNISI' as UserRole },
  { seksi: 'Utility & Power', jabatan: 'Teknisi Utility', role: 'TEKNISI' as UserRole },
  { seksi: 'Maintenance', jabatan: 'Staff / Supervisor', role: 'STAFF_SUPERVISOR' as UserRole },
  { seksi: 'Manager Maintenance', jabatan: 'Manager Maintenance', role: 'MGR_MAINTENANCE' as UserRole },
  { seksi: 'Purchasing', jabatan: 'Purchasing Staff', role: 'PURCHASING' as UserRole },
  { seksi: 'Management', jabatan: 'Plant Manager', role: 'PLANT_MANAGER' as UserRole },
  { seksi: 'Audit / SMP', jabatan: 'Auditor / Viewer', role: 'VIEWER' as UserRole },
];

export default function AddPersonnelModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const [namaKaryawan, setNamaKaryawan] = useState('');
  const [namaPanggilan, setNamaPanggilan] = useState('');
  const [nik, setNik] = useState('');
  const [seksiLine, setSeksiLine] = useState('Mekanik');
  const [jabatanRole, setJabatanRole] = useState('Teknisi Mekanik');
  const [roleAkses, setRoleAkses] = useState<UserRole>('TEKNISI');
  const [email, setEmail] = useState('');
  const [isFieldTechnician, setIsFieldTechnician] = useState(true);

  const [createLogin, setCreateLogin] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function handleSeksiChange(nextSeksi: string) {
    setSeksiLine(nextSeksi);
    const preset = SEKSI_PRESETS.find((p) => p.seksi === nextSeksi);
    if (preset) {
      setJabatanRole(preset.jabatan);
      setRoleAkses(preset.role);
      setIsFieldTechnician(isFieldRole(preset.role));
    }
  }

  function handleRoleChange(nextRole: UserRole) {
    setRoleAkses(nextRole);
    setIsFieldTechnician(isFieldRole(nextRole));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch('/api/master/teknisi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama_karyawan: namaKaryawan,
          nama_panggilan: namaPanggilan,
          nik,
          seksi_line: seksiLine,
          jabatan_role: jabatanRole,
          role_akses: roleAkses,
          departemen: getDefaultDepartmentForRole(roleAkses),
          email,
          is_field_technician: isFieldTechnician,
          create_login: createLogin,
          username: createLogin ? username : undefined,
          password: createLogin ? password : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setErr(d.error || 'Gagal menambahkan personel.');
        return;
      }
      onCreated(d.message || 'Personel berhasil ditambahkan.');
    } catch {
      setErr('Gagal menghubungi server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-lg space-y-3.5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Tambah Personel Baru</h2>
            <p className="text-xs text-slate-500">
              Khusus Admin Sistem · Data tersimpan langsung ke tabel master_teknisi
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Tutup
          </button>
        </div>

        {err && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {err}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
            Nama Lengkap *
            <input
              required
              type="text"
              value={namaKaryawan}
              onChange={(e) => setNamaKaryawan(e.target.value)}
              placeholder="Contoh: Budi Santoso"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Nama Panggilan * (Unik)
            <input
              required
              type="text"
              value={namaPanggilan}
              onChange={(e) => setNamaPanggilan(e.target.value)}
              placeholder="Contoh: Budi"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            NIK (Opsional)
            <input
              type="text"
              value={nik}
              onChange={(e) => setNik(e.target.value)}
              placeholder="Contoh: SMP0160"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Seksi / Bagian *
            <select
              value={seksiLine}
              onChange={(e) => handleSeksiChange(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-normal text-slate-900"
            >
              {SEKSI_PRESETS.map((p) => (
                <option key={p.seksi} value={p.seksi}>
                  {p.seksi}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Peran Akses Sistem *
            <select
              value={roleAkses}
              onChange={(e) => handleRoleChange(e.target.value as UserRole)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-normal text-slate-900"
            >
              {ALL_USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Jabatan / Role *
            <input
              required
              type="text"
              value={jabatanRole}
              onChange={(e) => setJabatanRole(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-900"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            Email (Opsional)
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@email.com"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-normal text-slate-900"
            />
          </label>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={isFieldTechnician}
            onChange={(e) => setIsFieldTechnician(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600"
          />
          <span>
            <strong>Tampilkan di Daftar Teknisi Lapangan (SPK &amp; PM)</strong>
            <span className="block text-[11px] text-slate-500">
              Centang untuk Teknisi &amp; Staff Maintenance. Kosongkan untuk Purchasing, Plant Manager, atau Viewer.
            </span>
          </span>
        </label>

        <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-sky-950">
            <input
              type="checkbox"
              checked={createLogin}
              onChange={(e) => setCreateLogin(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600"
            />
            <span>Langsung buat akun login aktif sekarang (opsional)</span>
          </label>

          {createLogin ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Username Login *
                <input
                  required
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: budi01"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-700">
                Password Awal * (Min. 6)
                <input
                  required
                  minLength={6}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min. 6 karakter"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal"
                />
              </label>
            </div>
          ) : (
            <p className="text-[11px] text-slate-600">
              Jika tidak dicentang, personel tersimpan berstatus <strong>BELUM_DAFTAR</strong> dan bisa mendaftar akun sendiri atau diaktifkan kemudian di menu Pengaturan.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? 'Menyimpan...' : 'Simpan Personel'}
          </button>
        </div>
      </form>
    </div>
  );
}
