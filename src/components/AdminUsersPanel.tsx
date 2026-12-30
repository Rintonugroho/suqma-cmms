'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ALL_USER_ROLES,
  getRoleLabel,
  normalizeRole,
  type UserRole,
} from '@/lib/roles';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

interface PendingRegRow {
  id_reg: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  username: string;
  created_at: string;
}

interface PendingResetRow {
  id_reset: number;
  id_teknisi: number;
  username: string;
  reason: string | null;
  requested_at: string;
  nama_karyawan: string;
  nama_panggilan: string;
  departemen: string;
  role_akses: string;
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

function fmtWib(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminUsersPanel({
  currentUserId,
  onChanged,
}: AdminUsersPanelProps) {
  const { tr } = useAppPreferences();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingRegs, setPendingRegs] = useState<PendingRegRow[]>([]);
  const [pendingResets, setPendingResets] = useState<PendingResetRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  const [regLinkMap, setRegLinkMap] = useState<Record<number, string>>({});
  const [regRoleMap, setRegRoleMap] = useState<Record<number, UserRole>>({});

  function applyUsersData(d: {
    pendingRegistrations?: PendingRegRow[];
    pendingPasswordResets?: PendingResetRow[];
    users?: AdminUserRow[];
  }) {
    const nextRegs: PendingRegRow[] = d.pendingRegistrations || [];
    const nextResets: PendingResetRow[] = d.pendingPasswordResets || [];
    const nextUsers: AdminUserRow[] = (d.users || []).map((u: AdminUserRow) => ({
      ...u,
      role_akses: normalizeRole(u.role_akses),
      is_field_technician: u.is_field_technician !== false,
      is_system_admin: Boolean(u.is_system_admin),
    }));
    setPendingRegs(nextRegs);
    setPendingResets(nextResets);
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
  }

  async function loadData() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) {
        setNotice({ type: 'err', text: d.error || 'Gagal memuat daftar akun.' });
        return;
      }
      applyUsersData(d);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch('/api/admin/users', { cache: 'no-store' })
      .then(async (res) => ({ ok: res.ok, d: await res.json() }))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok) {
          setNotice({ type: 'err', text: d.error || 'Gagal memuat daftar akun.' });
          return;
        }
        applyUsersData(d);
      })
      .catch(() => {
        if (active) setNotice({ type: 'err', text: 'Gagal memuat daftar akun.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
    if (!window.confirm(tr(`Tolak pengajuan akun "${reg.username}" (${reg.nama_karyawan})?`, `Reject account registration for "${reg.username}" (${reg.nama_karyawan})?`))) return;
    await callAdminPatch({ action: 'REJECT_REG', id_reg: reg.id_reg });
  }

  async function handleApproveReset(reqRow: PendingResetRow) {
    if (
      !window.confirm(
        tr(
          `Setujui aktivasi password baru untuk ${reqRow.nama_karyawan} (${reqRow.username})?`,
          `Approve new password activation for ${reqRow.nama_karyawan} (${reqRow.username})?`
        )
      )
    ) {
      return;
    }
    await callAdminPatch({ action: 'APPROVE_RESET', id_reset: reqRow.id_reset });
  }

  async function handleRejectReset(reqRow: PendingResetRow) {
    if (
      !window.confirm(
        tr(
          `Tolak permintaan reset password dari ${reqRow.nama_karyawan} (${reqRow.username})? Password lama tetap berlaku.`,
          `Reject password reset request from ${reqRow.nama_karyawan} (${reqRow.username})? Current password remains active.`
        )
      )
    ) {
      return;
    }
    await callAdminPatch({ action: 'REJECT_RESET', id_reset: reqRow.id_reset });
  }

  async function handleToggleSysAdmin(u: AdminUserRow) {
    const nextVal = !u.is_system_admin;
    const msg = nextVal
      ? tr(
          `Berikan hak ADMIN SISTEM kepada ${u.nama_karyawan}? Akun ini akan bisa menyetujui/menolak user & reset password serta mengubah peran.`,
          `Grant SYSTEM ADMIN privileges to ${u.nama_karyawan}?`
        )
      : tr(
          `Cabut hak ADMIN SISTEM dari ${u.nama_karyawan}?`,
          `Revoke SYSTEM ADMIN privileges from ${u.nama_karyawan}?`
        );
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

      {/* Bagian 0: Persetujuan Reset Password Mandiri User (Approve / Reject Only) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                {tr(
                  `Persetujuan Reset Password User (${pendingResets.length})`,
                  `User Password Reset Approvals (${pendingResets.length})`
                )}
              </h2>
              {pendingResets.length > 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  {pendingResets.length} {tr('Menunggu', 'Pending')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {tr(
                'User mengatur password barunya sendiri dari layar Login (Lupa Password). Admin cukup Approve atau Reject tanpa pernah mengetahui password user.',
                'Users set their own new password from the Login screen (Forgot Password). Admins simply Approve or Reject without ever seeing the password.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {tr('Muat Ulang', 'Refresh')}
          </button>
        </div>

        {pendingResets.length === 0 ? (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            {tr(
              'Tidak ada permintaan reset password yang menunggu persetujuan.',
              'No pending password reset requests.'
            )}
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {pendingResets.map((req) => (
              <div
                key={req.id_reset}
                className="flex flex-col justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    {req.nama_karyawan} ({req.nama_panggilan})
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Username: <strong>{req.username}</strong> · {getRoleLabel(req.role_akses)} · {req.departemen}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tr('Diajukan:', 'Requested:')} {fmtWib(req.requested_at)} WIB
                    {req.reason ? ` · ${tr('Catatan:', 'Note:')} "${req.reason}"` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRejectReset(req)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    {tr('Reject (Tolak)', 'Reject')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveReset(req)}
                    className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {tr('Approve (Setujui)', 'Approve')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Penjelasan 2 Lapis Hak Akses */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs text-indigo-950">
        <p className="font-bold">
          {tr('Struktur Hak Akses 2 Lapis (Alur Perusahaan vs Sistem)', 'Two-Layer Access Control (Operations vs System Admin)')}
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-indigo-900">
          <li>
            <strong>{tr('Peran Alur Perusahaan (6 Peran):', 'Operational Roles (6 Levels):')}</strong>{' '}
            {tr(
              'Menentukan tugas operasional (SPK, PM, Gudang, Check PP, Approve PP, Proses Purchasing).',
              'Controls daily operations (Work Orders, PM, Inventory, PR Check/Approve, Purchasing Process).'
            )}
          </li>
          <li>
            <strong>
              {tr('Hak Admin Sistem', 'System Admin')} (ADMIN SISTEM · {tr('aktif:', 'active:')} {sysAdminCount}):
            </strong>{' '}
            {tr(
              'Khusus kelola akun, Approve/Reject registrasi & permintaan reset password user, serta penetapan peran.',
              'Dedicated to user management, Approving/Rejecting registrations & password resets, and role assignment.'
            )}
          </li>
        </ul>
      </div>

      {/* Bagian 1: Persetujuan Pendaftaran Akun Baru */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {tr(
                `Persetujuan Pendaftaran Akun Baru (${pendingRegs.length})`,
                `New Account Registration Approvals (${pendingRegs.length})`
              )}
            </h2>
            <p className="text-[11px] text-slate-500">
              {tr(
                'Hubungkan pendaftar ke profil master lalu tetapkan peran alur perusahaan.',
                'Link registrant to a master profile and assign their operational role.'
              )}
            </p>
          </div>
        </div>

        {pendingRegs.length === 0 ? (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
            {tr(
              'Tidak ada pendaftaran akun yang menunggu persetujuan.',
              'No pending account registrations.'
            )}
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
                      {tr('Hubungkan ke Master Personel', 'Link to Master Personnel')}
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
                      <option value="NEW">{tr('+ Buat Personel Baru', '+ Create New Personnel')}</option>
                      {unlinkedMaster.map((u) => (
                        <option key={u.id_teknisi} value={String(u.id_teknisi)}>
                          {u.nama_karyawan} ({u.nama_panggilan}) — {getRoleLabel(u.role_akses)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600">
                      {tr('Peran Alur Perusahaan (6 Level)', 'Operational Role (6 Levels)')}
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
                    {tr('Tolak', 'Reject')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveReg(reg)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {tr('Setujui & Aktifkan', 'Approve & Activate')}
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
              {tr(
                `Daftar Pengguna, Peran Perusahaan & Admin Sistem (${filteredUsers.length})`,
                `Users, Operational Roles & System Admins (${filteredUsers.length})`
              )}
            </h2>
            <p className="text-[11px] text-slate-500">
              {tr(
                'Klik lencana Lapangan / Non-Lapangan untuk menyaring siapa saja yang tampil di dropdown teknisi SPK/PM.',
                'Click Field / Non-Field badge to control who appears in SPK/PM technician dropdowns.'
              )}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(
              'Cari nama, username, email, atau departemen...',
              'Search name, username, email, or department...'
            )}
            className="min-w-48 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="ALL">{tr('Semua Peran', 'All Roles')}</option>
            <option value="SYS_ADMIN">{tr('Khusus Admin Sistem', 'System Admin Only')}</option>
            {ALL_USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {getRoleLabel(r)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-500">
            {tr('Memuat daftar pengguna...', 'Loading user list...')}
          </p>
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
                      ? 'border-indigo-200 bg-indigo-50/40'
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
                          <span className="rounded border border-indigo-300 bg-indigo-100 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-900">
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
                          title={tr(
                            'Klik untuk mengubah status tampil di dropdown teknisi SPK/PM',
                            'Click to toggle visibility in SPK/PM technician dropdowns'
                          )}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition hover:opacity-80 ${
                            isField
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isField ? tr('Lapangan SPK/PM', 'Field SPK/PM') : tr('Non-Lapangan', 'Non-Field')}
                        </button>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Login: <strong>{u.username || tr('Belum terdaftar', 'Unregistered')}</strong>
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
                              ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700'
                              : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50'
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
                          {tr('Setujui', 'Approve')}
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
                          {tr('Nonaktifkan', 'Deactivate')}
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
                          {tr('Aktifkan', 'Activate')}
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
