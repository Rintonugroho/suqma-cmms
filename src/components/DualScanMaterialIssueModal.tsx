'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import UniversalQrScannerModal from '@/components/UniversalQrScannerModal';
import { ActionButton, StatusBadge } from '@/components/ui';
import { resolveOperationalTone } from '@/lib/designSystem';

interface ScannedPartInfo {
  item_id: string;
  descriptions: string;
  unit: string;
  location: string;
  current_stock: number;
  min_stock: number;
  category: string;
  aktif?: boolean;
  kode_equipment?: string | null;
  equipment?: string | null;
}

interface ScannedEquipmentInfo {
  kode_equipment: string;
  equipment: string;
  kode_sub_equipment?: string;
  sub_equipment?: string;
}

interface SpkOption {
  no_spk: number;
  equipment: string;
  sub_equipment?: string;
  status?: string;
  masalah?: string;
}

export interface DualScanMaterialIssueModalProps {
  open: boolean;
  onClose: () => void;
  userName: string;
  onSuccess: (message: string) => void;
}

export default function DualScanMaterialIssueModal(props: DualScanMaterialIssueModalProps) {
  if (!props.open) return null;
  return <DualScanSession {...props} />;
}

function DualScanSession({
  onClose,
  userName,
  onSuccess,
}: DualScanMaterialIssueModalProps) {
  const { tr } = useAppPreferences();
  const titleId = useId();

  const [step, setStep] = useState<'PART' | 'EQUIPMENT' | 'CONFIRM'>('PART');
  const [scanTarget, setScanTarget] = useState<'PART' | 'EQUIPMENT' | null>(null);
  const [partInfo, setPartInfo] = useState<ScannedPartInfo | null>(null);
  const [eqInfo, setEqInfo] = useState<ScannedEquipmentInfo | null>(null);
  const [isGeneralMode, setIsGeneralMode] = useState(false);
  const [spkOptions, setSpkOptions] = useState<SpkOption[]>([]);
  const [selectedSpk, setSelectedSpk] = useState('');
  const [qty, setQty] = useState('1');
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef<string>('');
  const submittingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/sparepart/spk-options', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
        setSpkOptions(list as SpkOption[]);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function resolveScannedCode(rawCode: string, expected: 'PART' | 'EQUIPMENT') {
    setScanTarget(null);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/qr/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ code: rawCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.found) {
        setError(String(data?.error || tr('Kode QR tidak ditemukan di master.', 'QR code not found in master data.')));
        return;
      }

      if (expected === 'PART') {
        if (data.entityType !== 'PART') {
          setError(
            tr(
              `QR yang dipindai bertipe ${String(data.entityType)}. Pindai QR atau Barcode Sparepart terlebih dahulu.`,
              `Scanned QR is ${String(data.entityType)}. Please scan a Sparepart QR or Barcode first.`
            )
          );
          return;
        }
        const p = data.data || {};
        const partCat = String(p.category || '').trim().toUpperCase();
        const isAktif = p.aktif !== false;
        if (!isAktif) {
          setError(
            tr(
              `Item ${String(p.item_id || '')} berstatus Nonaktif dan tidak dapat dikeluarkan melalui Barang Keluar (OUT).`,
              `Item ${String(p.item_id || '')} is inactive and cannot be issued.`
            )
          );
          return;
        }
        if (partCat === 'SERVICE') {
          setError(
            tr(
              `Item ${String(p.item_id || '')} berkategori Jasa (SERVICE / non-stok) dan tidak dapat diproses melalui Barang Keluar (OUT).`,
              `Item ${String(p.item_id || '')} is a non-stock SERVICE item and cannot be issued.`
            )
          );
          return;
        }
        setPartInfo({
          item_id: String(p.item_id || data.parsed?.code || ''),
          descriptions: String(p.descriptions || ''),
          unit: String(p.unit || 'pcs'),
          location: String(p.location || ''),
          current_stock: Number(p.current_stock ?? 0),
          min_stock: Number(p.min_stock ?? 0),
          category: String(p.category || ''),
          aktif: isAktif,
          kode_equipment: p.kode_equipment ? String(p.kode_equipment) : null,
          equipment: p.equipment ? String(p.equipment) : null,
        });
        setIsGeneralMode(false);
        setEqInfo(null);
        requestIdRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `ds-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setStep('EQUIPMENT');
        return;
      }

      if (data.entityType !== 'EQUIPMENT' && data.entityType !== 'SUB_EQUIPMENT') {
        setError(
          tr(
            `QR yang dipindai bertipe ${String(data.entityType)}. Pindai QR Mesin tujuan atau lewati jika untuk kebutuhan umum.`,
            `Scanned QR is ${String(data.entityType)}. Scan target Equipment QR or skip for general use.`
          )
        );
        return;
      }
      const e = data.data || {};
      setIsGeneralMode(false);
      setEqInfo({
        kode_equipment: String(e.kode_equipment || ''),
        equipment: String(e.equipment || ''),
        kode_sub_equipment: e.kode_sub_equipment ? String(e.kode_sub_equipment) : undefined,
        sub_equipment: e.sub_equipment ? String(e.sub_equipment) : undefined,
      });
      setStep('CONFIRM');
    } catch {
      setError(tr('Gagal memvalidasi QR ke server.', 'Failed to validate QR with server.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSubmit() {
    if (!partInfo || submittingRef.current) return;
    if (partInfo.aktif === false) {
      setError(
        tr(
          `Item ${partInfo.item_id} berstatus Nonaktif dan tidak dapat dikeluarkan.`,
          `Item ${partInfo.item_id} is inactive and cannot be issued.`
        )
      );
      return;
    }
    if (partInfo.category.trim().toUpperCase() === 'SERVICE') {
      setError(
        tr(
          `Item ${partInfo.item_id} berkategori Jasa (SERVICE / non-stok) dan tidak dapat diproses melalui Barang Keluar (OUT).`,
          `Item ${partInfo.item_id} is a non-stock SERVICE item and cannot be issued.`
        )
      );
      return;
    }
    const qtyNum = Number(qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError(tr('Jumlah pengeluaran harus lebih dari 0.', 'Issue quantity must be greater than 0.'));
      return;
    }
    if (qtyNum > partInfo.current_stock) {
      setError(
        tr(
          `Stok tidak mencukupi. Stok aktual ${partInfo.current_stock} ${partInfo.unit}.`,
          `Insufficient stock. Actual stock is ${partInfo.current_stock} ${partInfo.unit}.`
        )
      );
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    setError(null);

    try {
      const reqId =
        requestIdRef.current ||
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `ds-${Date.now()}`);
      requestIdRef.current = reqId;

      const resolvedKodeEq = isGeneralMode
        ? 'SMP-GEN'
        : eqInfo?.kode_equipment || partInfo.kode_equipment || 'SMP-GEN';
      const resolvedEq = isGeneralMode
        ? 'GENERAL'
        : eqInfo?.equipment || partInfo.equipment || 'GENERAL';

      const res = await fetch('/api/sparepart/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tx_type: 'OUT',
          item_id: partInfo.item_id,
          qty: qtyNum,
          unit: partInfo.unit,
          kode_equipment: resolvedKodeEq,
          equipment: resolvedEq,
          kode_sub_equipment: isGeneralMode ? undefined : eqInfo?.kode_sub_equipment || undefined,
          sub_equipment: isGeneralMode ? undefined : eqInfo?.sub_equipment || undefined,
          no_spk: selectedSpk || undefined,
          technician_name: userName,
          location: partInfo.location || undefined,
          purpose: !isGeneralMode && eqInfo ? `Dual-Scan QR (${eqInfo.kode_equipment})` : 'Dual-Scan QR (Umum)',
          remark: remark.trim() || undefined,
          request_id: reqId,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(d?.error || tr('Gagal menyimpan transaksi pengeluaran.', 'Failed to record issue transaction.')));
        return;
      }
      onSuccess(
        String(
          d?.message ||
            tr(
              `Pengeluaran ${partInfo.item_id} (${qtyNum} ${partInfo.unit}) berhasil dicatat.`,
              `Issued ${partInfo.item_id} (${qtyNum} ${partInfo.unit}) successfully.`
            )
        )
      );
      onClose();
    } catch {
      setError(tr('Terjadi gangguan jaringan saat menyimpan transaksi.', 'Network error while saving transaction.'));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const matchingSpks = spkOptions.filter((s) => {
    if (String(s.status || '').trim().toUpperCase() === 'CLOSED') return false;
    if (isGeneralMode || !eqInfo?.equipment) return true;
    return String(s.equipment || '').trim().toUpperCase() === eqInfo.equipment.trim().toUpperCase();
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3.5">
          <div>
            <h2 id={titleId} className="text-base font-bold text-[#0F172A]">
              {tr('Dual-Scan Pengeluaran Sparepart (OUT)', 'Dual-Scan Material Issue (OUT)')}
            </h2>
            <p className="text-xs text-[#64748B]">
              {tr('1. Scan Part → 2. Scan Mesin (opsional) → 3. Konfirmasi', '1. Scan Part → 2. Scan Equipment (optional) → 3. Confirm')}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={tr('Tutup', 'Close')}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 border-b border-[#E2E8F0] bg-[#F5F7FA] text-center text-[11px] font-bold">
          <div className={`py-2 ${step === 'PART' ? 'border-b-2 border-[#0369A1] text-[#0369A1]' : 'text-[#64748B]'}`}>
            1. Sparepart
          </div>
          <div className={`py-2 ${step === 'EQUIPMENT' ? 'border-b-2 border-[#0369A1] text-[#0369A1]' : 'text-[#64748B]'}`}>
            2. Equipment
          </div>
          <div className={`py-2 ${step === 'CONFIRM' ? 'border-b-2 border-[#0369A1] text-[#0369A1]' : 'text-[#64748B]'}`}>
            3. {tr('Konfirmasi', 'Confirm')}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {step === 'PART' && (
            <div className="space-y-3 text-center">
              <p className="text-sm text-[#475569]">
                {tr(
                  'Pindai QR atau Barcode Item ID pada kemasan/rak sparepart untuk memulai pengeluaran barang.',
                  'Scan the Item ID QR or Barcode on the sparepart package or bin to begin material issue.'
                )}
              </p>
              <ActionButton
                fullWidth
                size="lg"
                loading={busy}
                onClick={() => setScanTarget('PART')}
              >
                {tr('Buka Scanner Sparepart', 'Open Sparepart Scanner')}
              </ActionButton>
            </div>
          )}

          {step === 'EQUIPMENT' && partInfo && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-[#0369A1]">{partInfo.item_id}</span>
                  <StatusBadge
                    label={`${partInfo.current_stock} ${partInfo.unit}`}
                    tone={resolveOperationalTone(partInfo.current_stock <= 0 ? 'STOP' : 'RUNNING')}
                  />
                </div>
                <p className="mt-1 font-semibold text-[#0F172A]">{partInfo.descriptions}</p>
                <p className="text-[11px] text-[#64748B]">
                  {tr('Lokasi', 'Location')}: {partInfo.location || '—'}
                </p>
              </div>

              <p className="text-xs text-[#475569]">
                {tr(
                  'Langkah 2: Pindai QR Equipment tujuan pemasangan, atau lewati jika barang dipakai untuk keperluan umum/non-mesin.',
                  'Step 2: Scan target Equipment QR where this part will be installed, or skip for general/non-machine usage.'
                )}
              </p>

              <div className="flex flex-col gap-2">
                <ActionButton fullWidth size="lg" loading={busy} onClick={() => setScanTarget('EQUIPMENT')}>
                  {tr('Pindai QR Equipment Tujuan', 'Scan Target Equipment QR')}
                </ActionButton>
                <ActionButton
                  fullWidth
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setEqInfo(null);
                    setIsGeneralMode(true);
                    setStep('CONFIRM');
                  }}
                >
                  {tr('Lewati (Keperluan Umum / Tanpa Mesin)', 'Skip (General / Non-Equipment)')}
                </ActionButton>
              </div>
            </div>
          )}

          {step === 'CONFIRM' && partInfo && (
            <div className="space-y-3.5">
              {/* Summary Box */}
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Sparepart</span>
                  <span className="text-right font-bold text-[#0F172A]">
                    {partInfo.item_id} — {partInfo.descriptions}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">{tr('Stok Saat Ini', 'Current Stock')}</span>
                  <span className="font-bold text-[#0F172A]">
                    {partInfo.current_stock} {partInfo.unit}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Equipment</span>
                  <span className="font-bold text-[#0369A1]">
                    {isGeneralMode
                      ? 'SMP-GEN — GENERAL'
                      : eqInfo
                        ? `${eqInfo.kode_equipment} — ${eqInfo.equipment}${eqInfo.sub_equipment ? ` (${eqInfo.sub_equipment})` : ''}`
                        : partInfo.equipment || 'GENERAL'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">{tr('Teknisi / Pengambil', 'Technician')}</span>
                  <span className="font-semibold text-[#0F172A]">{userName}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F172A]">
                    {tr(`Jumlah Keluar (${partInfo.unit})`, `Issue Qty (${partInfo.unit})`)}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-base font-bold text-[#0F172A] sm:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0F172A]">
                    {tr('Referensi SPK (Opsional)', 'SPK Reference (Optional)')}
                  </label>
                  <select
                    value={selectedSpk}
                    onChange={(e) => setSelectedSpk(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="">{tr('— Tanpa SPK —', '— No SPK —')}</option>
                    {matchingSpks.slice(0, 40).map((s) => (
                      <option key={s.no_spk} value={String(s.no_spk)}>
                        #SPK-{s.no_spk} · {s.equipment} {s.status ? `(${s.status})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#0F172A]">
                  {tr('Catatan (Opsional)', 'Notes (Optional)')}
                </label>
                <input
                  type="text"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={tr('Contoh: Penggantian bearing motor utama', 'Example: Main motor bearing replacement')}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-base text-[#0F172A] sm:text-xs"
                />
              </div>

              <div className="flex flex-wrap justify-between gap-2 pt-1">
                <ActionButton variant="ghost" size="sm" disabled={busy} onClick={() => setStep('EQUIPMENT')}>
                  ← {tr('Ubah Mesin', 'Change Machine')}
                </ActionButton>
                <ActionButton
                  variant="primary"
                  size="md"
                  loading={busy}
                  onClick={() => void handleConfirmSubmit()}
                >
                  {tr('Konfirmasi & Potong Stok (OUT)', 'Confirm & Issue Stock (OUT)')}
                </ActionButton>
              </div>
            </div>
          )}
        </div>
      </div>

      <UniversalQrScannerModal
        open={scanTarget !== null}
        onClose={() => setScanTarget(null)}
        onRawDetected={(code) => {
          if (scanTarget) void resolveScannedCode(code, scanTarget);
        }}
        titleId={scanTarget === 'PART' ? 'Scan QR / Barcode Sparepart' : 'Scan QR Equipment Tujuan'}
        titleEn={scanTarget === 'PART' ? 'Scan Sparepart QR / Barcode' : 'Scan Target Equipment QR'}
      />
    </div>
  );
}
