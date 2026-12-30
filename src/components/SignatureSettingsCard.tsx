'use client';

import { useEffect, useState } from 'react';
import { getRoleLabel } from '@/lib/roles';
import { processSignatureFile } from '@/lib/signature';

interface ManagedSignatureUser {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: string;
  jabatan_role: string;
  signature_url: string | null;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

export default function SignatureSettingsCard({
  userName,
  userRole,
}: {
  userName: string;
  userRole: string;
}) {
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [canManageOthers, setCanManageOthers] = useState(false);
  const [managedUsers, setManagedUsers] = useState<ManagedSignatureUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busySelf, setBusySelf] = useState(false);
  const [busyOther, setBusyOther] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  function applySignatureData(d: {
    signature_url?: string | null;
    canManageOthers?: boolean;
    users?: ManagedSignatureUser[];
  }) {
    setSignatureUrl(d.signature_url || null);
    setCanManageOthers(Boolean(d.canManageOthers));
    const list: ManagedSignatureUser[] = Array.isArray(d.users) ? d.users : [];
    setManagedUsers(list);
    if (list.length > 0) {
      setSelectedUserId((prev) => {
        if (prev && list.some((u) => String(u.id_teknisi) === prev)) return prev;
        const pm = list.find(
          (u) =>
            u.role_akses.toUpperCase() === 'PLANT_MANAGER' ||
            u.nama_karyawan.toLowerCase().includes('mulyadi')
        );
        return String((pm || list[0]).id_teknisi);
      });
    }
  }

