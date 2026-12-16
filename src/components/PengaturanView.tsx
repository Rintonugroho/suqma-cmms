'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { getRoleLabel } from '@/lib/roles';
import SignatureSettingsCard from '@/components/SignatureSettingsCard';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

interface PushDeviceRow {
  id_teknisi: number;
  nama_panggilan: string | null;
  role_akses: string | null;
  platform: string;
  token_suffix: string;
  updated_at: string;
}

const cardCls = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm';

async function compressAvatarFile(file: File): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      el.src = bitmapUrl;
    });
    const size = 200;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia di browser ini.');

    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export default function PengaturanView({
  isAdmin,
  userName,
  userRole,
  userAvatarUrl,
  onAvatarUpdated,
  adminUsersSlot,
}: {
  isAdmin: boolean;
  userName: string;
  userRole: string;
  userAvatarUrl?: string | null;
  onAvatarUpdated?: (nextUrl: string | null) => void;
  adminUsersSlot?: ReactNode;
}) {
  const { theme, setTheme, lang, setLang, tr } = useAppPreferences();
  const [devices, setDevices] = useState<PushDeviceRow[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);

  // Form Ganti Password Mandiri (tersedia untuk semua user)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleSelectAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAvatarMsg({ type: 'err', text: tr('Pilih file gambar (JPG, PNG, atau WebP).', 'Please select an image file (JPG, PNG, or WebP).') });
      return;
    }
    setAvatarBusy(true);
    setAvatarMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      const res = await fetch('/api/auth/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar_url: compressed }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) {
        setAvatarMsg({ type: 'err', text: d.error || tr('Gagal mengunggah foto profil.', 'Failed to upload profile photo.') });
      } else {
        onAvatarUpdated?.(d.avatar_url || compressed);
        setAvatarMsg({ type: 'ok', text: tr('Foto profil berhasil diperbarui.', 'Profile photo updated successfully.') });
      }
    } catch (err: unknown) {
      setAvatarMsg({
        type: 'err',
        text: err instanceof Error ? err.message : tr('Gagal memproses foto.', 'Failed to process image.'),
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    setAvatarBusy(true);
    setAvatarMsg(null);
    try {
      const res = await fetch('/api/auth/avatar', { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok || !d.success) {
        setAvatarMsg({ type: 'err', text: d.error || tr('Gagal menghapus foto profil.', 'Failed to remove profile photo.') });
      } else {
        onAvatarUpdated?.(null);
        setAvatarMsg({ type: 'ok', text: tr('Foto profil dihapus.', 'Profile photo removed.') });
      }
    } catch {
      setAvatarMsg({ type: 'err', text: tr('Terjadi gangguan jaringan.', 'Network error occurred.') });
    } finally {
      setAvatarBusy(false);
    }
  }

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

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 6) {
      setPwdMsg({ type: 'err', text: tr('Password baru minimal 6 karakter.', 'New password must be at least 6 characters.') });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: 'err', text: tr('Konfirmasi password baru tidak sama.', 'New password confirmation does not match.') });
      return;
    }

    setPwdBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) {
        setPwdMsg({ type: 'err', text: d.error || tr('Gagal memperbarui password.', 'Failed to update password.') });
      } else {
        setPwdMsg({
          type: 'ok',
          text: tr('Password akun Anda berhasil diperbarui.', 'Your account password has been updated.'),
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch {
      setPwdMsg({ type: 'err', text: tr('Terjadi gangguan jaringan.', 'Network error occurred.') });
    } finally {
      setPwdBusy(false);
    }
  }

  return (
    <section className="space-y-4 overflow-x-clip">
      <div className={cardCls}>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            {userAvatarUrl ? (
              <img
                src={userAvatarUrl}
                alt={userName}
                className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-sky-500/40"
              />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xl font-extrabold text-white shadow-sm">
                {(userName || 'U').trim().slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-slate-900 sm:text-xl">
                {tr('Pengaturan Sistem & Akun', 'System & Account Settings')}
              </h1>
              <p className="text-xs text-slate-500">
                <span className="font-semibold text-slate-700">{userName}</span> ({getRoleLabel(userRole)})
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {tr('Foto otomatis dipotong persegi & dikompresi ringan.', 'Photo is automatically square-cropped & compressed.')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sky-700 ${
                avatarBusy ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <span>📁</span>
              <span>
                {avatarBusy
                  ? tr('Mengunggah…', 'Uploading…')
                  : tr('Upload dari File', 'Upload File')}
              </span>
              <input
                type="file"
                accept="image/*"
                disabled={avatarBusy}
                onChange={(e) => void handleSelectAvatar(e)}
                className="hidden"
              />
            </label>

            <label
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 shadow-xs transition hover:bg-sky-100 ${
                avatarBusy ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <span>📷</span>
              <span>{tr('Ambil dari Kamera', 'Take Photo')}</span>
              <input
                type="file"
                accept="image/*"
                capture="user"
                disabled={avatarBusy}
                onChange={(e) => void handleSelectAvatar(e)}
                className="hidden"
              />
            </label>

            {userAvatarUrl && (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void handleRemoveAvatar()}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {tr('Hapus Foto', 'Remove')}
              </button>
            )}
          </div>
        </div>

        {avatarMsg && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs font-semibold ${
              avatarMsg.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {avatarMsg.text}
          </div>
        )}
      </div>

      <SignatureSettingsCard userName={userName} userRole={userRole} />

      {/* PREFERENSI TAMPILAN (LIGHT/DARK) & BAHASA (ID/EN) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={cardCls}>
          <h2 className="text-sm font-extrabold text-slate-900">
            {tr('Tampilan & Bahasa', 'Appearance & Language')}
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {tr(
              'Preferensi disimpan otomatis pada perangkat browser maupun APK Android Anda.',
              'Preferences are saved automatically on your browser and Android APK.'
            )}
          </p>

          <div className="mt-3 space-y-3">
            <div>
              <p className="mb-1.5 text-xs font-bold text-slate-700">{tr('Tema Layar', 'Theme Mode')}</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                    theme === 'light'
                      ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>☀️</span>
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                    theme === 'dark'
                      ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>🌙</span>
                  <span>Dark Mode</span>
                </button>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold text-slate-700">{tr('Bahasa Antarmuka', 'Interface Language')}</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLang('id')}
                  className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                    lang === 'id'
                      ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  🇮🇩 Bahasa Indonesia
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                    lang === 'en'
                      ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  🇬🇧 English
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* KEAMANAN AKUN: GANTI PASSWORD MANDIRI */}
        <form onSubmit={handleChangePassword} className={cardCls}>
          <h2 className="text-sm font-extrabold text-slate-900">
            {tr('Keamanan Akun — Ganti Password', 'Account Security — Change Password')}
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {tr(
              'Ubah password akun Anda secara mandiri. Password baru langsung aktif setelah disimpan.',
              'Update your own password anytime. Your new password takes effect immediately.'
            )}
          </p>

          {pwdMsg && (
            <div
              className={`mt-3 rounded-lg border px-3 py-2 text-xs font-semibold ${
                pwdMsg.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {pwdMsg.text}
            </div>
          )}

          <div className="mt-3 space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                {tr('Password Saat Ini', 'Current Password')}
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {tr('Password Baru (min. 6 karakter)', 'New Password (min. 6 chars)')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  {tr('Konfirmasi Password Baru', 'Confirm New Password')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={pwdBusy}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-400"
              >
                {pwdBusy
                  ? tr('Menyimpan…', 'Saving…')
                  : tr('Simpan Password Baru', 'Save New Password')}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* PANEL ADMIN SISTEM (APPROVE/REJECT RESET PASSWORD, REGISTRASI & PERAN) */}
      {adminUsersSlot}

      {/* STATUS PERANGKAT PUSH NOTIFICATION */}
      <div className={cardCls}>
        <h2 className="text-sm font-extrabold text-slate-900">
          {tr(
            `Status Registrasi Perangkat Push Notification (${devices.length})`,
            `Registered Push Notification Devices (${devices.length})`
          )}
        </h2>
        <p className="text-xs text-slate-500">
          {tr('Sumber: tabel', 'Source: table')}{' '}
          <code className="rounded bg-slate-100 px-1">device_push_tokens</code> (Android APK &amp; SPK badge)
        </p>
        {loadingDevices ? (
          <p className="mt-3 text-xs text-slate-500">{tr('Memuat daftar perangkat…', 'Loading devices…')}</p>
        ) : !devices.length ? (
          <p className="mt-3 text-xs text-slate-500">
            {tr(
              'Belum ada perangkat Android yang terdaftar untuk akun ini.',
              'No Android devices registered for this account yet.'
            )}
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {devices.map((d, i) => (
              <div key={`${d.id_teknisi}-${d.token_suffix}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div>
                  <p className="font-bold text-slate-900">
                    {d.nama_panggilan || `User #${d.id_teknisi}`} ({getRoleLabel(d.role_akses || 'TEKNISI')})
                  </p>
                  <p className="text-slate-500">Platform: {d.platform} · Token: …{d.token_suffix}</p>
                </div>
                <span className="rounded bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800">
                  {tr('Aktif', 'Active')} · {new Date(d.updated_at).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {isAdmin && (
        <div className={cardCls}>
          <h2 className="text-sm font-extrabold text-slate-900">
            {tr('Konfigurasi Operasional Pabrik', 'Plant Operational Rules')}
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs text-slate-700 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="font-bold text-slate-900">{tr('Hari Produksi & Shift', 'Production Day & Shifts')}</p>
              <p className="mt-0.5 text-slate-600">
                {tr(
                  'Hari produksi mulai 08.00 WIB (Shift 1: 08–16, Shift 2: 16–00, Shift 3: 00–08) dengan basis kapasitas 24 jam/mesin.',
                  'Production day starts at 08:00 WIB (Shift 1: 08–16, Shift 2: 16–00, Shift 3: 00–08) on a 24h/machine basis.'
                )}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="font-bold text-slate-900">{tr('Kebijakan Reset Password', 'Password Reset Policy')}</p>
              <p className="mt-0.5 text-slate-600">
                {tr(
                  'User menetapkan password baru secara mandiri dari halaman Login (Lupa Password) atau Pengaturan; Admin Sistem hanya melakukan Approve atau Reject.',
                  'Users set new passwords directly via Forgot Password or Settings; System Admins only Approve or Reject.'
                )}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
