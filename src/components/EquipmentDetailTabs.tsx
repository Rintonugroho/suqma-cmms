'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  ActionButton,
  EmptyState,
  KpiCard,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui';
import {
  formatDurationMinutes,
  formatLocaleDate,
  formatLocaleNumber,
  formatPercent,
  resolveOperationalTone,
} from '@/lib/designSystem';
import { buildEquipmentPublicQrUrl } from '@/lib/qrParser';
import { canAccessPurchaseRequest, canExecuteMaintenance } from '@/lib/roles';
import EquipmentDocumentsPanel from '@/components/EquipmentDocumentsPanel';

interface MachineOption {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  op_status?: string;
}

interface MachineProfileData {
  machine: {
    kode_equipment: string;
    equipment: string;
    grup_equipment: string;
    plant: string;
    status_aset: string;
    active_since: string | null;
    lifecycle_note: string | null;
    sub_count: number;
    is_stopped: boolean;
    active_stops: Array<{ id_spk: number; no_spk: number; stop_at: string; masalah: string; teknisi: string | null }>;
  };
  subEquipments: Array<{ kode_sub_equipment: string; sub_equipment: string }>;
  spkHistory: Array<{
    id_spk: number;
    no_spk: number;
    tanggal?: string;
    sub_equipment?: string;
    kondisi?: string;
    kondisi_mesin_saat_lapor?: string;
    masalah?: string;
    action?: string | null;
    tindakan?: string;
    status?: string;
    teknisi?: string | null;
    stop_at?: string | null;
    ready_at?: string | null;
  }>;
  pmHistory: Array<{
    id_jadwal: number;
    date: string;
    sub_equipment?: string;
    kode_task?: string;
    maintenance_task?: string;
    responsible_party?: string;
    status?: string;
  }>;
  nextPm?:
    | Array<{
        date?: string;
        maintenance_task?: string;
        responsible_party?: string;
      }>
    | {
        date?: string;
        maintenance_task?: string;
        responsible_party?: string;
      }
    | null;
}

interface DigitalHistoryData {
  linkedParts: Array<{
    item_id: string;
    descriptions: string;
    category: string;
    unit: string;
    location: string;
    current_stock: number;
    min_stock: number;
    is_critical: boolean;
    sub_equipment: string;
  }>;
  replacementHistory: Array<{
    id_tx: number;
    tx_code: string;
    tx_date: string;
    item_id: string;
    descriptions: string;
    qty: number;
    unit: string;
    no_spk: number | null;
    sub_equipment: string | null;
    technician_name: string | null;
    purpose: string | null;
  }>;
  associatedPr: Array<{
    id_pp: number;
    pp_no: string;
    pp_date: string;
    item_id: string;
    description: string;
    qty: number;
    approval_status: string;
    urgency: string;
  }>;
  pdmReadings: Array<{
    id_jadwal: number;
    date: string;
    sub_equipment?: string;
    kode_task?: string;
    maintenance_task?: string;
    responsible_party?: string;
    status?: string;
    nilai_aktual?: string | number | null;
    satuan_aktual?: string | null;
    comment?: string | null;
    hasil_ukur?: string | number | null;
    satuan?: string | null;
    catatan?: string | null;
  }>;
  analytics: {
    totalSpk: number;
    breakdownFrequency: number;
    totalDowntimeMin: number;
    mttrMinutes: number | null;
    mtbfHours: number | null;
    availabilityPct: number | null;
    repeatedFailures: Array<{ sub_equipment: string; count: number }>;
    maintenanceCostAvailable: boolean;
  };
}

export type DetailTabKey =
  | 'OVERVIEW'
  | 'ACTIVE_SPK'
  | 'HISTORY'
  | 'PM'
  | 'PDM'
  | 'SPAREPART'
  | 'DOCS'
  | 'ANALYTICS';

