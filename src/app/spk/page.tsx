'use client';

import { shiftWib, wibInput } from '@/lib/spk-time';
import { useEffect, useMemo, useState, Suspense, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

interface EquipRow {
  grup_equipment: string;
  equipment: string;
  kode_equipment: string;
  sub_equipment: string;
  kode_sub_equipment: string;
}

interface SubmittedSpkSummary {
  no_spk: number | string;
  equipment: string;
  sub_equipment: string;
  requester: string;
  departemen: string;
  shift: string;
  tanggal: string;
  jam_kejadian: string;
  kondisi: string;
  masalah: string;
}

function SpkFormContent() {
  const searchParams = useSearchParams();
  const qrEquipCode = (searchParams.get('eq') || '').trim().toUpperCase();
  const prefillMasalah = searchParams.get('prefill') || '';
  const fromDashboard = searchParams.get('from') === 'dashboard';

  const [departemenList, setDepartemenList] = useState<{ nama_departemen: string }[]>([]);
  const [equipRows, setEquipRows] = useState<EquipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [qrNotice, setQrNotice] = useState<string>('');
  const [submittedSpk, setSubmittedSpk] = useState<SubmittedSpkSummary | null>(null);

  const [departemen, setDepartemen] = useState('');
  const [defaultWib] = useState(() => wibInput());
  const [tanggal, setTanggal] = useState(defaultWib.slice(0, 10));
  const [jam, setJam] = useState(defaultWib.slice(11));
  const shift = shiftWib(jam);
  const [requester, setRequester] = useState('');
  const [grupFilter, setGrupFilter] = useState('ALL');
  const [kodeEquip, setKodeEquip] = useState(qrEquipCode);
  const [kodeSub, setKodeSub] = useState('');
  const [kondisi, setKondisi] = useState('BREAKDOWN / STOP TOTAL');
  const [masalah, setMasalah] = useState(prefillMasalah);
  const [prevPrefill, setPrevPrefill] = useState(prefillMasalah);

  if (prefillMasalah !== prevPrefill) {
    setPrevPrefill(prefillMasalah);
    if (prefillMasalah) setMasalah(prefillMasalah);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/master?for=spk', { signal: controller.signal })
      .then((r) => r.json())
      .then((d) => {
        if (controller.signal.aborted) return;
        const rows: EquipRow[] = d.equipmentSub || [];
        setDepartemenList(d.departemen || []);
        setEquipRows(rows);
        if (qrEquipCode) {
          const matched = rows.some(
            (r) => String(r.kode_equipment || '').trim().toUpperCase() === qrEquipCode
          );
          if (matched) {
            setKodeEquip(qrEquipCode);
            setQrNotice('');
          } else {
            setKodeEquip('');
            setQrNotice(
              `Mesin dengan kode "${qrEquipCode}" tidak tersedia di daftar operasional (kemungkinan berstatus ON_ORDER / INACTIVE atau tidak terdaftar di master mesin).`
            );
          }
        } else {
          setQrNotice('');
        }
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [qrEquipCode]);

  const grupList = useMemo(
    () => Array.from(new Set(equipRows.map((r) => r.grup_equipment))),
    [equipRows]
  );

  const uniqueEquipments = useMemo(() => {
    const map = new Map<string, { kode: string; nama: string; grup: string }>();
    equipRows.forEach((r) => {
      if (grupFilter === 'ALL' || r.grup_equipment === grupFilter) {
        if (!map.has(r.kode_equipment)) {
          map.set(r.kode_equipment, {
            kode: r.kode_equipment,
            nama: r.equipment,
            grup: r.grup_equipment,
          });
        }
      }
    });
    return Array.from(map.values());
  }, [equipRows, grupFilter]);

  const subEquipments = useMemo(
    () => equipRows.filter((r) => r.kode_equipment === kodeEquip),
    [equipRows, kodeEquip]
  );

  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setResultMsg(null);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `spk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    const idempotencyKey = idempotencyKeyRef.current;

    const eqObj = uniqueEquipments.find((x) => x.kode === kodeEquip);
    const subObj = subEquipments.find((x) => x.kode_sub_equipment === kodeSub);

    try {
      const res = await fetch('/api/spk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
        departemen,
        shift,
        tanggal,
        jam_kejadian: jam,
        requester,
        grup_equipment: eqObj?.grup || '',
        equipment: eqObj?.nama || '',
        sub_equipment: subObj?.sub_equipment || 'UMUM / SELURUH MESIN',
        kode_sub_equipment: kodeSub || `${kodeEquip}-ALL`,
        kondisi_mesin_saat_lapor: kondisi,
        masalah,
      }),
    });

      const data = await res.json();
      if (res.ok && data.success) {
        idempotencyKeyRef.current = null;
      const saved = data.spk || {};
      setResultMsg({
        type: 'ok',
        text: `SPK #${saved.no_spk} berhasil dikirim ke tim Maintenance!`,
      });
      setSubmittedSpk({
        no_spk: saved.no_spk ?? '-',
        equipment: saved.equipment || eqObj?.nama || kodeEquip,
        sub_equipment: saved.sub_equipment || subObj?.sub_equipment || 'UMUM / SELURUH MESIN',
        requester: saved.requester || requester,
        departemen: saved.departemen || departemen,
        shift: saved.shift || shift,
        tanggal: String(saved.tanggal || tanggal).slice(0, 10),
        jam_kejadian: String(saved.jam_kejadian || jam).slice(0, 5),
        kondisi: saved.kondisi_mesin_saat_lapor || kondisi,
        masalah: saved.masalah || masalah,
      });
      setMasalah('');
      setKodeSub('');
    } else {
      setResultMsg({ type: 'err', text: data.error || 'Gagal mengirim SPK.' });
    }
    } catch {
      setResultMsg({ type: 'err', text: 'Koneksi bermasalah. Silakan coba kirim ulang.' });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  if (loading) return <div className="p-8 text-center text-slate-500">Memuat data mesin...</div>;

  return (
    <div className="min-h-screen bg-slate-100 p-4 text-slate-900">
      <div className="mx-auto max-w-xl overflow-hidden rounded-xl bg-white shadow">
        <div className="flex items-center justify-between bg-sky-700 p-5 text-white">
          <div>
            <h1 className="text-lg font-bold">FORM REQUEST SPK MAINTENANCE</h1>
            <p className="text-xs text-sky-100">PT Summa Makmur Persada — Work Order Lapangan</p>
          </div>
          {fromDashboard && (
            <Link
              href="/dashboard"
              className="rounded-lg bg-sky-800 px-3 py-1.5 text-xs font-semibold hover:bg-sky-900"
            >
              &larr; Dashboard
            </Link>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {qrNotice && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900"
            >
              {qrNotice}
            </div>
          )}
          {resultMsg && (
            <div
              className={`rounded-lg p-3 text-sm font-medium ${
                resultMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
              }`}
            >
              {resultMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Departemen *</label>
              <select
                required
                value={departemen}
                onChange={(e) => setDepartemen(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
              >
                <option value="">-- Pilih Departemen --</option>
                {departemenList.map((d) => (
                  <option key={d.nama_departemen} value={d.nama_departemen}>
                    {d.nama_departemen}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Shift *</label>
              <select
                required
                value={shift}
                disabled
                className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
              >
                <option value="1">Shift 1</option>
                <option value="2">Shift 2</option>
                <option value="3">Shift 3</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tanggal Kejadian (WIB) *</label>
              <input
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Jam Kejadian (WIB) *</label>
              <input
                type="time"
                required
                value={jam}
                onChange={(e) => setJam(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Pelapor *</label>
              <input
                type="text"
                required
                placeholder="Nama lengkap"
                value={requester}
                onChange={(e) => setRequester(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Filter Area / Grup Mesin</label>
            <select
              value={grupFilter}
              onChange={(e) => {
                setGrupFilter(e.target.value);
                setKodeEquip('');
                setKodeSub('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
            >
              <option value="ALL">-- Semua Area (47 Equipment) --</option>
              {grupList.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Equipment Induk *</label>
            <select
              required
              value={kodeEquip}
              onChange={(e) => {
                setKodeEquip(e.target.value);
                setKodeSub('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
            >
              <option value="">-- Pilih Mesin --</option>
              {uniqueEquipments.map((eq) => (
                <option key={eq.kode} value={eq.kode}>
                  [{eq.kode}] {eq.nama}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Sub-Equipment / Komponen *</label>
            <select
              required
              value={kodeSub}
              onChange={(e) => setKodeSub(e.target.value)}
              disabled={!kodeEquip}
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm disabled:bg-slate-100"
            >
              <option value="">-- Pilih Sub-Equipment --</option>
              {subEquipments.map((s) => (
                <option key={s.kode_sub_equipment} value={s.kode_sub_equipment}>
                  [{s.kode_sub_equipment}] {s.sub_equipment}
                </option>
              ))}
              {kodeEquip && <option value={`${kodeEquip}-ALL`}>[{kodeEquip}-ALL] UMUM / SELURUH MESIN</option>}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Kondisi Mesin Saat Lapor *</label>
            <select
              required
              value={kondisi}
              onChange={(e) => setKondisi(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
            >
              <option value="BREAKDOWN / STOP TOTAL">BREAKDOWN / STOP TOTAL</option>
              <option value="RUNNING ABNORMAL / MASIH JALAN">RUNNING ABNORMAL / MASIH JALAN</option>
              <option value="SUPPORT / MODIFIKASI">SUPPORT / MODIFIKASI</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Deskripsi Masalah *</label>
            <textarea
              required
              rows={3}
              placeholder="Jelaskan gejala kerusakan, kode alarm, atau posisi gangguan..."
              value={masalah}
              onChange={(e) => setMasalah(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(submittedSpk)}
            className="w-full rounded-lg bg-sky-700 py-3 text-sm font-bold text-white hover:bg-sky-800 disabled:bg-slate-400"
          >
            {submitting ? 'MENGIRIM...' : 'KIRIM REQUEST SPK'}
          </button>
        </form>
      </div>

      {submittedSpk && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="spk-sent-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border-2 border-emerald-500 bg-white p-6 text-center shadow-2xl sm:p-8">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-inner">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" className="h-11 w-11" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
              </svg>
            </div>

            <h2 id="spk-sent-title" className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              SPK BERHASIL TERKIRIM!
            </h2>

            <div className="mt-3 inline-block rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Nomor Tiket SPK</p>
              <p className="text-3xl font-black text-emerald-700">SPK #{submittedSpk.no_spk}</p>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs text-slate-700 sm:text-sm">
              <p>
                <span className="text-slate-500">Mesin:</span>{' '}
                <strong className="text-slate-900">{submittedSpk.equipment}</strong>
                {submittedSpk.sub_equipment ? ` → ${submittedSpk.sub_equipment}` : ''}
              </p>
              <p>
                <span className="text-slate-500">Pelapor:</span>{' '}
                <strong className="text-slate-900">{submittedSpk.requester}</strong> ({submittedSpk.departemen} • Shift {submittedSpk.shift})
              </p>
              <p>
                <span className="text-slate-500">Waktu Lapor:</span>{' '}
                <strong className="text-slate-900">{submittedSpk.tanggal} {submittedSpk.jam_kejadian} WIB</strong>
              </p>
              <p>
                <span className="text-slate-500">Kondisi:</span>{' '}
                <strong className="text-slate-900">{submittedSpk.kondisi}</strong>
              </p>
              <p className="mt-1 rounded-lg bg-white p-2.5 text-xs text-slate-800">
                {submittedSpk.masalah}
              </p>
            </div>

            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 sm:text-sm">
              Laporan Anda sudah masuk ke tim Maintenance. Anda <strong>TIDAK PERLU</strong> mengirim ulang laporan yang sama.
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => setSubmittedSpk(null)}
                className="w-full rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700"
              >
                OK, Selesai
              </button>
              {fromDashboard && (
                <Link
                  href="/dashboard"
                  className="w-full rounded-xl border border-slate-300 bg-white px-5 py-3.5 text-center text-sm font-bold text-slate-800 hover:bg-slate-50"
                >
                  Kembali ke Dashboard
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SpkPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center">Memuat form...</div>}>
      <SpkFormContent />
    </Suspense>
  );
}