  async function loadSignatures() {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/signature', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) return;
      applySignatureData(d);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch('/api/auth/signature', { cache: 'no-store' })
      .then(async (res) => ({ ok: res.ok, d: await res.json() }))
      .then(({ ok, d }) => {
        if (!active || !ok) return;
        applySignatureData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function uploadSignature(file: File | undefined, targetId?: number) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMsg({ type: 'err', text: 'Pilih file gambar PNG, JPG, atau WebP.' });
      return;
    }

    const isOther = typeof targetId === 'number';
    if (isOther) setBusyOther(true);
    else setBusySelf(true);
    setMsg(null);

    try {
      const processed = await processSignatureFile(file, { removeWhiteBg });
      const res = await fetch('/api/auth/signature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signature_url: processed,
          ...(isOther ? { target_id_teknisi: targetId } : {}),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: d.error || 'Gagal menyimpan tanda tangan digital.' });
        return;
      }
      setMsg({ type: 'ok', text: d.message || 'Tanda tangan digital berhasil disimpan.' });
      await loadSignatures();
    } catch (err: unknown) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses gambar tanda tangan.',
      });
    } finally {
      if (isOther) setBusyOther(false);
      else setBusySelf(false);
    }
  }

  async function removeSignature(targetId?: number) {
    const isOther = typeof targetId === 'number';
    if (isOther) setBusyOther(true);
    else setBusySelf(true);
    setMsg(null);

    try {
      const qs = isOther ? `?target_id_teknisi=${targetId}` : '';
      const res = await fetch(`/api/auth/signature${qs}`, { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: d.error || 'Gagal menghapus tanda tangan digital.' });
        return;
      }
      setMsg({ type: 'ok', text: d.message || 'Tanda tangan digital dihapus.' });
      await loadSignatures();
    } catch {
      setMsg({ type: 'err', text: 'Terjadi gangguan jaringan saat menghapus tanda tangan.' });
    } finally {
      if (isOther) setBusyOther(false);
      else setBusySelf(false);
    }
  }

  const selectedUser = managedUsers.find((u) => String(u.id_teknisi) === selectedUserId) || null;

  return (
    <div className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">Tanda Tangan Digital (Approval)</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Digunakan otomatis pada dokumen cetak yang disetujui secara digital (Purchase Request / PP, Jadwal Shift, dan PO).
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
          <input
            type="checkbox"
            checked={removeWhiteBg}
            onChange={(e) => setRemoveWhiteBg(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          <span>Auto hapus latar putih (PNG transparan)</span>
        </label>
      </div>

      {/* Bagian 1: Tanda Tangan Akun Aktif */}
      <div className="mt-4 flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-center">
        <div className="flex h-24 w-full shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-2 sm:w-56">
          {loading ? (
            <span className="text-xs text-slate-400">Memuat…</span>
          ) : signatureUrl ? (
            <img
              src={signatureUrl}
              alt={`Tanda tangan ${userName}`}
              className="max-h-16 max-w-full object-contain"
            />
          ) : (
            <span className="text-center text-[11px] text-slate-400">
              Belum ada tanda tangan
            </span>
          )}
          <div className="mt-1 w-4/5 border-t border-slate-300 pt-0.5 text-center text-[10px] font-semibold text-slate-600 truncate">
            {userName}
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="text-xs font-bold text-slate-800">
              Tanda Tangan Saya — {userName}
            </p>
            <p className="text-[11px] text-slate-500">
              Peran: {getRoleLabel(userRole)} · Unggah file PNG/JPG (latar putih akan dibersihkan otomatis).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-700 ${
                busySelf ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <span>📁</span>
              <span>{busySelf ? 'Memproses…' : signatureUrl ? 'Ganti File TTD' : 'Upload File TTD'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={busySelf}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void uploadSignature(f);
                }}
                className="hidden"
              />
            </label>

            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 shadow-xs transition hover:bg-sky-100 ${
                busySelf ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <span>📷</span>
              <span>Foto TTD di Kertas</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={busySelf}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void uploadSignature(f);
                }}
                className="hidden"
              />
            </label>

            {signatureUrl && (
              <button
                type="button"
                disabled={busySelf}
                onClick={() => void removeSignature()}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                Hapus TTD
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bagian 2: Kelola Tanda Tangan Approver Lain (Khusus Manager Maintenance / Plant Manager / Admin) */}
      {canManageOthers && managedUsers.length > 0 && (
        <div className="mt-4 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-indigo-950">
                Kelola Tanda Tangan Approver / User Lain (Admin)
              </p>
              <p className="text-[11px] text-indigo-800/80">
                Bantu unggah tanda tangan untuk Plant Manager (Mulyadi), Manager Maintenance, atau Staff/Supervisor.
              </p>
            </div>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
              {managedUsers.filter((u) => Boolean(u.signature_url)).length} / {managedUsers.length} terpasang
            </span>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 space-y-2">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                {managedUsers.map((u) => (
                  <option key={u.id_teknisi} value={String(u.id_teknisi)}>
                    {u.nama_karyawan} ({getRoleLabel(u.role_akses)}) {u.signature_url ? '✓ Ada TTD' : '— Belum ada'}
                  </option>
                ))}
              </select>

              {selectedUser && (
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 ${
                      busyOther ? 'pointer-events-none opacity-60' : ''
                    }`}
                  >
                    <span>📁</span>
                    <span>
                      {busyOther
                        ? 'Menyimpan…'
                        : selectedUser.signature_url
                          ? `Ganti TTD ${selectedUser.nama_panggilan}`
                          : `Upload TTD ${selectedUser.nama_panggilan}`}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={busyOther}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void uploadSignature(f, selectedUser.id_teknisi);
                      }}
                      className="hidden"
                    />
                  </label>

                  {selectedUser.signature_url && (
                    <button
                      type="button"
                      disabled={busyOther}
                      onClick={() => void removeSignature(selectedUser.id_teknisi)}
                      className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      Hapus TTD
                    </button>
                  )}
                </div>
              )}
            </div>

            {selectedUser && (
              <div className="flex h-20 w-full shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-indigo-200 bg-white p-2 sm:w-52">
                {selectedUser.signature_url ? (
                  <img
                    src={selectedUser.signature_url}
                    alt={`Tanda tangan ${selectedUser.nama_karyawan}`}
                    className="max-h-12 max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400">Belum diunggah</span>
                )}
                <div className="mt-1 w-4/5 border-t border-slate-200 pt-0.5 text-center text-[10px] font-semibold text-slate-600 truncate">
                  {selectedUser.nama_karyawan}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {msg && (
        <p
          className={`mt-3 rounded-lg border px-3 py-2 text-xs font-semibold ${
            msg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
