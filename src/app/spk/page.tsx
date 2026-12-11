'use client';

import { shiftWib, wibInput, labelWib } from '@/lib/spk-time';
import { useEffect, useMemo, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

interface EquipRow {
  grup_equipment: string;
  equipment: string;
  kode_equipment: string;
  sub_equipment: string;
  kode_sub_equipment: string;
}

function SpkFormContent() {
  const searchParams = useSearchParams();
  const qrEquipCode = searchParams.get('eq')?.toUpperCase() || '';
  const fromDashboard = searchParams.get('from') === 'dashboard';

  const [departemenList, setDepartemenList] = useState<{ nama_departemen: string }[]>([]);
  const [equipRows, setEquipRows] = useState<EquipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
  const [masalah, setMasalah] = useState('');

  useEffect(() => {
    fetch('/api/master?for=spk')
      .then((r) => r.json())
      .then((d) => {
        setDepartemenList(d.departemen || []);
        setEquipRows(d.equipmentSub || []);
        if (qrEquipCode) setKodeEquip(qrEquipCode);
        setLoading(false);
      });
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setResultMsg(null);

    const eqObj = uniqueEquipments.find((x) => x.kode === kodeEquip);
    const subObj = subEquipments.find((x) => x.kode_sub_equipment === kodeSub);

    const res = await fetch('/api/spk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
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
    setSubmitting(false);

    if (res.ok && data.success) {
      setResultMsg({
        type: 'ok',
        text: `SPK #${data.spk.no_spk} diterima Maintenance pada ${labelWib(data.spk.timestamp_input)}.`,
      });
      setMasalah('');
    } else {
      setResultMsg({ type: 'err', text: data.error || 'Gagal mengirim SPK.' });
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
            disabled={submitting}
            className="w-full rounded-lg bg-sky-700 py-3 text-sm font-bold text-white hover:bg-sky-800 disabled:bg-slate-400"
          >
            {submitting ? 'MENGIRIM...' : 'KIRIM REQUEST SPK'}
          </button>
        </form>
      </div>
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
