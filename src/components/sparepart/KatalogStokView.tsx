'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { BottomSheet, EmptyState, LoadingSkeleton, ModalDrawer } from '@/components/ui';
import {
  fmtNum,
  fmtShortDate,
  PaginationBar,
  SP_TYPO,
  SparepartKpiCard,
  SparepartPageHeader,
  SpIcon,
  StatusPill,
  type EquipOption,
  type PartRow,
  type PillTone,
  type PoRow,
  type SummaryData,
  type TxRow,
} from '@/components/sparepart/SparepartUiKit';
import {
  NextcloudPhotoSyncModal,
  PartPhotoLightbox,
  PartPhotoPanel,
  PartThumb,
  type PartPhotoMetaUpdate,
} from '@/components/sparepart/PartPhotoWidgets';

export interface KatalogStokViewProps {
  parts: PartRow[];
  summary: SummaryData;
  loading: boolean;
  busy: boolean;
  partQuery: string;
  onChangeQuery: (q: string) => void;
  partCat: string;
  onChangeCat: (c: string) => void;
  partStatus: string;
  onChangeStatus: (s: string) => void;
  partEquip: string;
  onChangeEquip: (e: string) => void;
  showInactive: boolean;
  onChangeShowInactive: (v: boolean) => void;
  equipOptions: EquipOption[];
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (p: number) => void;
  allowInv: boolean;
  allowOut: boolean;
  allowCreatePr: boolean;
  allowEditPart: boolean;
  allowRegisterPart: boolean;
  allowPartExcelAdmin: boolean;
  allowPoTab: boolean;
  onOpenImportExcel: () => void;
  onOpenAddPart: () => void;
  onOpenEditPart: (part: PartRow) => void;
  onTogglePartActive: (part: PartRow) => void;
  onQuickTx: (part: PartRow, type: 'IN' | 'OUT') => void;
  onQuickPr: (part: PartRow) => void;
  onOpenScanner: () => void;
  selectedDetailPart: PartRow | null;
  onSelectDetailPart: (part: PartRow | null) => void;
  onPartPhotoChanged: (itemId: string, meta: PartPhotoMetaUpdate) => void;
  onPhotosSynced: () => void;
}

function getStockVisual(p: PartRow, tr: (id: string, en: string) => string): {
  label: string;
  tone: PillTone;
  icon: 'checkCircle' | 'alertTriangle' | 'xCircle' | 'settings' | 'box';
  isLow: boolean;
  isOut: boolean;
  isService: boolean;
} {
  const isService = p.category.toUpperCase() === 'SERVICE';
  if (p.aktif === false) {
    return { label: tr('Nonaktif', 'Inactive'), tone: 'slate', icon: 'xCircle', isLow: false, isOut: false, isService };
  }
  if (isService) {
    return { label: tr('Jasa / BAST', 'Service'), tone: 'purple', icon: 'settings', isLow: false, isOut: false, isService: true };
  }
  if (p.current_stock <= 0) {
    return { label: tr('Habis', 'Out of Stock'), tone: 'red', icon: 'xCircle', isLow: false, isOut: true, isService: false };
  }
  if (p.min_stock > 0 && p.current_stock <= p.min_stock) {
    return { label: tr('Menipis', 'Low Stock'), tone: 'amber', icon: 'alertTriangle', isLow: true, isOut: false, isService: false };
  }
  return { label: tr('Aman', 'In Stock'), tone: 'green', icon: 'checkCircle', isLow: false, isOut: false, isService: false };
}

