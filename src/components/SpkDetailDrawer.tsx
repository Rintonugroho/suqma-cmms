'use client';

import { useEffect, useState } from 'react';
import { ActionButton, LoadingSkeleton, ModalDrawer, StatusBadge } from '@/components/ui';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import type { SpkProcurementSummary } from '@/app/api/spk/enrichment/route';
import type { SpkWorkspaceItem } from '@/components/SpkWorkspaceView';

interface StatusHistoryItem {
  id: number;
  from_status: string | null;
  to_status: string;
  changed_at: string;
  changed_by: string | null;
  note: string | null;
}

interface TimeCorrectionItem {
  id: number;
  corrected_at: string;
  corrected_by: string;
  reason: string;
  changes: unknown;
}

interface PartTxItem {
  id_tx: number;
  tx_code: string;
  tx_type: string;
  tx_date: string;
  item_id: string;
  qty: number;
  unit: string;
  po_no: string | null;
  pp_no: string | null;
  supplier: string | null;
  created_by: string | null;
  remark: string | null;
  created_at: string;
}

interface DetailEnrichmentPayload {
  spk: SpkWorkspaceItem & {
    grup_equipment?: string | null;
    closed_at?: string | null;
    failure_category?: string | null;
    root_cause?: string | null;
    waktu_datang_part?: string | null;
    selesai_pasang_part?: string | null;
  };
  procurement: SpkProcurementSummary | null;
  statusHistory: StatusHistoryItem[];
  timeCorrections: TimeCorrectionItem[];
  transactions: PartTxItem[];
}

function fmtDur(mins: number | null | undefined, lang: 'id' | 'en'): string {
  if (mins == null || !Number.isFinite(mins) || mins < 0) return '—';
  const r = Math.round(mins);
  if (r < 60) return lang === 'en' ? `${r}m` : `${r} mnt`;
  if (r >= 1440) {
    const d = Math.floor(r / 1440);
    const rem = r % 1440;
    const h = Math.floor(rem / 60);
    const m = rem % 60;
    return lang === 'en'
      ? `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`
      : `${d} hari ${String(h).padStart(2, '0')}j ${String(m).padStart(2, '0')}m`;
  }
  const h = Math.floor(r / 60);
  const m = r % 60;
  return lang === 'en'
    ? `${h}h ${String(m).padStart(2, '0')}m`
    : `${h}j ${String(m).padStart(2, '0')}m`;
}

function statusTone(st: string): 'info' | 'warning' | 'success' | 'neutral' {
  const s = st.trim().toUpperCase();
  if (s === 'CLOSED') return 'success';
  if (s === 'PENDING PART') return 'warning';
  if (s === 'IN PROGRESS') return 'info';
  return 'info';
}

