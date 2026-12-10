'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_USER_ROLES,
  getRoleLabel,
  normalizeRole,
  type UserRole,
} from '@/lib/roles';

interface PendingRegRow {
  id_reg: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  username: string;
  created_at: string;
}

interface AdminUserRow {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string | null;
  seksi_line: string | null;
  departemen?: string | null;
  email?: string | null;
  is_field_technician?: boolean;
  is_system_admin?: boolean;
  aktif: boolean;
  username: string | null;
  role_akses: UserRole;
  status_akun: string;
}

interface AdminUsersPanelProps {
  currentUserId: number;
  onChanged?: () => void;
}

function statusBadgeCls(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'PENDING':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'NONAKTIF':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export default function AdminUsersPanel({
  currentUserId,
  onChanged,
}: AdminUsersPanelProps) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingRegs, setPendingRegs] = useState<PendingRegRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  const [regLinkMap, setRegLinkMap] = useState<Record<number, string>>({});
  const [regRoleMap, setRegRoleMap] = useState<Record<number, UserRole>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat daftar akun.' });
        return;
      }
      const nextRegs: PendingRegRow[] = d.pendingRegistrations || [];
      const nextUsers: AdminUserRow[] = (d.users || []).map((u: AdminUserRow) => ({
        ...u,
        role_akses: normalizeRole(u.role_akses),
        is_field_technician: u.is_field_technician !== false,
        is_system_admin: Boolean(u.is_system_admin),
      }));
      setPendingRegs(nextRegs);
      setUsers(nextUsers);

      const linkInit: Record<number, string> = {};
      const roleInit: Record<number, UserRole> = {};
      const availableMaster = nextUsers.filter(
        (u) => !u.username || u.status_akun !== 'ACTIVE'
      );
      for (const reg of nextRegs) {
        const match = availableMaster.find(
          (u) =>
            u.nama_panggilan.toLowerCase() === reg.nama_panggilan.toLowerCase() ||
            u.nama_karyawan.toLowerCase() === reg.nama_karyawan.toLowerCase()
        );
        linkInit[reg.id_reg] = match ? String(match.id_teknisi) : 'NEW';
        roleInit[reg.id_reg] = match ? normalizeRole(match.role_akses) : 'TEKNISI';
      }
      setRegLinkMap((prev) => ({ ...linkInit, ...prev }));
      setRegRoleMap((prev) => ({ ...roleInit, ...prev }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unlinkedMaster = useMemo(
    () => users.filter((u) => !u.username || u.status_akun !== 'ACTIVE'),
    [users]
  );

  const sysAdminCount = useMemo(
    () => users.filter((u) => u.is_system_admin && u.status_akun === 'ACTIVE').length,
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === 'SYS_ADMIN') {
        if (!u.is_system_admin) return false;
      } else if (roleFilter !== 'ALL' && normalizeRole(u.role_akses) !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        u.nama_karyawan.toLowerCase().includes(q) ||
        u.nama_panggilan.toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.departemen || '').toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  async function callAdminPatch(payload: Record<string, unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memperbarui akun.' });
        return;
      }
      setNotice({ type: 'ok', text: d.message || 'Perubahan akun tersimpan.' });
      await loadData();
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveReg(reg: PendingRegRow) {
    const linkId = regLinkMap[reg.id_reg] || 'NEW';
    const role = regRoleMap[reg.id_reg] || 'TEKNISI';
    await callAdminPatch({
      action: 'APPROVE_REG',
      id_reg: reg.id_reg,
      link_teknisi_id: linkId,
      role_akses: role,
    });
  }

  async function handleRejectReg(reg: PendingRegRow) {
    if (!window.confirm(`Tolak pengajuan akun "${reg.username}" (${reg.nama_karyawan})?`)) return;
    await callAdminPatch({ action: 'REJECT_REG', id_reg: reg.id_reg });
  }

  async function handleResetPassword(u: AdminUserRow) {
    const pwd = window.prompt(`Masukkan password baru untuk ${u.nama_karyawan} (min. 6 karakter):`);
    if (!pwd) return;
    if (pwd.length < 6) {
      setNotice({ type: 'err', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    await callAdminPatch({
      action: 'RESET_PASSWORD',
      id_teknisi: u.id_teknisi,
      new_password: pwd,
    });
  }

  async function handleToggleSysAdmin(u: AdminUserRow) {
    const nextVal = !u.is_system_admin;
    const msg = nextVal
      ? `Berikan hak ADMIN SISTEM kepada ${u.nama_karyawan}? Akun ini akan bisa menyetujui user, mengubah peran, dan mereset password.`
      : `Cabut hak ADMIN SISTEM dari ${u.nama_karyawan}?`;
    if (!window.confirm(msg)) return;
    await callAdminPatch({
      action: 'TOGGLE_SYS_ADMIN',
      id_teknisi: u.id_teknisi,
      is_system_admin: nextVal,
    });
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded px-2 py-0.5 font-bold hover:bg-black/5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Penjelasan 2 Lapis Hak Akses */}
      <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3.5 text-xs text-purple-950">
        <p className="font-bold">Struktur Hak Akses 2 Lapis (Alur Perusahaan vs Sistem)</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-purple-900">
          <li>
            <strong>Peran Alur Perusahaan (6 Peran):</strong> Menentukan tugas operasional (SPK, PM, Gudang, Check PP, Approve PP, Monitoring PO).
          </li>
          <li>
            <strong>Hak Admin Sistem (<span className="font-bold">ADMIN SISTEM</span> • aktif saat ini: {sysAdminCount}):</strong> Terpisah dari jabatan, khusus untuk kelola akun, persetujuan registrasi, reset password, dan penetapan peran.
          </li>
        </ul>
      </div>

      {/* Bagian 1: Persetujuan Pendaftaran Akun Baru */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Persetujuan Pendaftaran Akun Baru ({pendingRegs.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Hubungkan pendaftar ke profil master (misal Mulyadi / Tim Purchasing) lalu tetapkan peran alur perusahaan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Muat Ulang
          </button>
        </div>

        {pendingRegs.length === 0 ? (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            Tidak ada pendaftaran akun yang menunggu persetujuan.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {pendingRegs.map((reg) => (
              <div
                key={reg.id_reg}
                className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {reg.nama_karyawan} ({reg.nama_panggilan})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      ID Login: <strong>{reg.username}</strong> • {reg.jabatan_role} / {reg.seksi_line}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600">
                      Hubungkan ke Master Personel
                    </label>
                    <select
                      value={regLinkMap[reg.id_reg] || 'NEW'}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRegLinkMap((prev) => ({ ...prev, [reg.id_reg]: val }));
                        const matched = unlinkedMaster.find((u) => String(u.id_teknisi) === val);
                        if (matched) {
                          setRegRoleMap((prev) => ({
                            ...prev,
                            [reg.id_reg]: normalizeRole(matched.role_akses),
                          }));
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="NEW">+ Buat Personel Baru</option>
                      {unlinkedMaster.map((u) => (
                        <option key={u.id_teknisi} value={String(u.id_teknisi)}>
                          {u.nama_karyawan} ({u.nama_panggilan}) — {getRoleLabel(u.role_akses)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600">
                      Peran Alur Perusahaan (6 Level)
                    </label>
                    <select
                      value={regRoleMap[reg.id_reg] || 'TEKNISI'}
                      onChange={(e) =>
                        setRegRoleMap((prev) => ({
                          ...prev,
                          [reg.id_reg]: normalizeRole(e.target.value),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {ALL_USER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {getRoleLabel(r)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRejectReg(reg)}
                    className="rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-200 disabled:opacity-50"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveReg(reg)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Setujui &amp; Aktifkan
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bagian 2: Manajemen Akun & Penetapan Peran */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Daftar Pengguna, Peran Perusahaan &amp; Admin Sistem ({filteredUsers.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Klik lencana Lapangan / Non-Lapangan untuk menyaring siapa saja yang tampil di dropdown teknisi SPK/PM.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, username, email, atau departemen..."
            className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          >
            <option value="ALL">Semua Peran</option>
            <option value="SYS_ADMIN">Khusus Admin Sistem</option>
            {ALL_USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {getRoleLabel(r)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-500">Memuat daftar pengguna...</p>
        ) : (
          <div className="mt-3 space-y-2">
            {filteredUsers.map((u) => {
              const isSelf = u.id_teknisi === currentUserId;
              const currentRole = normalizeRole(u.role_akses);
              const isField = u.is_field_technician !== false;
              const isSysAdmin = Boolean(u.is_system_admin);
              return (
                <div
                  key={u.id_teknisi}
                  className={`rounded-xl border p-3 ${
                    isSysAdmin
                      ? 'border-purple-200 bg-purple-50/30'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900">
                          {u.nama_karyawan}
                        </span>
                        <span className="text-[11px] text-slate-500">({u.nama_panggilan})</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${statusBadgeCls(
                            u.status_akun
                          )}`}
                        >
                          {u.status_akun}
                        </span>
                        {isSysAdmin && (
                          <span className="rounded border border-purple-300 bg-purple-100 px-1.5 py-0.5 text-[10px] font-extrabold text-purple-900">
                            ADMIN SISTEM
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void callAdminPatch({
                              action: 'TOGGLE_FIELD',
                              id_teknisi: u.id_teknisi,
                              is_field_technician: !isField,
                            })
                          }
                          title="Klik untuk mengubah status tampil di dropdown teknisi SPK/PM"
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition hover:opacity-80 ${
                            isField
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isField ? 'Lapangan SPK/PM' : 'Non-Lapangan'}
                        </button>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Login: <strong>{u.username || 'Belum terdaftar'}</strong>
                        {u.email ? ` • ${u.email}` : ''} • Dept: <strong>{u.departemen || 'Maintenance'}</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`Ubah peran ${u.nama_karyawan}`}
                        disabled={busy || isSelf}
                        value={currentRole}
                        onChange={(e) =>
                          void callAdminPatch({
                            action: 'TOGGLE_ROLE',
                            id_teknisi: u.id_teknisi,
                            role_akses: e.target.value,
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 disabled:bg-slate-100 disabled:opacity-60"
                      >
                        {ALL_USER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {getRoleLabel(r)}
                          </option>
                        ))}
                      </select>

                      {u.status_akun === 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busy || isSelf}
                          onClick={() => void handleToggleSysAdmin(u)}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
                            isSysAdmin
                              ? 'border-purple-300 bg-purple-600 text-white hover:bg-purple-700'
                              : 'border-purple-200 bg-white text-purple-800 hover:bg-purple-50'
                          }`}
                        >
                          {isSysAdmin ? 'Admin: ON' : 'Admin: OFF'}
                        </button>
                      )}

                      {u.status_akun === 'PENDING' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void callAdminPatch({
                              action: 'APPROVE',
                              id_teknisi: u.id_teknisi,
                              role_akses: currentRole,
                            })
                          }
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          Setujui
                        </button>
                      )}

                      {u.username && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResetPassword(u)}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Reset PW
                        </button>
                      )}

                      {!isSelf && u.status_akun === 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void callAdminPatch({
                              action: 'DEACTIVATE',
                              id_teknisi: u.id_teknisi,
                            })
                          }
                          className="rounded-lg bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-200"
                        >
                          Nonaktifkan
                        </button>
                      )}

                      {!isSelf && u.status_akun === 'NONAKTIF' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void callAdminPatch({
                              action: 'ACTIVATE',
                              id_teknisi: u.id_teknisi,
                            })
                          }
                          className="rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-200"
                        >
                          Aktifkan
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