export default function KatalogStokView(props: KatalogStokViewProps) {
  const { lang, tr } = useAppPreferences();
  const {
    parts,
    summary,
    loading,
    busy,
    partQuery,
    onChangeQuery,
    partCat,
    onChangeCat,
    partStatus,
    onChangeStatus,
    partEquip,
    onChangeEquip,
    showInactive,
    onChangeShowInactive,
    equipOptions,
    page,
    totalPages,
    totalItems,
    onPageChange,
    allowInv,
    allowOut,
    allowCreatePr,
    allowEditPart,
    allowRegisterPart,
    allowPartExcelAdmin,
    allowPoTab,
    onOpenImportExcel,
    onOpenAddPart,
    onOpenEditPart,
    onTogglePartActive,
    onQuickTx,
    onQuickPr,
    onOpenScanner,
    selectedDetailPart,
    onSelectDetailPart,
    onPartPhotoChanged,
    onPhotosSynced,
  } = props;
  const canManagePhoto = allowInv || allowRegisterPart || allowEditPart;

  const [moreFilterOpen, setMoreFilterOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null);
  const [lightboxPart, setLightboxPart] = useState<PartRow | null>(null);
  const [syncPhotoOpen, setSyncPhotoOpen] = useState(false);
  const activeLightboxPart = lightboxPart
    ? parts.find((x) => x.item_id === lightboxPart.item_id) ||
      (selectedDetailPart?.item_id === lightboxPart.item_id ? selectedDetailPart : lightboxPart)
    : null;

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTx, setDetailTx] = useState<TxRow[]>([]);
  const [detailPo, setDetailPo] = useState<PoRow[]>([]);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (!selectedDetailPart) return;
    const controller = new AbortController();
    const itemId = selectedDetailPart.item_id;

    const timer = window.setTimeout(() => {
      setDetailLoading(true);
      const txReq = fetch(
        `/api/sparepart/transactions?item_id=${encodeURIComponent(itemId)}&limit=10`,
        { signal: controller.signal, cache: 'no-store' }
      )
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .catch(() => ({ data: [] }));

      const poReq = allowPoTab
        ? fetch(`/api/sparepart/po?item_id=${encodeURIComponent(itemId)}&limit=8`, {
            signal: controller.signal,
            cache: 'no-store',
          })
            .then((r) => (r.ok ? r.json() : { data: [] }))
            .catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] });

      void Promise.all([txReq, poReq])
        .then(([txRes, poRes]) => {
          if (controller.signal.aborted) return;
          setDetailTx(Array.isArray(txRes.data) ? (txRes.data as TxRow[]) : []);
          setDetailPo(Array.isArray(poRes.data) ? (poRes.data as PoRow[]) : []);
        })
        .finally(() => {
          if (!controller.signal.aborted) setDetailLoading(false);
        });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedDetailPart, allowPoTab]);

  const hasActiveFilters =
    partQuery.trim() !== '' ||
    partCat !== 'ALL' ||
    partStatus !== 'ALL' ||
    partEquip !== 'ALL' ||
    showInactive;

  function resetFilters() {
    onChangeQuery('');
    onChangeCat('ALL');
    onChangeStatus('ALL');
    onChangeEquip('ALL');
    onChangeShowInactive(false);
  }

  return (
    <div className="space-y-4">
      <div className="hidden md:block">
        <SparepartPageHeader
          title={tr('Katalog & Stok', 'Catalog & Stock')}
          actions={
            <>
              <button
                type="button"
                onClick={onOpenScanner}
                className={SP_TYPO.btnSecondary}
              >
                <SpIcon name="qr" className="h-4 w-4 text-[#0284C7]" />
                <span>{tr('Scan QR', 'Scan QR')}</span>
              </button>
              {canManagePhoto && (
                <button
                  type="button"
                  onClick={() => setSyncPhotoOpen(true)}
                  className={SP_TYPO.btnSecondary}
                  title={tr('Tautkan foto massal dari folder Nextcloud', 'Link bulk photos from Nextcloud folder')}
                >
                  <span>☁️</span>
                  <span>{tr('Sync Foto', 'Sync Photos')}</span>
                </button>
              )}
              {allowPartExcelAdmin && (
                <button
                  type="button"
                  data-testid="btn-import-part-excel"
                  onClick={onOpenImportExcel}
                  className={SP_TYPO.btnOutlineBlue}
                >
                  <SpIcon name="download" className="h-4 w-4" />
                  <span>{tr('Impor Excel', 'Import Excel')}</span>
                </button>
              )}
              {allowRegisterPart && (
                <button
                  type="button"
                  onClick={onOpenAddPart}
                  className={SP_TYPO.btnPrimary}
                >
                  <SpIcon name="plus" className="h-4 w-4" />
                  <span>{tr('Tambah Part', 'Add Part')}</span>
                </button>
              )}
            </>
          }
        />
      </div>

      <div className="flex items-center justify-between gap-2 md:hidden">
        <h1 className={SP_TYPO.pageTitleMobile}>{tr('Katalog & Stok', 'Catalog & Stock')}</h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenScanner}
            aria-label={tr('Scan QR Barang', 'Scan Part QR')}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1]"
          >
            <SpIcon name="qr" className="h-5 w-5" />
          </button>
          {allowRegisterPart && (
            <button
              type="button"
              onClick={onOpenAddPart}
              className="inline-flex h-10 items-center gap-1 rounded-xl bg-[#0284C7] px-3 text-[13px] font-semibold text-white"
            >
              <SpIcon name="plus" className="h-4 w-4" />
              <span>{tr('Part', 'Part')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="hidden gap-3 sm:grid sm:grid-cols-2 lg:grid-cols-4">
        <SparepartKpiCard
          label={tr('Item aktif', 'Active items')}
          value={fmtNum(summary.total_items ?? null, lang)}
          icon="layers"
          tone="blue"
          active={partStatus === 'ALL'}
          onClick={() => onChangeStatus('ALL')}
        />
        <SparepartKpiCard
          label={tr('Stok menipis', 'Low stock')}
          value={fmtNum(summary.low_stock ?? null, lang)}
          icon="alertTriangle"
          tone="amber"
          active={partStatus === 'LOW'}
          onClick={() => onChangeStatus(partStatus === 'LOW' ? 'ALL' : 'LOW')}
        />
        <SparepartKpiCard
          label={tr('Stok habis', 'Out of stock')}
          value={fmtNum(summary.out_of_stock ?? null, lang)}
          icon="xCircle"
          tone="red"
          active={partStatus === 'OUT'}
          onClick={() => onChangeStatus(partStatus === 'OUT' ? 'ALL' : 'OUT')}
        />
        <SparepartKpiCard
          label={tr('Part kritis', 'Critical parts')}
          value={fmtNum(summary.critical_items ?? null, lang)}
          icon="settings"
          tone="blue"
          active={partStatus === 'CRITICAL'}
          onClick={() => onChangeStatus(partStatus === 'CRITICAL' ? 'ALL' : 'CRITICAL')}
        />
      </div>

      <div className={`hidden md:block overflow-hidden ${SP_TYPO.card}`}>
        <div className="space-y-2.5 border-b border-[#E2E8F0] p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[260px] flex-1">
              <SpIcon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
              />
              <input
                type="text"
                value={partQuery}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder={tr('Cari kode, nama part, atau rak', 'Search code, part name, or rack')}
                className={`w-full pl-9 pr-8 ${SP_TYPO.inputDesktop}`}
              />
              {partQuery && (
                <button
                  type="button"
                  onClick={() => onChangeQuery('')}
                  aria-label={tr('Hapus pencarian', 'Clear search')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#94A3B8] hover:text-[#334155]"
                >
                  <SpIcon name="x" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={partCat}
              onChange={(e) => onChangeCat(e.target.value)}
              aria-label={tr('Kategori', 'Category')}
              className={`min-w-[150px] ${SP_TYPO.selectDesktop}`}
            >
              <option value="ALL">{tr('Kategori', 'All Categories')}</option>
              <option value="MECHANICAL">MECHANICAL</option>
              <option value="ELECTRICAL">ELECTRICAL</option>
              <option value="CONSUMABLE">CONSUMABLE</option>
              <option value="SERVICE">{tr('Jasa / Service', 'Service')}</option>
            </select>

            <select
              value={partStatus}
              onChange={(e) => onChangeStatus(e.target.value)}
              aria-label={tr('Status stok', 'Stock status')}
              className={`min-w-[155px] ${SP_TYPO.selectDesktop}`}
            >
              <option value="ALL">{tr('Status stok', 'All Stock Status')}</option>
              <option value="LOW">{tr('Stok Menipis', 'Low Stock')}</option>
              <option value="OUT">{tr('Stok Habis (0)', 'Out of Stock (0)')}</option>
              <option value="CRITICAL">{tr('Part Kritis', 'Critical Parts')}</option>
              <option value="NO_PHOTO">
                {tr('Belum Ada Foto', 'No Photo')}
                {typeof summary.without_photo === 'number' ? ` (${summary.without_photo})` : ''}
              </option>
              <option value="HAS_PHOTO">
                {tr('Sudah Ada Foto', 'Has Photo')}
                {typeof summary.with_photo === 'number' ? ` (${summary.with_photo})` : ''}
              </option>
            </select>

            <button
              type="button"
              onClick={() => setMoreFilterOpen((v) => !v)}
              aria-label={tr('Filter lanjutan', 'Advanced filters')}
              className={`inline-flex h-10 items-center gap-1.5 rounded-[9px] border px-3 text-[13px] font-semibold transition ${
                moreFilterOpen || partEquip !== 'ALL' || showInactive
                  ? 'border-[#0284C7] bg-[#F0F9FF] text-[#0369A1]'
                  : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-slate-50'
              }`}
            >
              <SpIcon name="filter" className="h-4 w-4" />
              {(partEquip !== 'ALL' || showInactive) && (
                <span className="h-2 w-2 rounded-full bg-[#0284C7]" />
              )}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-10 rounded-[9px] px-2.5 text-[13px] font-semibold text-[#0284C7] hover:bg-sky-50"
              >
                {tr('Reset', 'Reset')}
              </button>
            )}
          </div>

          {moreFilterOpen && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-semibold text-[#475569]">{tr('Mesin:', 'Equipment:')}</span>
                <select
                  value={partEquip}
                  onChange={(e) => onChangeEquip(e.target.value)}
                  className="h-9 max-w-[260px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] font-medium text-[#334155]"
                >
                  <option value="ALL">{tr('Semua Mesin', 'All Equipment')}</option>
                  <option value="SMP-GEN">GENERAL</option>
                  {equipOptions.map((eq) => (
                    <option key={eq.kode_equipment} value={eq.kode_equipment}>
                      {eq.equipment} ({eq.kode_equipment})
                    </option>
                  ))}
                </select>
              </div>
              {allowEditPart && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[#334155]">
                  <input
                    type="checkbox"
                    checked={showInactive}
                    onChange={(e) => onChangeShowInactive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
                  />
                  <span>{tr('Tampilkan item nonaktif', 'Show inactive items')}</span>
                </label>
              )}
            </div>
          )}
        </div>

        {loading && parts.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="row" count={6} />
          </div>
        ) : parts.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={tr('Tidak ada sparepart ditemukan', 'No spareparts found')}
              description={tr(
                'Coba ubah kata kunci pencarian atau reset filter untuk menampilkan seluruh katalog.',
                'Try adjusting your search keywords or reset filters.'
              )}
              action={
                hasActiveFilters ? (
                  <button type="button" onClick={resetFilters} className={SP_TYPO.btnSecondary}>
                    {tr('Reset Filter', 'Reset Filters')}
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div ref={menuContainerRef} className={`overflow-x-auto transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className={`border-b border-[#E2E8F0] bg-[#F8FAFC] ${SP_TYPO.tableHead}`}>
                  <th className="px-5 py-3">{tr('Sparepart', 'Sparepart')}</th>
                  <th className="w-[180px] px-4 py-3">{tr('Mesin', 'Equipment')}</th>
                  <th className="w-[110px] px-4 py-3 text-right">{tr('Stok', 'Stock')}</th>
                  <th className="w-[80px] px-4 py-3 text-right">{tr('Min.', 'Min.')}</th>
                  <th className="w-[140px] px-4 py-3">{tr('Status', 'Status')}</th>
                  <th className="w-[140px] px-5 py-3 text-right">{tr('Aksi', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6]">
                {parts.map((p) => {
                  const st = getStockVisual(p, tr);
                  const isInactive = p.aktif === false;
                  const menuOpen = openMenuId === p.item_id;
                  const equipDisplay = p.equipment || 'GENERAL';
                  const multiCount = Array.isArray(p.usages) && p.usages.length > 1 ? p.usages.length : 0;

                  return (
                    <tr
                      key={p.item_id}
                      className={`transition hover:bg-[#F8FAFC] ${isInactive ? 'opacity-65' : ''}`}
                    >
                      <td className="px-5 py-3 align-middle">
                        <div className="flex items-center gap-3">
                          <PartThumb
                            part={p}
                            size="sm"
                            canManagePhoto={canManagePhoto}
                            onClick={() => setLightboxPart(p)}
                          />
                          <button
                            type="button"
                            onClick={() => onSelectDetailPart(p)}
                            className="group block min-w-0 max-w-[320px] text-left"
                          >
                            <p className={`line-clamp-2 group-hover:text-[#0284C7] ${SP_TYPO.partName}`}>
                              {p.descriptions}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className={`font-mono ${SP_TYPO.itemId}`}>{p.item_id}</span>
                              {p.location && (
                                <span className="text-[11.5px] text-[#64748B]">· Rak {p.location}</span>
                              )}
                              {!st.isService && p.is_critical && (
                                <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.2 text-[10.5px] font-bold text-[#DC2626]">
                                  {tr('Kritis', 'Critical')}
                                </span>
                              )}
                            </div>
                          </button>
                        </div>
                      </td>

                      <td className={`px-4 py-3 align-middle ${SP_TYPO.tableCell}`}>
                        <span className="block max-w-[175px] truncate font-medium text-[#334155]" title={equipDisplay}>
                          {equipDisplay}
                        </span>
                        {multiCount > 0 && (
                          <span className="text-[11px] font-medium text-[#0284C7]">
                            {multiCount} {tr('mesin', 'machines')}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right align-middle tabular-nums">
                        {st.isService ? (
                          <span className="text-[12.5px] font-semibold text-[#64748B]">Non-stok</span>
                        ) : (
                          <span
                            className={`text-[14px] font-bold ${
                              st.isOut
                                ? 'text-[#DC2626]'
                                : st.isLow
                                  ? 'text-[#B45309]'
                                  : 'text-[#0F172A]'
                            }`}
                          >
                            {fmtNum(p.current_stock, lang)}{' '}
                            <span className="text-[12.5px] font-medium text-[#64748B]">{p.unit}</span>
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right align-middle text-[13.5px] font-medium tabular-nums text-[#475569]">
                        {st.isService ? '—' : fmtNum(p.min_stock, lang)}
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                      </td>

                      <td className="px-5 py-3 text-right align-middle">
                        <div className="relative inline-flex items-center justify-end gap-1.5">
                          {!isInactive && allowCreatePr && (st.isLow || st.isOut) && (
                            <button
                              type="button"
                              onClick={() => onQuickPr(p)}
                              className="inline-flex h-8 items-center rounded-lg border border-[#7DD3FC] bg-[#F0F9FF] px-2.5 text-[12px] font-bold text-[#0369A1] transition hover:bg-sky-100"
                            >
                              + PP
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setOpenMenuId(menuOpen ? null : p.item_id)}
                            aria-label={tr('Menu aksi lainnya', 'More actions')}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] transition hover:bg-slate-100 hover:text-[#0F172A]"
                          >
                            <SpIcon name="more" className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <div className="absolute right-0 top-9 z-30 w-48 rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-left shadow-xl">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onSelectDetailPart(p);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#0F172A] hover:bg-slate-50"
                              >
                                <SpIcon name="eye" className="h-4 w-4 text-[#64748B]" />
                                <span>{tr('Detail & Riwayat', 'Detail & History')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setLightboxPart(p);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#0369A1] hover:bg-sky-50"
                              >
                                <span className="w-4 text-center">📷</span>
                                <span>{p.photo_path ? tr('Lihat / Ganti Foto', 'View / Replace Photo') : tr('Tambah Foto', 'Add Photo')}</span>
                              </button>
                              {!isInactive && !st.isService && allowInv && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onQuickTx(p, 'IN');
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#059669] hover:bg-emerald-50"
                                >
                                  <SpIcon name="arrowIn" className="h-4 w-4" />
                                  <span>{tr('Barang Masuk (IN)', 'Stock In (IN)')}</span>
                                </button>
                              )}
                              {!isInactive && !st.isService && allowOut && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onQuickTx(p, 'OUT');
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#DC2626] hover:bg-rose-50"
                                >
                                  <SpIcon name="arrowOut" className="h-4 w-4" />
                                  <span>{tr('Barang Keluar (OUT)', 'Stock Out (OUT)')}</span>
                                </button>
                              )}
                              {!isInactive && allowCreatePr && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onQuickPr(p);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#0369A1] hover:bg-sky-50"
                                >
                                  <SpIcon name="plus" className="h-4 w-4" />
                                  <span>{st.isService ? tr('Ajukan PP Jasa', 'Create Service PR') : tr('Buat PP', 'Create PR')}</span>
                                </button>
                              )}
                              {allowEditPart && (
                                <>
                                  <div className="my-1 h-px bg-[#E2E8F0]" />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      onOpenEditPart(p);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#334155] hover:bg-slate-50"
                                  >
                                    <SpIcon name="edit" className="h-4 w-4 text-[#64748B]" />
                                    <span>{tr('Edit Sparepart', 'Edit Sparepart')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      onTogglePartActive(p);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[#DC2626] hover:bg-rose-50"
                                  >
                                    <SpIcon name="xCircle" className="h-4 w-4" />
                                    <span>{isInactive ? tr('Aktifkan', 'Activate') : tr('Nonaktifkan', 'Deactivate')}</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={page}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={30}
          currentCount={parts.length}
          unitLabel="item"
          onPageChange={onPageChange}
        />
      </div>

      <div className="space-y-3 md:hidden">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <SpIcon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
            />
            <input
              type="text"
              value={partQuery}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder={tr('Cari kode, nama part, atau rak', 'Search code, part, or rack')}
              className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-white pl-9 pr-3 text-[16px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0284C7] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            aria-label={tr('Filter', 'Filter')}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              partCat !== 'ALL' || partEquip !== 'ALL' || showInactive
                ? 'border-[#0284C7] bg-[#F0F9FF] text-[#0369A1]'
                : 'border-[#CBD5E1] bg-white text-[#475569]'
            }`}
          >
            <SpIcon name="filter" className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          {[
            { key: 'ALL', label: tr('Semua', 'All') },
            { key: 'LOW', label: tr('Menipis', 'Low') },
            { key: 'OUT', label: tr('Habis', 'Out') },
            { key: 'CRITICAL', label: tr('Kritis', 'Critical') },
            { key: 'NO_PHOTO', label: tr('Tanpa Foto', 'No Photo') },
            { key: 'HAS_PHOTO', label: tr('Ada Foto', 'Has Photo') },
          ].map((pill) => {
            const active = partStatus === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => onChangeStatus(pill.key)}
                className={`h-9 shrink-0 rounded-full border px-4 text-[13px] font-semibold transition ${
                  active
                    ? 'border-[#0284C7] bg-[#0284C7] text-white shadow-xs'
                    : 'border-[#E2E8F0] bg-white text-[#334155]'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {loading && parts.length === 0 ? (
          <LoadingSkeleton variant="card" count={4} />
        ) : parts.length === 0 ? (
          <EmptyState
            title={tr('Tidak ada sparepart ditemukan', 'No spareparts found')}
            action={
              hasActiveFilters ? (
                <button type="button" onClick={resetFilters} className={SP_TYPO.btnSecondary}>
                  {tr('Reset Filter', 'Reset Filters')}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className={`space-y-2.5 transition-opacity duration-150 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {parts.map((p) => {
              const st = getStockVisual(p, tr);
              const isInactive = p.aktif === false;
              const isOpen = expandedMobileId === p.item_id;

              return (
                <div
                  key={p.item_id}
                  className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs ${
                    isInactive ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex w-full items-start gap-3 p-3.5">
                    <PartThumb
                      part={p}
                      size="md"
                      canManagePhoto={canManagePhoto}
                      onClick={() => setLightboxPart(p)}
                    />
                    <button
                      type="button"
                      onClick={() => setExpandedMobileId(isOpen ? null : p.item_id)}
                      className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[15px] font-bold leading-snug text-[#0F172A]">
                          {p.descriptions}
                        </p>
                        <p className="mt-0.5 font-mono text-[12px] font-medium text-[#64748B]">
                          {p.item_id}
                          {p.location ? ` · Rak ${p.location}` : ''}
                        </p>
                        <p className="mt-0.5 truncate text-[12.5px] text-[#475569]">
                          {p.equipment || 'GENERAL'}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[16px] font-extrabold tabular-nums text-[#0F172A]">
                            {st.isService ? 'Jasa' : `${fmtNum(p.current_stock, lang)} ${p.unit}`}
                          </span>
                          <SpIcon
                            name={isOpen ? 'chevronDown' : 'chevronRight'}
                            className="h-4 w-4 text-[#94A3B8]"
                          />
                        </div>
                        <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                      </div>
                    </button>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-[#EEF2F6] bg-[#FAFCFE] px-3.5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748B]">
                        <span>
                          {tr('Kategori:', 'Category:')} <strong className="text-[#334155]">{p.category}</strong>
                        </span>
                        {!st.isService && (
                          <span className="tabular-nums">
                            {tr('Stok min:', 'Min stock:')} <strong className="text-[#334155]">{fmtNum(p.min_stock, lang)} {p.unit}</strong>
                          </span>
                        )}
                      </div>

                      {!isInactive && (
                        <div className="grid grid-cols-3 gap-2">
                          {!st.isService && allowInv && (
                            <button
                              type="button"
                              onClick={() => onQuickTx(p, 'IN')}
                              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-2 text-[13px] font-semibold text-[#0F172A]"
                            >
                              <SpIcon name="download" className="h-4 w-4 text-[#059669]" />
                              <span>{tr('Masuk', 'In')}</span>
                            </button>
                          )}
                          {!st.isService && allowOut && (
                            <button
                              type="button"
                              onClick={() => onQuickTx(p, 'OUT')}
                              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-2 text-[13px] font-semibold text-[#0F172A]"
                            >
                              <SpIcon name="upload" className="h-4 w-4 text-[#DC2626]" />
                              <span>{tr('Keluar', 'Out')}</span>
                            </button>
                          )}
                          {allowCreatePr && (
                            <button
                              type="button"
                              onClick={() => onQuickPr(p)}
                              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#0284C7] px-2 text-[13px] font-semibold text-white"
                            >
                              <SpIcon name="plus" className="h-4 w-4" />
                              <span>PP</span>
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onSelectDetailPart(p)}
                          className="text-[13px] font-semibold text-[#0284C7]"
                        >
                          {tr('Lihat detail & riwayat →', 'View details & history →')}
                        </button>
                        {allowEditPart && (
                          <button
                            type="button"
                            onClick={() => onOpenEditPart(p)}
                            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#334155]"
                          >
                            {tr('Edit', 'Edit')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div className={SP_TYPO.card}>
              <PaginationBar
                page={page}
                totalPages={totalPages}
                totalItems={totalItems}
                pageSize={30}
                currentCount={parts.length}
                unitLabel="item"
                onPageChange={onPageChange}
              />
            </div>
          </div>
        )}
      </div>

      <BottomSheet
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title={tr('Filter Katalog & Stok', 'Filter Catalog & Stock')}
      >
        <div className="space-y-3.5 pb-4">
          <div>
            <label className="block text-[13px] font-semibold text-[#334155]">{tr('Kategori', 'Category')}</label>
            <select
              value={partCat}
              onChange={(e) => onChangeCat(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
            >
              <option value="ALL">{tr('Semua Kategori', 'All Categories')}</option>
              <option value="MECHANICAL">MECHANICAL</option>
              <option value="ELECTRICAL">ELECTRICAL</option>
              <option value="CONSUMABLE">CONSUMABLE</option>
              <option value="SERVICE">SERVICE / JASA</option>
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[#334155]">{tr('Mesin / Equipment', 'Equipment')}</label>
            <select
              value={partEquip}
              onChange={(e) => onChangeEquip(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[15px]"
            >
              <option value="ALL">{tr('Semua Mesin', 'All Equipment')}</option>
              <option value="SMP-GEN">GENERAL</option>
              {equipOptions.map((eq) => (
                <option key={eq.kode_equipment} value={eq.kode_equipment}>
                  {eq.equipment} ({eq.kode_equipment})
                </option>
              ))}
            </select>
          </div>
          {allowEditPart && (
            <label className="flex min-h-[44px] items-center gap-2.5 text-[14px] font-medium text-[#334155]">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => onChangeShowInactive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              <span>{tr('Tampilkan item nonaktif', 'Show inactive items')}</span>
            </label>
          )}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                resetFilters();
                setMobileFilterOpen(false);
              }}
              className="h-11 rounded-xl border border-[#CBD5E1] bg-white text-[14px] font-semibold text-[#334155]"
            >
              {tr('Reset', 'Reset')}
            </button>
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              className="h-11 rounded-xl bg-[#0284C7] text-[14px] font-semibold text-white"
            >
              {tr('Terapkan', 'Apply')}
            </button>
          </div>
        </div>
      </BottomSheet>

      <ModalDrawer
        open={Boolean(selectedDetailPart)}
        onClose={() => onSelectDetailPart(null)}
        mode="drawer"
        title={selectedDetailPart?.descriptions || ''}
        subtitle={selectedDetailPart ? `${selectedDetailPart.item_id} · ${selectedDetailPart.category}` : undefined}
        footer={
          selectedDetailPart && selectedDetailPart.aktif !== false ? (
            <>
              {selectedDetailPart.category.toUpperCase() !== 'SERVICE' && allowInv && (
                <button
                  type="button"
                  onClick={() => {
                    const p = selectedDetailPart;
                    onSelectDetailPart(null);
                    onQuickTx(p, 'IN');
                  }}
                  className={SP_TYPO.btnOutlineGreen}
                >
                  {tr('Barang Masuk', 'Stock In')}
                </button>
              )}
              {selectedDetailPart.category.toUpperCase() !== 'SERVICE' && allowOut && (
                <button
                  type="button"
                  onClick={() => {
                    const p = selectedDetailPart;
                    onSelectDetailPart(null);
                    onQuickTx(p, 'OUT');
                  }}
                  className={SP_TYPO.btnSecondary}
                >
                  {tr('Barang Keluar', 'Stock Out')}
                </button>
              )}
              {allowCreatePr && (
                <button
                  type="button"
                  onClick={() => {
                    const p = selectedDetailPart;
                    onSelectDetailPart(null);
                    onQuickPr(p);
                  }}
                  className={SP_TYPO.btnPrimary}
                >
                  + {tr('Buat PP', 'Create PR')}
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {selectedDetailPart && (() => {
          const st = getStockVisual(selectedDetailPart, tr);
          return (
            <div className="space-y-4">
              <PartPhotoPanel
                part={selectedDetailPart}
                canManagePhoto={canManagePhoto}
                onPhotoChanged={onPartPhotoChanged}
                onOpenZoom={() => setLightboxPart(selectedDetailPart)}
              />
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div>
                  <p className="text-[12px] font-semibold text-[#64748B]">{tr('Stok Aktual', 'Current Stock')}</p>
                  <p className="mt-0.5 text-[24px] font-extrabold tabular-nums text-[#0F172A]">
                    {st.isService
                      ? 'Non-stok'
                      : `${fmtNum(selectedDetailPart.current_stock, lang)} ${selectedDetailPart.unit}`}
                  </p>
                  {!st.isService && (
                    <p className="text-[12px] tabular-nums text-[#64748B]">
                      Min: {fmtNum(selectedDetailPart.min_stock, lang)}
                      {selectedDetailPart.max_stock ? ` · Max: ${fmtNum(selectedDetailPart.max_stock, lang)}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusPill label={st.label} tone={st.tone} icon={st.icon} />
                  {selectedDetailPart.is_critical && (
                    <StatusPill label={tr('Part Kritis', 'Critical')} tone="red" icon="alertTriangle" />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] p-3.5 text-[13px]">
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">Item ID</p>
                  <p className="font-mono font-bold text-[#0F172A]">{selectedDetailPart.item_id}</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Lokasi Rak', 'Rack Location')}</p>
                  <p className="font-semibold text-[#0F172A]">{selectedDetailPart.location || '—'}</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Kelompok / Sub', 'Group / Sub')}</p>
                  <p className="font-medium text-[#334155]">
                    {selectedDetailPart.type_name || '—'}
                    {selectedDetailPart.sub_category ? ` · ${selectedDetailPart.sub_category}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Lead Time & Sumber', 'Lead Time & Source')}</p>
                  <p className="font-medium tabular-nums text-[#334155]">
                    {selectedDetailPart.lead_time_days} {tr('hari', 'days')} · {selectedDetailPart.local_import}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Mesin & Sub-Equipment', 'Equipment & Sub-Equipment')}</p>
                  {selectedDetailPart.usages && selectedDetailPart.usages.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {selectedDetailPart.usages.map((u, idx) => (
                        <span
                          key={`${u.kode_equipment}-${idx}`}
                          className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[12px] font-semibold text-[#0369A1]"
                        >
                          {u.equipment}
                          {u.sub_equipment ? ` → ${u.sub_equipment}` : ''}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="font-semibold text-[#0F172A]">
                      {selectedDetailPart.equipment || 'GENERAL'}
                      {selectedDetailPart.sub_equipment ? ` → ${selectedDetailPart.sub_equipment}` : ''}
                    </p>
                  )}
                </div>
                {selectedDetailPart.default_supplier && (
                  <div className="col-span-2">
                    <p className="text-[11.5px] font-medium text-[#64748B]">{tr('Supplier Rujukan', 'Default Supplier')}</p>
                    <p className="font-medium text-[#334155]">{selectedDetailPart.default_supplier}</p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-[14px] font-bold text-[#0F172A]">
                  {tr('Riwayat Transaksi Terakhir', 'Recent Transactions')}
                </h3>
                {detailLoading ? (
                  <LoadingSkeleton variant="text" count={3} />
                ) : detailTx.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] py-4 text-center text-[12.5px] text-[#64748B]">
                    {tr('Belum ada riwayat mutasi untuk barang ini.', 'No movement history for this item.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E2E8F0]">
                    {detailTx.slice(0, 6).map((tx) => (
                      <div key={tx.id_tx} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A]">
                            {fmtShortDate(tx.tx_date, lang)} · {tx.technician_name || tx.checked_by || tx.created_by || '—'}
                          </p>
                          <p className="truncate text-[11.5px] text-[#64748B]">
                            {tx.tx_type === 'IN'
                              ? `${tx.po_no ? `PO ${tx.po_no}` : tx.pp_no ? `PP ${tx.pp_no}` : 'Masuk Non-PO'}`
                              : `${tx.equipment || 'GENERAL'}${tx.no_spk ? ` · SPK #${tx.no_spk}` : ''}`}
                          </p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p
                            className={`font-bold ${
                              tx.tx_type === 'IN'
                                ? 'text-[#059669]'
                                : tx.tx_type === 'OUT'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#0369A1]'
                            }`}
                          >
                            {tx.tx_type === 'IN' ? '+' : tx.tx_type === 'OUT' ? '−' : '⇄'}
                            {fmtNum(tx.qty, lang)} {tx.unit}
                          </p>
                          {tx.stock_after !== null && (
                            <p className="text-[11px] text-[#64748B]">
                              {tr('Saldo:', 'Bal:')} {fmtNum(tx.stock_after, lang)}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {allowPoTab && detailPo.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[14px] font-bold text-[#0F172A]">
                    {tr('PP & PO Terkait', 'Related PR & PO')}
                  </h3>
                  <div className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E2E8F0]">
                    {detailPo.slice(0, 4).map((po) => (
                      <div key={po.id_monitoring} className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]">
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-[#0F172A]">
                            {po.po_no || po.pp_no}
                          </p>
                          <p className="truncate text-[11.5px] text-[#64748B]">
                            {po.supplier || '—'} · {fmtNum(po.qty_ordered, lang)} {po.unit}
                          </p>
                        </div>
                        <StatusPill
                          label={po.current_status}
                          tone={
                            po.current_status === 'Delivered'
                              ? 'green'
                              : po.current_status === 'Partial Received'
                                ? 'purple'
                                : po.current_status === 'In Order'
                                  ? 'blue'
                                  : 'amber'
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </ModalDrawer>

      <PartPhotoLightbox
        part={activeLightboxPart}
        canManagePhoto={canManagePhoto}
        onClose={() => setLightboxPart(null)}
        onPhotoChanged={onPartPhotoChanged}
      />

      <NextcloudPhotoSyncModal
        open={syncPhotoOpen}
        onClose={() => setSyncPhotoOpen(false)}
        onSynced={onPhotosSynced}
      />
    </div>
  );
}