export interface EquipmentDetailTabsProps {
  initialKode?: string | null;
  initialTab?: DetailTabKey | null;
  initialTabNonce?: number;
  userRole: string;
  isSystemAdmin?: boolean;
  currentUserNames?: string[];
  onOpenSpk?: (noSpk: string, equipment: string) => void;
  onOpenTrend?: (kodeTask: string) => void;
  onOpenQrLabel?: () => void;
  onOpenQrScanner?: () => void;
}

export default function EquipmentDetailTabs({
  initialKode,
  initialTab,
  initialTabNonce = 0,
  userRole,
  isSystemAdmin = false,
  currentUserNames = [],
  onOpenSpk,
  onOpenTrend,
  onOpenQrLabel,
  onOpenQrScanner,
}: EquipmentDetailTabsProps) {
  const { lang, tr } = useAppPreferences();
  const [machines, setMachines] = useState<MachineOption[]>([]);
  const [selectedKode, setSelectedKode] = useState<string>(initialKode || '');
  const [prevInitialKode, setPrevInitialKode] = useState<string | null | undefined>(initialKode);
  const [activeTab, setActiveTab] = useState<DetailTabKey>(initialTab || 'OVERVIEW');
  const [prevTabKey, setPrevTabKey] = useState<string>(`${initialTab || ''}:${initialTabNonce}`);
  const [profile, setProfile] = useState<MachineProfileData | null>(null);
  const [history, setHistory] = useState<DigitalHistoryData | null>(null);
  const [docsCount, setDocsCount] = useState<number | undefined>(undefined);
  const [loadedKode, setLoadedKode] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  if (initialKode !== prevInitialKode) {
    setPrevInitialKode(initialKode);
    if (initialKode) {
      setSelectedKode(initialKode);
      setError('');
    }
  }
  const nextTabKey = `${initialTab || ''}:${initialTabNonce}`;
  if (nextTabKey !== prevTabKey) {
    setPrevTabKey(nextTabKey);
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }

  const allowPr = canAccessPurchaseRequest(userRole, isSystemAdmin);
  const allowExec = canExecuteMaintenance(userRole);

  // Sync bila user memilih mesin baru dari QR Scanner
  const effectiveKode = selectedKode || initialKode || machines[0]?.kode_equipment || '';
  const loading = Boolean(effectiveKode) && loadedKode !== effectiveKode && !error;

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/machines', { signal: controller.signal, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Gagal memuat daftar mesin.'))))
      .then((d) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(d?.data) ? (d.data as MachineOption[]) : [];
        setMachines(rows);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!effectiveKode) return;
    const controller = new AbortController();

    Promise.all([
      fetch(`/api/machines/${encodeURIComponent(effectiveKode)}`, {
        signal: controller.signal,
        cache: 'no-store',
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('Profil mesin tidak ditemukan.')))),
      fetch(`/api/machines/${encodeURIComponent(effectiveKode)}/history`, {
        signal: controller.signal,
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/machines/${encodeURIComponent(effectiveKode)}/documents`, {
        signal: controller.signal,
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([profData, histData, docsData]) => {
        if (controller.signal.aborted) return;
        setProfile(profData as MachineProfileData);
        setHistory(histData as DigitalHistoryData | null);
        setDocsCount(
          docsData && typeof docsData?.counts?.active === 'number'
            ? Number(docsData.counts.active)
            : 0
        );
        setError('');
        setLoadedKode(effectiveKode);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat detail equipment.');
        setLoadedKode(effectiveKode);
      });

    return () => controller.abort();
  }, [effectiveKode]);

  useEffect(() => {
    if (!effectiveKode) return;
    let active = true;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = buildEquipmentPublicQrUrl(effectiveKode, origin);
    QRCode.toDataURL(url, {
      width: 140,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [effectiveKode]);

  const activeSpks = useMemo(
    () =>
      (profile?.spkHistory || []).filter(
        (s) => String(s.status || '').trim().toUpperCase() !== 'CLOSED'
      ),
    [profile?.spkHistory]
  );

  const lastPm = useMemo(() => {
    const done = (profile?.pmHistory || []).find(
      (p) => String(p.status || '').trim().toUpperCase() === 'CLOSED'
    );
    return done || profile?.pmHistory?.[0] || null;
  }, [profile?.pmHistory]);

  const nextPmItem = useMemo(() => {
    const raw = profile?.nextPm;
    if (!raw) return null;
    return Array.isArray(raw) ? (raw[0] ?? null) : raw;
  }, [profile?.nextPm]);

  const machineStatus = useMemo(() => {
    if (!profile) return { label: '—', tone: 'neutral' as const };
    if (profile.machine.is_stopped) return { label: tr('Berhenti (Stop)', 'Stopped'), tone: 'danger' as const };
    if (activeSpks.length > 0) return { label: 'Abnormal', tone: 'warning' as const };
    return { label: tr('Beroperasi', 'Running'), tone: 'success' as const };
  }, [activeSpks.length, profile, tr]);

  const tabs: Array<{ key: DetailTabKey; label: string; count?: number }> = [
    { key: 'OVERVIEW', label: tr('Ringkasan', 'Overview') },
    { key: 'ACTIVE_SPK', label: tr('SPK Aktif', 'Active SPK'), count: activeSpks.length },
    { key: 'HISTORY', label: tr('Riwayat Maintenance', 'Maintenance History'), count: profile?.spkHistory?.length },
    { key: 'PM', label: 'Preventive Maintenance', count: profile?.pmHistory?.length },
    { key: 'PDM', label: 'Predictive Maintenance', count: history?.pdmReadings?.length },
    { key: 'SPAREPART', label: 'Sparepart & BOM', count: history?.linkedParts?.length },
    { key: 'DOCS', label: tr('Dokumen Teknis', 'Technical Documents'), count: docsCount },
    { key: 'ANALYTICS', label: tr('Performa & Analitik', 'Performance Analytics') },
  ];

  return (
    <div className="space-y-4">
      {/* Selector & Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs">
        <div className="flex min-w-[240px] flex-1 flex-wrap items-center gap-3">
          <div>
            <h1 className="text-lg font-bold text-[#0F172A]">
              {tr('Digital Equipment History', 'Digital Equipment History')}
            </h1>
            <p className="text-xs text-[#64748B]">
              {tr(
                'Satu QR permanen per mesin · riwayat SPK, PM, PdM, Sparepart & analitik keandalan',
                'One permanent QR per machine · SPK, PM, PdM, Spareparts & reliability analytics'
              )}
            </p>
          </div>
          <select
            aria-label={tr('Pilih Equipment', 'Select Equipment')}
            value={effectiveKode}
            onChange={(e) => {
              setSelectedKode(e.target.value);
              setError('');
            }}
            className="min-h-[38px] min-w-[240px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A] focus:border-[#0369A1] focus:outline-none"
          >
            {machines.map((m) => (
              <option key={m.kode_equipment} value={m.kode_equipment}>
                {m.kode_equipment} — {m.equipment} ({m.grup_equipment})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenQrScanner && (
            <ActionButton variant="secondary" size="sm" onClick={onOpenQrScanner}>
              {tr('Scan QR Mesin', 'Scan Machine QR')}
            </ActionButton>
          )}
          {onOpenQrLabel && (
            <ActionButton variant="primary" size="sm" onClick={onOpenQrLabel}>
              {tr('Cetak Label QR', 'Print QR Label')}
            </ActionButton>
          )}
        </div>
      </div>

      {loading && <LoadingSkeleton variant="card" count={3} />}

      {error && !loading && (
        <EmptyState
          title={tr('Data equipment tidak tersedia', 'Equipment data unavailable')}
          description={error}
        />
      )}

      {profile && !loading && (
        <>
          {/* EQUIPMENT DETAIL HEADER */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-xs lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#0F172A] px-2.5 py-1 text-xs font-extrabold tracking-wide text-white">
                  {profile.machine.kode_equipment}
                </span>
                <StatusBadge label={machineStatus.label} tone={machineStatus.tone} dot />
                <StatusBadge label={profile.machine.status_aset} tone="info" />
              </div>

              <h2 className="text-xl font-extrabold text-[#0F172A]">
                {profile.machine.equipment}
              </h2>

              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-[#475569] sm:grid-cols-4">
                <div>
                  <span className="text-[#64748B]">{tr('Grup Aset', 'Group')}:</span>{' '}
                  <strong className="text-[#0F172A]">{profile.machine.grup_equipment || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">{tr('Lokasi / Plant', 'Plant / Location')}:</span>{' '}
                  <strong className="text-[#0F172A]">{profile.machine.plant || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Sub-Equipment:</span>{' '}
                  <strong className="text-[#0F172A]">{profile.machine.sub_count}</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">{tr('Aktif Sejak', 'Active Since')}:</span>{' '}
                  <strong className="text-[#0F172A]">
                    {formatLocaleDate(profile.machine.active_since, lang)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Manufacturer:</span>{' '}
                  <strong className="text-[#0F172A]">N/A</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Model / Serial No.:</span>{' '}
                  <strong className="text-[#0F172A]">N/A</strong>
                </div>
              </div>
            </div>

            {/* Permanent Equipment QR Badge */}
            <div className="flex shrink-0 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3">
              {qrDataUrl ? (
                <Image
                  src={qrDataUrl}
                  alt={`QR ${profile.machine.kode_equipment}`}
                  width={84}
                  height={84}
                  unoptimized
                  className="h-[84px] w-[84px] rounded-lg border border-slate-200 bg-white p-1"
                />
              ) : (
                <div className="h-[84px] w-[84px] animate-pulse rounded-lg bg-slate-200" />
              )}
              <div className="text-xs">
                <p className="font-bold text-[#0F172A]">QR Permanen</p>
                <p className="text-[11px] text-[#64748B]">{profile.machine.kode_equipment}</p>
                {allowExec && (
                  <a
                    href={buildEquipmentPublicQrUrl(profile.machine.kode_equipment)}
                    className="mt-1.5 inline-block text-[11px] font-semibold text-[#0369A1] hover:underline"
                  >
                    + {tr('Buat SPK Mesin Ini', 'Create WO')}
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* 8 TABS BAR */}
          <div className="flex gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1.5">
            {tabs.map((tab) => {
              const isAct = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    isAct
                      ? 'bg-[#0369A1] text-white shadow-xs'
                      : 'text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        isAct ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* TAB CONTENT */}
          {activeTab === 'OVERVIEW' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  title="Availability (90h)"
                  value={formatPercent(history?.analytics.availabilityPct, lang, 1, 'N/A')}
                  valueTone="success"
                />
                <KpiCard
                  title="MTTR"
                  value={formatDurationMinutes(history?.analytics.mttrMinutes, lang, {
                    compact: true,
                    fallback: 'N/A',
                  })}
                />
                <KpiCard
                  title="MTBF"
                  value={
                    history?.analytics.mtbfHours != null
                      ? `${formatLocaleNumber(history.analytics.mtbfHours, lang)} ${tr('jam', 'hr')}`
                      : 'N/A'
                  }
                />
                <KpiCard
                  title={tr('Total Downtime', 'Total Downtime')}
                  value={formatDurationMinutes(history?.analytics.totalDowntimeMin, lang, {
                    compact: true,
                    fallback: '0 mnt',
                  })}
                  subtitle={`${history?.analytics.breakdownFrequency ?? 0} ${tr('kejadian', 'events')}`}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {tr('Daftar Sub-Equipment', 'Sub-Equipments')} ({profile.subEquipments.length})
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {profile.subEquipments.map((sub) => (
                      <span
                        key={sub.kode_sub_equipment}
                        className="rounded-md border border-[#E2E8F0] bg-[#F5F7FA] px-2.5 py-1 text-xs font-medium text-[#0F172A]"
                      >
                        {sub.sub_equipment}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {tr('Status PM & Catatan Siklus Aset', 'PM Status & Asset Notes')}
                  </h3>
                  <dl className="mt-2.5 space-y-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">{tr('PM Terakhir', 'Last PM')}</dt>
                      <dd className="font-semibold text-[#0F172A]">
                        {lastPm ? `${formatLocaleDate(lastPm.date, lang)} (${lastPm.status})` : 'N/A'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">{tr('PM Berikutnya', 'Next PM')}</dt>
                      <dd className="font-semibold text-[#0F172A]">
                        {nextPmItem?.date
                          ? `${formatLocaleDate(nextPmItem.date, lang)}${nextPmItem.maintenance_task ? ` · ${nextPmItem.maintenance_task}` : ''}`
                          : 'N/A'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#64748B]">{tr('Catatan Siklus Aset', 'Lifecycle Note')}</dt>
                      <dd className="font-medium text-[#475569]">
                        {profile.machine.lifecycle_note || '—'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ACTIVE_SPK' && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
              {activeSpks.length === 0 ? (
                <EmptyState
                  title={tr('Tidak ada SPK aktif pada mesin ini', 'No active work orders on this equipment')}
                  description={tr('Mesin tidak memiliki tiket perbaikan yang terbuka.', 'This equipment has no open corrective work orders.')}
                />
              ) : (
                <div className="divide-y divide-[#E2E8F0]">
                  {activeSpks.map((spk) => {
                    const spkKondisi = spk.kondisi_mesin_saat_lapor || spk.kondisi;
                    return (
                    <div key={spk.id_spk} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-[#0369A1]">#SPK-{spk.no_spk}</span>
                          <StatusBadge label={spk.status || 'OPEN'} tone={resolveOperationalTone(spk.status)} />
                          {spkKondisi && (
                            <StatusBadge label={spkKondisi} tone={resolveOperationalTone(spkKondisi)} />
                          )}
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#0F172A]">{spk.masalah || '—'}</p>
                        <p className="text-xs text-[#64748B]">
                          {spk.sub_equipment || '—'} · PIC: {spk.teknisi || tr('Belum ada', 'Unassigned')}
                        </p>
                      </div>
                      {onOpenSpk && (
                        <ActionButton
                          size="sm"
                          variant="secondary"
                          onClick={() => onOpenSpk(String(spk.no_spk), profile.machine.equipment)}
                        >
                          {tr('Buka SPK', 'Open SPK')}
                        </ActionButton>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'HISTORY' && (
            <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              {profile.spkHistory.length === 0 ? (
                <div className="p-4">
                  <EmptyState title={tr('Belum ada riwayat SPK', 'No maintenance history recorded')} />
                </div>
              ) : (
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-slate-50">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">SPK</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">Sub-Equipment</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">{tr('Keluhan & Tindakan', 'Issue & Action')}</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">PIC</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {profile.spkHistory.slice(0, 40).map((s) => (
                      <tr key={s.id_spk} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-bold text-[#0369A1]">
                          <button
                            type="button"
                            onClick={() => onOpenSpk?.(String(s.no_spk), profile.machine.equipment)}
                            className="hover:underline"
                          >
                            #SPK-{s.no_spk}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5 text-[#0F172A]">{s.sub_equipment || '—'}</td>
                        <td className="max-w-md px-3.5 py-2.5">
                          <p className="font-medium text-[#0F172A]">{s.masalah || '—'}</p>
                          {(s.action || s.tindakan) && (
                            <p className="mt-0.5 text-[11px] text-[#64748B]">{s.action || s.tindakan}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-[#475569]">{s.teknisi || '—'}</td>
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <StatusBadge label={s.status || '—'} tone={resolveOperationalTone(s.status)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'PM' && (
            <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
              {profile.pmHistory.length === 0 ? (
                <div className="p-4">
                  <EmptyState title={tr('Belum ada jadwal PM untuk mesin ini', 'No PM records for this machine')} />
                </div>
              ) : (
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-slate-50">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">{tr('Tanggal', 'Date')}</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">Task</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">PIC</th>
                      <th className="px-3.5 py-2.5 font-semibold text-[#475569]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {profile.pmHistory.slice(0, 40).map((pm) => (
                      <tr key={pm.id_jadwal} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3.5 py-2.5 font-semibold text-[#0F172A]">
                          {formatLocaleDate(pm.date, lang)}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <p className="font-semibold text-[#0F172A]">{pm.maintenance_task || '—'}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {pm.sub_equipment || '—'} {pm.kode_task ? `· ${pm.kode_task}` : ''}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-[#475569]">
                          {pm.responsible_party || '—'}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <StatusBadge label={pm.status || 'Open'} tone={resolveOperationalTone(pm.status)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'PDM' && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
              {!history?.pdmReadings?.length ? (
                <EmptyState
                  title={tr('Belum ada data pengukuran Predictive Maintenance (PdM)', 'No Predictive Maintenance measurements yet')}
                  description={tr(
                    'Pengukuran temperatur, vibrasi, arus, dan parameter PdM berbasis titik inspeksi QR akan tampil otomatis di sini beserta tren historisnya setelah pencatatan PM/PdM dilakukan.',
                    'Temperature, vibration, current, and QR-linked PdM inspection values will appear here with historical trends once recorded.'
                  )}
                />
              ) : (
                <div className="divide-y divide-[#E2E8F0]">
                  {history.pdmReadings.slice(0, 25).map((r) => {
                    const readingValue = r.nilai_aktual ?? r.hasil_ukur;
                    const readingUnit = r.satuan_aktual || r.satuan || '';
                    const readingComment = r.comment || r.catatan || '';
                    return (
                    <div key={r.id_jadwal} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          {r.maintenance_task || r.kode_task || 'Inspeksi'}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {formatLocaleDate(r.date, lang)} · {r.sub_equipment || '—'} · PIC: {r.responsible_party || '—'}
                        </p>
                        {readingComment && (
                          <p className="mt-0.5 text-[11px] text-[#475569]">{readingComment}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {readingValue != null && String(readingValue).trim() !== '' && (
                          <span className="rounded-md bg-sky-50 px-2 py-1 font-bold text-[#0369A1]">
                            {String(readingValue)} {readingUnit}
                          </span>
                        )}
                        <StatusBadge label={r.status || 'Open'} tone={resolveOperationalTone(r.status)} />
                        {onOpenTrend && r.kode_task && (
                          <ActionButton size="sm" variant="secondary" onClick={() => onOpenTrend(r.kode_task!)}>
                            {tr('Tren', 'Trend')}
                          </ActionButton>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'SPAREPART' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  {tr('Daftar Sparepart & BOM Terkait', 'Linked Spareparts & BOM')} ({history?.linkedParts?.length ?? 0})
                </h3>
                {!history?.linkedParts?.length ? (
                  <p className="mt-2 text-xs text-[#64748B]">
                    {tr('Belum ada part yang dipetakan ke equipment ini di master katalog.', 'No parts mapped to this equipment yet.')}
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead className="border-b border-[#E2E8F0] bg-slate-50">
                        <tr>
                          <th className="px-3 py-2 font-semibold text-[#475569]">Item ID</th>
                          <th className="px-3 py-2 font-semibold text-[#475569]">{tr('Deskripsi', 'Description')}</th>
                          <th className="px-3 py-2 font-semibold text-[#475569]">{tr('Lokasi', 'Location')}</th>
                          <th className="px-3 py-2 text-right font-semibold text-[#475569]">{tr('Stok / Min', 'Stock / Min')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {history.linkedParts.map((p) => (
                          <tr key={p.item_id}>
                            <td className="whitespace-nowrap px-3 py-2 font-bold text-[#0369A1]">{p.item_id}</td>
                            <td className="px-3 py-2 text-[#0F172A]">{p.descriptions}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-[#64748B]">{p.location || '—'}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-[#0F172A]">
                              {p.current_stock} / {p.min_stock} {p.unit}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <h3 className="text-sm font-bold text-[#0F172A]">
                  {tr('Riwayat Penggantian & Konsumsi Part', 'Replacement & Consumption History')} ({history?.replacementHistory?.length ?? 0})
                </h3>
                {!history?.replacementHistory?.length ? (
                  <p className="mt-2 text-xs text-[#64748B]">
                    {tr('Belum ada transaksi pengeluaran sparepart untuk mesin ini.', 'No sparepart issue transactions recorded for this equipment.')}
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-[#E2E8F0]">
                    {history.replacementHistory.slice(0, 20).map((tx) => (
                      <div key={tx.id_tx} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#0F172A]">
                            {tx.item_id} — {tx.descriptions}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {formatLocaleDate(tx.tx_date, lang)} · {tx.technician_name || '—'}
                            {tx.no_spk ? ` · #SPK-${tx.no_spk}` : ''}
                          </p>
                        </div>
                        <span className="font-bold text-[#0F172A]">
                          -{tx.qty} {tx.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'DOCS' && (
            <EquipmentDocumentsPanel
              kodeEquipment={profile.machine.kode_equipment}
              equipmentName={profile.machine.equipment}
              subEquipments={profile.subEquipments}
              userRole={userRole}
              isSystemAdmin={isSystemAdmin}
              currentUserNames={currentUserNames}
              onCountChanged={setDocsCount}
            />
          )}

          {activeTab === 'ANALYTICS' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard
                  title="Availability (90h)"
                  value={formatPercent(history?.analytics.availabilityPct, lang, 1, 'N/A')}
                  valueTone="success"
                />
                <KpiCard
                  title="MTTR"
                  value={formatDurationMinutes(history?.analytics.mttrMinutes, lang, { compact: true, fallback: 'N/A' })}
                />
                <KpiCard
                  title="MTBF"
                  value={
                    history?.analytics.mtbfHours != null
                      ? `${formatLocaleNumber(history.analytics.mtbfHours, lang)} ${tr('jam', 'hr')}`
                      : 'N/A'
                  }
                />
                <KpiCard
                  title={tr('Biaya Maintenance', 'Maintenance Cost')}
                  value="N/A"
                  subtitle={tr('Menunggu integrasi harga satuan PO', 'Pending unit-cost integration')}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    {tr('Gangguan Berulang (Repeated Failure)', 'Repeated Failure Analysis')}
                  </h3>
                  {!history?.analytics.repeatedFailures?.length ? (
                    <p className="mt-2 text-xs text-[#64748B]">
                      {tr('Tidak terdeteksi sub-equipment dengan gangguan berulang (>= 2 kali).', 'No repeated failure pattern (>= 2 occurrences) detected.')}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {history.analytics.repeatedFailures.map((rf) => (
                        <div key={rf.sub_equipment} className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#0F172A]">{rf.sub_equipment}</span>
                          <StatusBadge label={`${rf.count}x`} tone={rf.count >= 4 ? 'danger' : 'warning'} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {allowPr && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      {tr('Purchase Request (PP) Terkait', 'Associated Purchase Requests')} ({history?.associatedPr?.length ?? 0})
                    </h3>
                    {!history?.associatedPr?.length ? (
                      <p className="mt-2 text-xs text-[#64748B]">
                        {tr('Belum ada pengajuan PP terkait mesin ini.', 'No purchase requests linked to this machine.')}
                      </p>
                    ) : (
                      <div className="mt-3 divide-y divide-[#E2E8F0]">
                        {history.associatedPr.slice(0, 8).map((pr) => (
                          <div key={pr.id_pp} className="flex items-center justify-between gap-2 py-2 text-xs">
                            <div className="min-w-0">
                              <p className="truncate font-bold text-[#0F172A]">{pr.pp_no}</p>
                              <p className="truncate text-[11px] text-[#64748B]">
                                {pr.item_id} · {pr.description} (Qty {pr.qty})
                              </p>
                            </div>
                            <StatusBadge label={pr.approval_status} tone={resolveOperationalTone(pr.approval_status)} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
