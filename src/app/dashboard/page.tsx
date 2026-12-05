'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';

interface SpkItem {
  id_spk: number;
  no_spk: number;
  departemen: string;
  shift: string;
  tanggal: string;
  jam_kejadian: string;
  requester: string;
  equipment: string;
  sub_equipment: string;
  kondisi_mesin_saat_lapor: string;
  masalah: string;
  teknisi: string | null;
  action: string | null;
  sparepart_dipakai: string | null;
  status: string;
  jenis_spk?: string;
  total_downtime_menit?: number;
}

interface PmItem {
  id_jadwal: number;
  week_no: string;
  date: string;
  kode_equipment: string;
  equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  durasi_menit: number;
  responsible_party: string;
  comment: string | null;
  status: string;
  metode_pemeriksaan: string | null;
  kriteria_standar: string | null;
}

export default function DashboardPage() {
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState<'SPK' | 'PM'>('SPK');

  const [teknisiList, setTeknisiList] = useState<{ nama_panggilan: string }[]>([]);
  const [spkList, setSpkList] = useState<SpkItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editingSpk, setEditingSpk] = useState<SpkItem | null>(null);

  const [formTeknisiList, setFormTeknisiList] = useState<string[]>([]);
  const [formStatus, setFormStatus] = useState('IN PROGRESS');
  const [formAction, setFormAction] = useState('');
  const [formPart, setFormPart] = useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');

  const [pmDate, setPmDate] = useState('2027-01-04');
  const [pmPic, setPmPic] = useState('ALL');
  const [pmFreq, setPmFreq] = useState('NON_HARIAN');
  const [pmList, setPmList] = useState<PmItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadMaster = useCallback(async () => {
    const res = await fetch('/api/master');
    const d = await res.json();
    setTeknisiList(d.teknisi || []);
  }, []);

  const loadSpk = useCallback(async () => {
    setLoadingData(true);
    const res = await fetch(`/api/spk?status=${statusFilter}`);
    const d = await res.json();
    setSpkList(d.data || []);
    setLoadingData(false);
  }, [statusFilter]);

  const loadPm = useCallback(async () => {
    setLoadingData(true);
    const res = await fetch(`/api/pm?date=${pmDate}&pic=${encodeURIComponent(pmPic)}&freq=${pmFreq}`);
    const d = await res.json();
    setPmList(d.data || []);
    setLoadingData(false);
  }, [pmDate, pmPic, pmFreq]);

  useEffect(() => {
    if (unlocked) {
      loadMaster();
      loadSpk();
    }
  }, [unlocked, loadMaster, loadSpk]);

  useEffect(() => {
    if (unlocked && tab === 'PM') {
      loadPm();
    }
  }, [unlocked, tab, loadPm]);

  function openEditSpk(item: SpkItem) {
    const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    const existingTeknisi = item.teknisi
      ? item.teknisi
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
      : [];
    setEditingSpk(item);
    setFormTeknisiList(existingTeknisi);
    setFormStatus(item.status === 'OPEN' ? 'IN PROGRESS' : item.status);
    setFormAction(item.action || '');
    setFormPart(item.sparepart_dipakai || '');
    setFormStart(nowLocal);
    setFormEnd(nowLocal);
  }

  function toggleTeknisi(nama: string) {
    setFormTeknisiList((prev) =>
      prev.includes(nama) ? prev.filter((item) => item !== nama) : [...prev, nama]
    );
  }

  async function saveSpkUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSpk) return;
    if (formTeknisiList.length === 0) {
      alert('Pilih minimal 1 teknisi pelaksana.');
      return;
    }

    const res = await fetch(`/api/spk/${editingSpk.id_spk}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin,
        teknisi: formTeknisiList.join(', '),
        status: formStatus,
        action: formAction,
        sparepart_dipakai: formPart,
        start_perbaikan: formStart,
        selesai_perbaikan: formStatus === 'CLOSED' ? formEnd : null,
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(`SPK #${editingSpk.no_spk} berhasil diperbarui (${formStatus}).`);
      setEditingSpk(null);
      loadSpk();
    } else {
      alert(d.error || 'Gagal update SPK');
    }
  }

  async function handlePmCheck(item: PmItem, hasil: 'OK' | 'NG') {
    const catatan =
      hasil === 'NG'
        ? prompt(`Temuan NG pada ${item.equipment} (${item.kode_task}):`, 'Abnormal / perlu perbaikan')
        : 'Normal / OK';
    if (hasil === 'NG' && !catatan) return;

    const buatSpk =
      hasil === 'NG'
        ? confirm('Terbitkan SPK Corrective tindak lanjut otomatis dari temuan NG ini?')
        : false;

    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin,
        id_jadwal: item.id_jadwal,
        hasil,
        comment: catatan,
        teknisi: item.responsible_party,
        create_spk_ng: buatSpk,
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(
        d.escalatedNoSpk
          ? `PM ${item.kode_task} ditandai NG & SPK #${d.escalatedNoSpk} otomatis terbit!`
          : `Checklist ${item.kode_task} disimpan (${hasil}).`
      );
      loadPm();
      if (d.escalatedNoSpk) loadSpk();
    } else {
      alert(d.error || 'Gagal menyimpan checklist PM');
    }
  }

  async function triggerGeneratePmH3() {
    const res = await fetch(`/api/cron/generate-pm-spk?pin=${encodeURIComponent(pin)}&date=${pmDate}`);
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(`Generator PM H-3 selesai: ${d.spk_pm_terbit} paket SPK PM diterbitkan untuk jadwal ${pmDate}.`);
      loadSpk();
    } else {
      alert(d.error || 'Gagal generate SPK PM');
    }
  }

  if (!unlocked) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 p-4 text-white">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.trim()) setUnlocked(true);
          }}
          className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-800 p-6 shadow-xl"
        >
          <h1 className="text-lg font-bold">PORTAL MAINTENANCE</h1>
          <p className="mt-1 text-xs text-slate-300">Masukkan PIN Tim Maintenance untuk mengelola SPK &amp; PM</p>
          <input
            type="password"
            required
            placeholder="PIN (default: 2027)"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="mt-4 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-sm text-white"
          />
          <button
            type="submit"
            className="mt-4 w-full rounded-lg bg-sky-600 py-2.5 text-sm font-bold hover:bg-sky-500"
          >
            MASUK DASHBOARD
          </button>
          <Link href="/" className="mt-3 block text-center text-xs text-slate-400 hover:underline">
            &larr; Kembali ke Form SPK
          </Link>
        </form>
      </main>
    );
  }

  const openCount = spkList.filter((s) => s.status === 'OPEN').length;
  const progCount = spkList.filter((s) => s.status === 'IN PROGRESS').length;
  const closedCount = spkList.filter((s) => s.status === 'CLOSED').length;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-slate-900 px-4 py-4 text-white shadow">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold sm:text-lg">SUQMA CMMS — MAINTENANCE CONTROL</h1>
            <p className="text-xs text-slate-400">PT Summa Makmur Persada</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setTab('SPK')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === 'SPK' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              WORK ORDER (SPK)
            </button>
            <button
              onClick={() => setTab('PM')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === 'PM' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              JADWAL PM (2027–2032)
            </button>
            <Link
              href="/spk?from=dashboard"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
            >
              + Buat SPK
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4">
        {banner && (
          <div className="mb-4 flex items-center justify-between rounded-lg bg-emerald-100 px-4 py-2.5 text-sm font-medium text-emerald-900">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="text-xs font-bold">
              Tutup
            </button>
          </div>
        )}

        {tab === 'SPK' && (
          <>
            <div className="mb-4 grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-white p-4 shadow-sm border-l-4 border-red-500">
                <p className="text-xs text-slate-500">SPK OPEN</p>
                <p className="text-2xl font-bold text-red-600">{openCount}</p>
              </div>
              <div className="rounded-xl bg-white p-4 shadow-sm border-l-4 border-amber-500">
                <p className="text-xs text-slate-500">IN PROGRESS</p>
                <p className="text-2xl font-bold text-amber-600">{progCount}</p>
              </div>
              <div className="rounded-xl bg-white p-4 shadow-sm border-l-4 border-emerald-500">
                <p className="text-xs text-slate-500">CLOSED</p>
                <p className="text-2xl font-bold text-emerald-600">{closedCount}</p>
              </div>
            </div>

            <div className="mb-4 flex flex-wrap gap-2">
              {['ALL', 'OPEN', 'IN PROGRESS', 'PENDING PART', 'CLOSED'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    statusFilter === st ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 border'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            {loadingData ? (
              <p className="p-6 text-center text-sm text-slate-500">Memuat daftar SPK...</p>
            ) : spkList.length === 0 ? (
              <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                Belum ada tiket SPK pada filter ini.
              </div>
            ) : (
              <div className="space-y-3">
                {spkList.map((s) => (
                  <div key={s.id_spk} className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                            SPK #{s.no_spk}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-bold ${
                              s.status === 'OPEN'
                                ? 'bg-red-100 text-red-700'
                                : s.status === 'CLOSED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {s.status}
                          </span>
                          {s.jenis_spk === 'PREVENTIVE' && (
                            <span className="rounded bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-700">
                              AUTO-PM
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-slate-900">
                          {s.equipment} <span className="font-normal text-slate-500">&rarr; {s.sub_equipment}</span>
                        </h3>
                        <p className="text-xs text-slate-500">
                          Pelapor: {s.requester} ({s.departemen} • Shift {s.shift}) | {String(s.tanggal).slice(0, 10)} {s.jam_kejadian}
                        </p>
                      </div>
                      <button
                        onClick={() => openEditSpk(s)}
                        className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800"
                      >
                        Update / Eksekusi
                      </button>
                    </div>

                    <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">
                      {s.masalah}
                    </p>

                    {(s.teknisi || s.action) && (
                      <div className="mt-2 border-t pt-2 text-xs text-slate-600">
                        <b>Teknisi:</b> {s.teknisi || '-'} | <b>Tindakan:</b> {s.action || '-'}{' '}
                        {s.total_downtime_menit ? `| Downtime: ${s.total_downtime_menit} mnt` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'PM' && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Tanggal Jadwal PM</label>
                  <input
                    type="date"
                    value={pmDate}
                    onChange={(e) => setPmDate(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Teknisi PIC</label>
                  <select
                    value={pmPic}
                    onChange={(e) => setPmPic(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                  >
                    <option value="ALL">Semua Teknisi</option>
                    {teknisiList.map((t) => (
                      <option key={t.nama_panggilan} value={t.nama_panggilan}>
                        {t.nama_panggilan}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Filter Siklus</label>
                  <select
                    value={pmFreq}
                    onChange={(e) => setPmFreq(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                  >
                    <option value="NON_HARIAN">Non-Harian (Mingguan–2 Tahunan)</option>
                    <option value="HARIAN">Harian Saja</option>
                    <option value="ALL">Semua Frekuensi</option>
                  </select>
                </div>
              </div>

              <button
                onClick={triggerGeneratePmH3}
                className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800"
              >
                Terbitkan SPK PM Tanggal Ini
              </button>
            </div>

            {loadingData ? (
              <p className="p-6 text-center text-sm text-slate-500">Memuat jadwal PM...</p>
            ) : pmList.length === 0 ? (
              <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                Tidak ada jadwal PM pada tanggal dan filter tersebut.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pmList.map((pm) => (
                  <div key={pm.id_jadwal} className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="rounded bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">
                          {pm.frequency}
                        </span>
                        <span className="ml-2 text-xs font-semibold text-slate-500">
                          {pm.kode_task} • PIC: {pm.responsible_party}
                        </span>
                        <h4 className="mt-1 text-sm font-bold">
                          {pm.equipment} &rarr; {pm.sub_equipment}
                        </h4>
                        <p className="mt-1 text-xs text-slate-800">{pm.maintenance_task}</p>
                        {pm.kriteria_standar && (
                          <p className="mt-1 text-xs text-slate-500">
                            <b>Standar:</b> {pm.kriteria_standar}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {pm.status === 'Closed' ? (
                          <span className="rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800">
                            OK (Selesai)
                          </span>
                        ) : pm.status.startsWith('NG') ? (
                          <span className="rounded-lg bg-red-100 px-3 py-1.5 text-xs font-bold text-red-800">
                            {pm.status}
                          </span>
                        ) : (
                          <>
                            <button
                              onClick={() => handlePmCheck(pm, 'OK')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              &#10003; OK
                            </button>
                            <button
                              onClick={() => handlePmCheck(pm, 'NG')}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                            >
                              &#10005; NG
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {editingSpk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveSpkUpdate}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <h2 className="text-base font-bold">
              Update SPK #{editingSpk.no_spk} — {editingSpk.equipment}
            </h2>

            <div>
              <label className="block text-xs font-semibold">
                Teknisi Pelaksana *{' '}
                <span className="font-normal text-slate-500">
                  ({formTeknisiList.length} dipilih — bisa lebih dari satu)
                </span>
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                {teknisiList.map((t) => {
                  const selected = formTeknisiList.includes(t.nama_panggilan);
                  return (
                    <button
                      key={t.nama_panggilan}
                      type="button"
                      onClick={() => toggleTeknisi(t.nama_panggilan)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        selected
                          ? 'border-sky-700 bg-sky-700 text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {t.nama_panggilan}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold">Status SPK</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value)}
                className="mt-1 w-full rounded-lg border p-2 text-xs bg-white"
              >
                <option value="OPEN">OPEN</option>
                <option value="IN PROGRESS">IN PROGRESS</option>
                <option value="PENDING PART">PENDING PART</option>
                <option value="CLOSED">CLOSED (SELESAI)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold">Mulai Perbaikan</label>
                <input
                  type="datetime-local"
                  value={formStart}
                  onChange={(e) => setFormStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Selesai Perbaikan</label>
                <input
                  type="datetime-local"
                  value={formEnd}
                  onChange={(e) => setFormEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold">Tindakan Perbaikan &amp; Akar Masalah *</label>
              <textarea
                required
                rows={3}
                value={formAction}
                onChange={(e) => setFormAction(e.target.value)}
                className="mt-1 w-full rounded-lg border p-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold">Sparepart Diganti (Opsional)</label>
              <input
                type="text"
                value={formPart}
                onChange={(e) => setFormPart(e.target.value)}
                placeholder="Contoh: Bearing 6205 ZZ (2 pcs)"
                className="mt-1 w-full rounded-lg border p-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSpk(null)}
                className="rounded-lg border px-4 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