export default function SpkDetailDrawer({
  spk,
  focusSection,
  onClose,
  canAssignSpk,
  canExecSpk,
  onAssignSpk,
  onEditSpk,
  allowDeleteSpk = false,
  onDeleteSpk,
  onOpenPurchasingTab,
  spkNow,
  formatWib,
  getSpanMinutes,
  getDowntimeMinutes,
}: {
  spk: SpkWorkspaceItem | null;
  focusSection: 'ALL' | 'PART';
  onClose: () => void;
  canAssignSpk: boolean;
  canExecSpk: boolean;
  onAssignSpk: (item: SpkWorkspaceItem) => void;
  onEditSpk: (item: SpkWorkspaceItem) => void;
  allowDeleteSpk?: boolean;
  onDeleteSpk?: (spk: SpkWorkspaceItem) => void;
  onOpenPurchasingTab?: (sub: 'PR' | 'PO' | 'PO_DOC') => void;
  spkNow: number;
  formatWib: (iso: string | null | undefined) => string;
  getSpanMinutes: (start: string | null | undefined, end: string | null | undefined) => number | null | undefined;
  getDowntimeMinutes: (item: SpkWorkspaceItem, nowMs: number) => number | null | undefined;
}) {
  const { lang, tr } = useAppPreferences();
  const [detail, setDetail] = useState<DetailEnrichmentPayload | null>(null);
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [errState, setErrState] = useState<{ id: number | null; message: string }>({
    id: null,
    message: '',
  });
  const [openSec, setOpenSec] = useState<Record<string, boolean>>({
    info: true,
    equip: true,
    tech: true,
    progress: true,
    action: true,
    part: true,
    timeline: false,
  });

  const targetId = spk?.id_spk ?? null;
  const err = errState.id === targetId ? errState.message : '';
  const loading = targetId !== null && loadedId !== targetId && !err;

  useEffect(() => {
    if (!targetId) return;
    const controller = new AbortController();
    fetch(`/api/spk/enrichment?detail_id=${targetId}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(String(body?.error || 'Gagal memuat detail SPK.'));
        return body as DetailEnrichmentPayload;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setDetail(payload);
        setErrState({ id: targetId, message: '' });
        setLoadedId(targetId);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setErrState({
          id: targetId,
          message: e instanceof Error ? e.message : 'Gagal memuat detail SPK.',
        });
        setLoadedId(targetId);
      });
    return () => controller.abort();
  }, [targetId]);

  const activeSpk = detail?.spk && detail.spk.id_spk === targetId ? detail.spk : spk;
  const dtMin = activeSpk ? getDowntimeMinutes(activeSpk, spkNow) : null;
  const respMin = activeSpk ? getSpanMinutes(activeSpk.timestamp_input, activeSpk.start_perbaikan) : null;
  const repairMin = activeSpk ? getSpanMinutes(activeSpk.start_perbaikan, activeSpk.selesai_perbaikan) : null;
  const isClosed = String(activeSpk?.status || '').trim().toUpperCase() === 'CLOSED';
  const ageMin =
    activeSpk && !isClosed && activeSpk.timestamp_input
      ? Math.max(0, Math.round((spkNow - Date.parse(activeSpk.timestamp_input)) / 60000))
      : null;

  const procurement = detail?.spk.id_spk === targetId ? detail.procurement : null;
  const statusHistory = detail?.spk.id_spk === targetId ? detail.statusHistory : [];
  const timeCorrections = detail?.spk.id_spk === targetId ? detail.timeCorrections : [];
  const transactions = detail?.spk.id_spk === targetId ? detail.transactions : [];

  const toggleSec = (k: string) => setOpenSec((p) => ({ ...p, [k]: !p[k] }));
  const isPartExpanded = focusSection === 'PART' ? true : openSec.part;

  // Bangun timeline kronologis murni dari data aktual
  const timelineEvents: Array<{ at: string; title: string; subtitle?: string; tone: string }> = [];
  if (activeSpk?.timestamp_input) {
    timelineEvents.push({
      at: activeSpk.timestamp_input,
      title: tr('SPK Dilaporkan', 'Work Order Reported'),
      subtitle: `${activeSpk.requester || '—'} · ${activeSpk.departemen || '—'} (Shift ${activeSpk.shift || '—'})`,
      tone: 'bg-[#0284C7]',
    });
  }
  if (activeSpk?.start_perbaikan) {
    timelineEvents.push({
      at: activeSpk.start_perbaikan,
      title: tr('Mulai Perbaikan', 'Repair Started'),
      subtitle: activeSpk.teknisi ? `PIC: ${activeSpk.teknisi}` : undefined,
      tone: 'bg-[#7C3AED]',
    });
  }
  if (activeSpk?.selesai_perbaikan) {
    timelineEvents.push({
      at: activeSpk.selesai_perbaikan,
      title: tr('Selesai Perbaikan', 'Repair Finished'),
      tone: 'bg-[#059669]',
    });
  }
  if (activeSpk?.ready_at) {
    timelineEvents.push({
      at: activeSpk.ready_at,
      title: tr('Mesin Siap Produksi', 'Machine Ready'),
      tone: 'bg-[#059669]',
    });
  }
  for (const h of statusHistory) {
    timelineEvents.push({
      at: h.changed_at,
      title: h.from_status ? `${h.from_status} → ${h.to_status}` : `Status: ${h.to_status}`,
      subtitle: [h.changed_by ? `Oleh: ${h.changed_by}` : '', h.note || ''].filter(Boolean).join(' · ') || undefined,
      tone: h.to_status === 'CLOSED' ? 'bg-[#059669]' : h.to_status === 'PENDING PART' ? 'bg-[#D97706]' : 'bg-[#0284C7]',
    });
  }
  for (const c of timeCorrections) {
    timelineEvents.push({
      at: c.corrected_at,
      title: tr('Koreksi Waktu Log Shift', 'Shift Log Time Correction'),
      subtitle: `${c.corrected_by}: ${c.reason}`,
      tone: 'bg-[#D97706]',
    });
  }
  for (const tx of transactions) {
    timelineEvents.push({
      at: tx.created_at,
      title: `${tx.tx_type === 'IN' ? 'Part Masuk' : 'Part Keluar'}: ${tx.item_id} (${tx.qty} ${tx.unit})`,
      subtitle: [tx.po_no ? `PO ${tx.po_no}` : '', tx.created_by ? `Oleh: ${tx.created_by}` : ''].filter(Boolean).join(' · ') || undefined,
      tone: tx.tx_type === 'IN' ? 'bg-[#059669]' : 'bg-[#0284C7]',
    });
  }
  timelineEvents.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <ModalDrawer
      open={Boolean(spk)}
      onClose={onClose}
      mode="drawer"
      title={activeSpk ? `#SPK-${activeSpk.no_spk} · ${activeSpk.equipment}` : ''}
      subtitle={
        activeSpk
          ? `${activeSpk.sub_equipment || '—'} · ${activeSpk.departemen || '—'} · Shift ${activeSpk.shift || '—'}`
          : undefined
      }
      footer={
        activeSpk ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {allowDeleteSpk && onDeleteSpk && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDeleteSpk(activeSpk);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                >
                  {tr('Hapus SPK', 'Delete SPK')}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton variant="secondary" size="sm" onClick={onClose}>
                {tr('Tutup', 'Close')}
              </ActionButton>
              {canAssignSpk && !isClosed && (
                <ActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onAssignSpk(activeSpk);
                  }}
                >
                  {activeSpk.teknisi ? tr('Ubah PIC', 'Change PIC') : tr('Tugaskan', 'Assign')}
                </ActionButton>
              )}
              {canExecSpk && (
                <ActionButton
                  size="sm"
                  onClick={() => {
                    onClose();
                    onEditSpk(activeSpk);
                  }}
                >
                  {isClosed ? tr('Lihat / Koreksi', 'View / Edit') : tr('Perbarui SPK', 'Update SPK')}
                </ActionButton>
              )}
            </div>
          </div>
        ) : null
      }
    >
      {!activeSpk ? null : (
        <div className="space-y-3 text-xs">
          {err && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-[#DC2626]">
              {err}
            </div>
          )}

          {/* FOCUS BANNER WHEN OPENED VIA "CEK PART" */}
          {focusSection === 'PART' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-[#92400E]">
              {tr(
                'Menampilkan status pengadaan & ketersediaan sparepart untuk SPK ini.',
                'Showing sparepart procurement & stock status for this work order.'
              )}
            </div>
          )}

          {/* SECTION 6 FIRST IF FOCUS === 'PART', OTHERWISE NORMAL ORDER */}
          {focusSection === 'PART' && (
            <div className="overflow-hidden rounded-xl border border-amber-200 bg-white">
              <div className="flex items-center justify-between bg-amber-50/70 px-3.5 py-2.5">
                <span className="font-extrabold text-[#0F172A]">
                  {tr('Sparepart & Purchasing (PP / PO)', 'Sparepart & Purchasing (PR / PO)')}
                </span>
                {procurement && (
                  <StatusBadge
                    label={procurement.primary_status}
                    tone={
                      procurement.primary_tone === 'warn'
                        ? 'warning'
                        : procurement.primary_tone
                    }
                  />
                )}
              </div>
              <div className="space-y-2.5 p-3.5">
                {loading ? (
                  <LoadingSkeleton variant="card" count={1} />
                ) : !procurement || procurement.items.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    {tr(
                      'Belum ada Purchase Request (PP) yang terhubung ke nomor SPK ini.',
                      'No Purchase Request (PR) is linked to this work order yet.'
                    )}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {procurement.total_items > 1 && (
                      <p className="rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11.5px] font-bold text-[#0369A1]">
                        {procurement.received_items} {tr('dari', 'of')} {procurement.total_items}{' '}
                        {tr('item sudah diterima', 'items received')}
                      </p>
                    )}
                    {procurement.items.map((it) => (
                      <div key={`${it.id_pp}-${it.id_monitoring ?? 0}`} className="space-y-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-extrabold text-[#0F172A]">{it.description}</p>
                          <StatusBadge
                            label={it.workflow_label}
                            tone={it.workflow_tone === 'warn' ? 'warning' : it.workflow_tone}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[#475569]">
                          <span>
                            PP:{' '}
                            {onOpenPurchasingTab ? (
                              <button
                                type="button"
                                onClick={() => { onClose(); onOpenPurchasingTab('PR'); }}
                                className="font-bold text-[#0284C7] hover:underline"
                              >
                                {it.pp_no}
                              </button>
                            ) : (
                              <strong className="text-[#0F172A]">{it.pp_no}</strong>
                            )}
                          </span>
                          <span>
                            PO:{' '}
                            {it.po_no && onOpenPurchasingTab ? (
                              <button
                                type="button"
                                onClick={() => { onClose(); onOpenPurchasingTab('PO'); }}
                                className="font-bold text-[#0284C7] hover:underline"
                              >
                                {it.po_no}
                              </button>
                            ) : (
                              <strong className="text-[#0F172A]">{it.po_no || tr('Belum tersedia', 'Not yet issued')}</strong>
                            )}
                          </span>
                          <span>Qty: <strong className="text-[#0F172A]">{it.qty_requested} {it.unit}</strong></span>
                          <span>
                            {tr('Stok Aktual', 'Actual Stock')}:{' '}
                            <strong className="text-[#0F172A]">
                              {it.current_stock !== null ? `${it.current_stock} ${it.unit}` : '—'}
                            </strong>
                          </span>
                          <span>
                            {tr('Diterima / Sisa', 'Received / Rem')}:{' '}
                            <strong className="text-[#0F172A]">
                              {it.qty_received ?? 0} / {it.qty_remaining ?? it.qty_requested}
                            </strong>
                          </span>
                          <span>ETA: <strong className="text-[#0F172A]">{it.eta_date || tr('Belum tersedia', 'TBD')}</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 1 — SPK INFORMATION */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('info')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>1. {tr('Informasi SPK', 'Work Order Information')}</span>
              <span className="text-[#64748B]">{openSec.info ? '▴' : '▾'}</span>
            </button>
            {openSec.info && (
              <div className="grid grid-cols-2 gap-2.5 p-3.5">
                <div><span className="text-[#64748B]">No. SPK</span><p className="font-extrabold text-[#0284C7]">#SPK-{activeSpk.no_spk}</p></div>
                <div><span className="text-[#64748B]">Status</span><div className="mt-0.5"><StatusBadge label={activeSpk.status} tone={statusTone(activeSpk.status)} /></div></div>
                <div><span className="text-[#64748B]">{tr('Pelapor', 'Requester')}</span><p className="font-bold text-[#0F172A]">{activeSpk.requester || '—'}</p></div>
                <div><span className="text-[#64748B]">{tr('Departemen / Shift', 'Dept / Shift')}</span><p className="font-bold text-[#0F172A]">{activeSpk.departemen || '—'} · S{activeSpk.shift || '—'}</p></div>
                <div><span className="text-[#64748B]">{tr('Waktu Kejadian', 'Incident Time')}</span><p className="font-semibold text-[#0F172A]">{String(activeSpk.tanggal || '').slice(0, 10)} · {String(activeSpk.jam_kejadian || '').slice(0, 5)} WIB</p></div>
                <div><span className="text-[#64748B]">{tr('Waktu Lapor Sistem', 'Report Timestamp')}</span><p className="font-semibold text-[#0F172A]">{formatWib(activeSpk.timestamp_input)}</p></div>
              </div>
            )}
          </div>

          {/* SECTION 2 — EQUIPMENT INFORMATION */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('equip')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>2. {tr('Equipment & Keluhan', 'Equipment & Problem')}</span>
              <span className="text-[#64748B]">{openSec.equip ? '▴' : '▾'}</span>
            </button>
            {openSec.equip && (
              <div className="space-y-2 p-3.5">
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-[#64748B]">Equipment</span><p className="font-extrabold text-[#0F172A]">{activeSpk.equipment}</p></div>
                  <div><span className="text-[#64748B]">Sub-Equipment</span><p className="font-bold text-[#0F172A]">{activeSpk.sub_equipment || '—'}</p></div>
                  <div className="col-span-2"><span className="text-[#64748B]">{tr('Kondisi Mesin Saat Lapor', 'Machine Condition')}</span><p className="font-bold text-[#0F172A]">{activeSpk.kondisi_mesin_saat_lapor || '—'}</p></div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-2.5">
                  <span className="text-[11px] font-bold text-[#64748B]">{tr('Deskripsi Keluhan', 'Problem Description')}</span>
                  <p className="mt-0.5 whitespace-pre-wrap font-medium text-[#0F172A]">{activeSpk.masalah || '—'}</p>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 3 — TECHNICIAN ASSIGNMENT */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('tech')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>3. {tr('Penugasan Teknisi (PIC)', 'Technician Assignment')}</span>
              <span className="text-[#64748B]">{openSec.tech ? '▴' : '▾'}</span>
            </button>
            {openSec.tech && (
              <div className="p-3.5">
                {activeSpk.teknisi ? (
                  <div className="flex flex-wrap gap-1.5">
                    {activeSpk.teknisi.split(',').map((t) => t.trim()).filter(Boolean).map((name) => (
                      <span key={name} className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-[#0369A1]">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0284C7] text-[10px] font-extrabold text-white">
                          {name.slice(0, 1).toUpperCase()}
                        </span>
                        {name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="font-bold text-[#D97706]">{tr('Belum ada teknisi ditugaskan (Tanpa PIC).', 'No technician assigned yet.')}</p>
                )}
              </div>
            )}
          </div>

          {/* SECTION 4 — WORK PROGRESS & DOWNTIME */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('progress')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>4. {tr('Progres & Downtime Aktual', 'Work Progress & Downtime')}</span>
              <span className="text-[#64748B]">{openSec.progress ? '▴' : '▾'}</span>
            </button>
            {openSec.progress && (
              <div className="space-y-2.5 p-3.5">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#F8FAFC] p-2">
                    <span className="text-[10.5px] text-[#64748B]">Downtime</span>
                    <p className="suqma-kpi-num mt-0.5 font-black text-[#0F172A]">{fmtDur(dtMin, lang)}</p>
                  </div>
                  <div className="rounded-lg bg-[#F8FAFC] p-2">
                    <span className="text-[10.5px] text-[#64748B]">Response</span>
                    <p className="suqma-kpi-num mt-0.5 font-black text-[#0F172A]">{fmtDur(respMin, lang)}</p>
                  </div>
                  <div className="rounded-lg bg-[#F8FAFC] p-2">
                    <span className="text-[10.5px] text-[#64748B]">{isClosed ? 'Repair' : tr('Umur SPK', 'WO Age')}</span>
                    <p className="suqma-kpi-num mt-0.5 font-black text-[#0F172A]">
                      {isClosed ? fmtDur(repairMin, lang) : fmtDur(ageMin, lang)}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                  <div><span className="text-[#64748B]">Stop Mesin:</span> <strong className="text-[#0F172A]">{activeSpk.stop_at ? formatWib(activeSpk.stop_at) : '—'}</strong></div>
                  <div><span className="text-[#64748B]">Siap Produksi:</span> <strong className="text-[#0F172A]">{activeSpk.ready_at ? formatWib(activeSpk.ready_at) : '—'}</strong></div>
                  <div><span className="text-[#64748B]">Mulai Kerja:</span> <strong className="text-[#0F172A]">{activeSpk.start_perbaikan ? formatWib(activeSpk.start_perbaikan) : '—'}</strong></div>
                  <div><span className="text-[#64748B]">Selesai Kerja:</span> <strong className="text-[#0F172A]">{activeSpk.selesai_perbaikan ? formatWib(activeSpk.selesai_perbaikan) : '—'}</strong></div>
                  <div className="col-span-2"><span className="text-[#64748B]">Closed At:</span> <strong className="text-[#0F172A]">{detail?.spk.closed_at ? formatWib(detail.spk.closed_at) : '—'}</strong></div>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 5 — CORRECTIVE ACTION */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('action')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>5. {tr('Tindakan Perbaikan & Root Cause', 'Corrective Action & Root Cause')}</span>
              <span className="text-[#64748B]">{openSec.action ? '▴' : '▾'}</span>
            </button>
            {openSec.action && (
              <div className="space-y-2 p-3.5">
                <div><span className="text-[#64748B]">{tr('Kategori Kegagalan', 'Failure Category')}</span><p className="font-bold text-[#0F172A]">{detail?.spk.failure_category || '—'}</p></div>
                <div><span className="text-[#64748B]">Root Cause</span><p className="font-bold text-[#0F172A]">{detail?.spk.root_cause || '—'}</p></div>
                <div><span className="text-[#64748B]">{tr('Tindakan Perbaikan', 'Action Taken')}</span><p className="whitespace-pre-wrap font-medium text-[#0F172A]">{activeSpk.action || '—'}</p></div>
                <div><span className="text-[#64748B]">{tr('Sparepart Dipakai', 'Spareparts Used')}</span><p className="font-medium text-[#0F172A]">{activeSpk.sparepart_dipakai || '—'}</p></div>
              </div>
            )}
          </div>

          {/* SECTION 6 — SPAREPART & PURCHASING (WHEN NOT FOCUSED AT TOP) */}
          {focusSection !== 'PART' && (
            <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
              <button
                type="button"
                onClick={() => toggleSec('part')}
                className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
              >
                <span>6. {tr('Sparepart & Purchasing (PP / PO)', 'Sparepart & Purchasing (PR / PO)')}</span>
                <span className="text-[#64748B]">{isPartExpanded ? '▴' : '▾'}</span>
              </button>
              {isPartExpanded && (
                <div className="space-y-2 p-3.5">
                  {loading ? (
                    <LoadingSkeleton variant="card" count={1} />
                  ) : !procurement || procurement.items.length === 0 ? (
                    <p className="text-[#64748B]">{tr('Tidak ada PP/PO terhubung ke SPK ini.', 'No PR/PO linked to this SPK.')}</p>
                  ) : (
                    procurement.items.map((it) => (
                      <div key={`p-${it.id_pp}-${it.id_monitoring ?? 0}`} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-[#0F172A]">{it.description}</span>
                          <StatusBadge label={it.workflow_label} tone={it.workflow_tone === 'warn' ? 'warning' : it.workflow_tone} />
                        </div>
                        <p className="mt-1 text-[11px] text-[#475569]">
                          PP: <strong>{it.pp_no}</strong> · PO: <strong>{it.po_no || '—'}</strong> · ETA: <strong>{it.eta_date || '—'}</strong>
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* SECTION 7 — ACTIVITY TIMELINE */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => toggleSec('timeline')}
              className="flex w-full items-center justify-between bg-[#F8FAFC] px-3.5 py-2.5 text-left font-extrabold text-[#0F172A]"
            >
              <span>7. {tr('Riwayat Aktivitas Aktual', 'Activity Timeline')} ({timelineEvents.length})</span>
              <span className="text-[#64748B]">{openSec.timeline ? '▴' : '▾'}</span>
            </button>
            {openSec.timeline && (
              <div className="space-y-2.5 p-3.5">
                {timelineEvents.length === 0 ? (
                  <p className="text-[#64748B]">{tr('Belum ada log aktivitas tambahan.', 'No additional activity logs.')}</p>
                ) : (
                  timelineEvents.map((ev, idx) => (
                    <div key={`${ev.at}-${idx}`} className="flex items-start gap-2.5">
                      <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${ev.tone}`} />
                      <div className="min-w-0">
                        <p className="font-bold text-[#0F172A]">{ev.title}</p>
                        {ev.subtitle && <p className="text-[11px] text-[#475569]">{ev.subtitle}</p>}
                        <p className="text-[10.5px] text-[#64748B]">{formatWib(ev.at)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalDrawer>
  );
}
