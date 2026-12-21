'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import {
  ActionButton,
  EmptyState,
  LoadingSkeleton,
  SearchFilterBar,
  StatusBadge,
} from '@/components/ui';
import { buildEquipmentPublicQrUrl, buildInternalQrPayload } from '@/lib/qrParser';
import { canManageInventory, isCmmsAdmin } from '@/lib/roles';

type LabelCategory = 'EQUIPMENT' | 'SUB_EQUIPMENT' | 'PART' | 'LOCATION' | 'PDM_POINT';
type LabelSizeKey = '50x30' | '70x40' | '100x60';

interface LabelItem {
  id: string;
  category: LabelCategory;
  code: string;
  title: string;
  subtitle: string;
  location?: string;
  qrPayload: string;
}

const LABEL_SIZES: Record<LabelSizeKey, { label: string; widthMm: number; heightMm: number }> = {
  '50x30': { label: '50 × 30 mm (Compact Part)', widthMm: 50, heightMm: 30 },
  '70x40': { label: '70 × 40 mm (Standard)', widthMm: 70, heightMm: 40 },
  '100x60': { label: '100 × 60 mm (Mesin / Panel)', widthMm: 100, heightMm: 60 },
};

export interface QrLabelManagerViewProps {
  userRole: string;
  isSystemAdmin?: boolean;
}

export default function QrLabelManagerView({
  userRole,
  isSystemAdmin = false,
}: QrLabelManagerViewProps) {
  const { tr } = useAppPreferences();
  const canManage = isSystemAdmin || isCmmsAdmin(userRole) || canManageInventory(userRole);

  const [category, setCategory] = useState<LabelCategory>('EQUIPMENT');
  const [sizeKey, setSizeKey] = useState<LabelSizeKey>('70x40');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<LabelItem[]>([]);
  const [loadedCat, setLoadedCat] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewQrMap, setPreviewQrMap] = useState<Record<string, string>>({});
  const [printing, setPrinting] = useState(false);
  const [visibleState, setVisibleState] = useState<{ scope: string; count: number }>({ scope: '', count: 120 });

  const loading = canManage && loadedCat !== category;

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    async function load() {
      try {
        if (category === 'EQUIPMENT' || category === 'SUB_EQUIPMENT') {
          const res = await fetch('/api/machines', { signal: controller.signal, cache: 'no-store' });
          const d = await res.json();
          if (controller.signal.aborted) return;
          const rows = Array.isArray(d?.data) ? d.data : [];

          if (category === 'EQUIPMENT') {
            const mapped: LabelItem[] = rows.map(
              (m: { kode_equipment: string; equipment: string; grup_equipment?: string; plant?: string }) => ({
                id: `EQ:${m.kode_equipment}`,
                category: 'EQUIPMENT',
                code: String(m.kode_equipment),
                title: String(m.equipment),
                subtitle: String(m.grup_equipment || m.plant || 'Equipment'),
                qrPayload: buildEquipmentPublicQrUrl(String(m.kode_equipment), origin),
              })
            );
            setItems(mapped);
            setSelectedIds(mapped.slice(0, 1).map((x) => x.id));
          } else {
            const subMapped: LabelItem[] = [];
            for (const m of rows as Array<{ kode_equipment: string; equipment: string; sub_names?: string[] }>) {
              for (const subName of m.sub_names || []) {
                const cleanSub = String(subName).trim();
                if (!cleanSub) continue;
                const baseId = `SUB:${m.kode_equipment}:${cleanSub}`;
                const dupCount = subMapped.filter((x) => x.id === baseId || x.id.startsWith(`${baseId}#`)).length;
                subMapped.push({
                  id: dupCount === 0 ? baseId : `${baseId}#${dupCount + 1}`,
                  category: 'SUB_EQUIPMENT',
                  code: `${m.kode_equipment}`,
                  title: cleanSub,
                  subtitle: String(m.equipment),
                  qrPayload: buildInternalQrPayload('SUB_EQUIPMENT', cleanSub, String(m.kode_equipment)),
                });
              }
            }
            setItems(subMapped);
            setSelectedIds(subMapped.slice(0, 1).map((x) => x.id));
          }
        } else if (category === 'PART' || category === 'LOCATION') {
          const res = await fetch('/api/sparepart/parts?mode=qr', {
            signal: controller.signal,
            cache: 'no-store',
          });
          const d = await res.json();
          if (controller.signal.aborted) return;
          const rows = Array.isArray(d?.data) ? d.data : [];

          if (category === 'PART') {
            const mapped: LabelItem[] = rows.map(
              (p: { item_id: string; descriptions: string; category?: string; location?: string }) => ({
                id: `PART:${p.item_id}`,
                category: 'PART',
                code: String(p.item_id),
                title: String(p.descriptions || p.item_id),
                subtitle: String(p.category || 'Sparepart'),
                location: String(p.location || ''),
                qrPayload: String(p.item_id || '').trim().toUpperCase(),
              })
            );
            setItems(mapped);
            setSelectedIds(mapped.slice(0, 1).map((x) => x.id));
          } else {
            const locMap = new Map<string, number>();
            for (const p of rows as Array<{ location?: string }>) {
              const loc = String(p.location || '').trim();
              if (!loc) continue;
              locMap.set(loc, (locMap.get(loc) || 0) + 1);
            }
            const mapped: LabelItem[] = Array.from(locMap.entries())
              .sort((a, b) => a[0].localeCompare(b[0]))
              .map(([loc, count]) => ({
                id: `LOC:${loc}`,
                category: 'LOCATION',
                code: loc,
                title: `Lokasi Gudang ${loc}`,
                subtitle: `${count} item sparepart`,
                location: loc,
                qrPayload: buildInternalQrPayload('LOCATION', loc),
              }));
            setItems(mapped);
            setSelectedIds(mapped.slice(0, 1).map((x) => x.id));
          }
        } else {
          // Inspection Point (PM / PdM) diambil dari daftar master mesin & titik inspeksi standar
          const res = await fetch('/api/machines', { signal: controller.signal, cache: 'no-store' });
          const d = await res.json();
          if (controller.signal.aborted) return;
          const rows = Array.isArray(d?.data) ? d.data : [];
          const defaultPoints = [
            'Motor Drive End',
            'Motor Non-Drive End',
            'Main Bearing',
            'Gearbox',
            'Electrical Panel',
          ];
          const mapped: LabelItem[] = [];
          for (const m of rows.slice(0, 30) as Array<{ kode_equipment: string; equipment: string }>) {
            for (const pt of defaultPoints) {
              const ptCode = `${m.kode_equipment}-${pt.replace(/\s+/g, '').toUpperCase().slice(0, 8)}`;
              mapped.push({
                id: `PDM:${ptCode}`,
                category: 'PDM_POINT',
                code: ptCode,
                title: pt,
                subtitle: `${m.kode_equipment} — ${m.equipment}`,
                qrPayload: buildInternalQrPayload('PDM_POINT', ptCode, String(m.kode_equipment)),
              });
            }
          }
          setItems(mapped);
          setSelectedIds(mapped.slice(0, 1).map((x) => x.id));
        }
        if (!controller.signal.aborted) setLoadedCat(category);
      } catch {
        if (!controller.signal.aborted) {
          setItems([]);
          setLoadedCat(category);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [canManage, category]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.code.toLowerCase().includes(q) ||
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        (it.location || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const selectedItems = useMemo(
    () => items.filter((it) => selectedIds.includes(it.id)),
    [items, selectedIds]
  );

  const scopeKey = `${category}::${search.trim().toLowerCase()}`;
  const visibleLimit = visibleState.scope === scopeKey ? visibleState.count : 120;

  // Generate QR preview data URLs untuk item terpilih (maks 12 preview langsung)
  useEffect(() => {
    let active = true;
    const targets = selectedItems.slice(0, 12);
    if (targets.length === 0) return;

    Promise.all(
      targets.map(async (it) => {
        const url = await QRCode.toDataURL(it.qrPayload, {
          width: 240,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#000000', light: '#FFFFFF' },
        });
        return [it.id, url] as const;
      })
    )
      .then((entries) => {
        if (!active) return;
        setPreviewQrMap((prev) => {
          const next = { ...prev };
          for (const [id, url] of entries) next[id] = url;
          return next;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedItems]);

  if (!canManage) {
    return (
      <EmptyState
        title={tr('Akses QR Label Management Terbatas', 'QR Label Management Access Restricted')}
        description={tr(
          'Hanya Staff/Supervisor, Manager Maintenance, Plant Manager, atau Admin yang dapat mencetak dan mengelola label QR.',
          'Only Staff/Supervisor, Maintenance Manager, Plant Manager, or Admin can manage and print QR labels.'
        )}
      />
    );
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectAllFiltered() {
    setSelectedIds(filteredItems.slice(0, 50).map((it) => it.id));
  }

  async function downloadPng(item: LabelItem) {
    const dataUrl = await QRCode.toDataURL(item.qrPayload, {
      width: 512,
      margin: 3,
      errorCorrectionLevel: 'H',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `QR_${item.code.replace(/[^A-Za-z0-9_-]/g, '_')}.png`;
    a.click();
  }

  async function downloadSvg(item: LabelItem) {
    const svg = await QRCode.toString(item.qrPayload, {
      type: 'svg',
      margin: 3,
      errorCorrectionLevel: 'H',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR_${item.code.replace(/[^A-Za-z0-9_-]/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePrintOrPdf() {
    if (selectedItems.length === 0) return;
    setPrinting(true);
    try {
      const size = LABEL_SIZES[sizeKey];
      const rendered = await Promise.all(
        selectedItems.map(async (it) => ({
          item: it,
          qr: await QRCode.toDataURL(it.qrPayload, {
            width: 360,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' },
          }),
        }))
      );

      const esc = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

      const cardsHtml = rendered
        .map(({ item, qr }) => {
          const isEq = item.category === 'EQUIPMENT';
          return `
            <div class="label-card">
              <div class="qr-wrap">
                <img src="${qr}" alt="${esc(item.code)}" />
              </div>
              <div class="meta">
                <div class="brand"><span class="sq">SQ</span> SUQMA CMMS</div>
                <div class="code">${esc(item.code)}</div>
                <div class="title">${esc(item.title)}</div>
                <div class="sub">${esc(item.location ? `Lok: ${item.location} · ${item.subtitle}` : item.subtitle)}</div>
                <div class="cta">${isEq ? 'SCAN FOR MAINTENANCE' : 'SCAN WITH SUQMA CMMS'}</div>
              </div>
            </div>
          `;
        })
        .join('');

      const win = window.open('', '_blank', 'width=960,height=720');
      if (!win) return;
      win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>SUQMA CMMS — QR Labels (${selectedItems.length})</title>
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; padding: 12px; background: #fff; color: #0f172a; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #e2e8f0; }
    .toolbar button { background: #0369a1; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; font-weight: 700; cursor: pointer; }
    .grid { display: flex; flex-wrap: wrap; gap: 4mm; }
    .label-card {
      width: ${size.widthMm}mm;
      height: ${size.heightMm}mm;
      border: 0.4mm solid #0f172a;
      border-radius: 2mm;
      padding: 2.2mm;
      display: flex;
      align-items: center;
      gap: 2.5mm;
      page-break-inside: avoid;
      background: #ffffff;
    }
    .qr-wrap { height: 100%; aspect-ratio: 1 / 1; display: flex; align-items: center; justify-content: center; background: #fff; }
    .qr-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .meta { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; height: 100%; }
    .brand { font-size: 7pt; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 3px; }
    .sq { display: inline-block; background: #0369a1; color: #fff; padding: 1px 3px; border-radius: 2px; font-size: 6.5pt; }
    .code { font-size: 9pt; font-weight: 800; color: #0369a1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .title { font-size: 8pt; font-weight: 700; color: #0f172a; line-height: 1.2; max-height: 2.4em; overflow: hidden; }
    .sub { font-size: 6.5pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cta { font-size: 6.5pt; font-weight: 800; letter-spacing: 0.4px; color: #0f172a; border-top: 0.25mm solid #cbd5e1; padding-top: 1mm; }
    @media print { .toolbar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <strong>SUQMA CMMS — Siap Cetak / Simpan PDF (${selectedItems.length} label · ${size.widthMm}×${size.heightMm} mm)</strong>
    <button onclick="window.print()">Cetak / Save PDF</button>
  </div>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`);
      win.document.close();
    } finally {
      setPrinting(false);
    }
  }

  const categoryTabs: Array<{ key: LabelCategory; label: string }> = [
    { key: 'EQUIPMENT', label: 'Equipment (Mesin)' },
    { key: 'SUB_EQUIPMENT', label: 'Sub-Equipment' },
    { key: 'PART', label: 'Sparepart' },
    { key: 'LOCATION', label: tr('Lokasi Rak / Bin', 'Storage Location') },
    { key: 'PDM_POINT', label: tr('Titik Inspeksi PdM', 'PdM Inspection Points') },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">QR Label Management</h1>
          <p className="text-xs text-[#64748B]">
            {tr(
              'Identifier QR stabil & permanen · cetak tunggal atau massal ke Printer / PDF / PNG / SVG',
              'Stable permanent QR identifiers · single or bulk export to Print / PDF / PNG / SVG'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={tr('Ukuran label', 'Label size')}
            value={sizeKey}
            onChange={(e) => setSizeKey(e.target.value as LabelSizeKey)}
            className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
          >
            {(Object.keys(LABEL_SIZES) as LabelSizeKey[]).map((k) => (
              <option key={k} value={k}>
                {LABEL_SIZES[k].label}
              </option>
            ))}
          </select>

          <ActionButton
            variant="primary"
            size="md"
            loading={printing}
            disabled={selectedItems.length === 0}
            onClick={() => void handlePrintOrPdf()}
          >
            {tr(`Cetak / PDF (${selectedItems.length})`, `Print / PDF (${selectedItems.length})`)}
          </ActionButton>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1.5">
        {categoryTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setCategory(t.key);
              setSearch('');
            }}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              category === t.key
                ? 'bg-[#0369A1] text-white'
                : 'text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <SearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder={tr('Cari kode, nama mesin, item ID, atau lokasi...', 'Search code, equipment, item ID, or location...')}
        actions={
          <>
            <ActionButton variant="secondary" size="sm" onClick={selectAllFiltered}>
              {tr('Pilih Maks 50', 'Select up to 50')}
            </ActionButton>
            <ActionButton
              variant="ghost"
              size="sm"
              disabled={selectedIds.length === 0}
              onClick={() => setSelectedIds([])}
            >
              {tr('Reset Pilihan', 'Clear Selection')}
            </ActionButton>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Master Item Selector */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 lg:col-span-7">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#64748B]">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {tr('Menampilkan', 'Showing')}{' '}
                <strong>{Math.min(visibleLimit, filteredItems.length)}</strong> /{' '}
                <strong>{filteredItems.length}</strong> item
              </span>
              {filteredItems.length > visibleLimit && (
                <>
                  <button
                    type="button"
                    onClick={() => setVisibleState({ scope: scopeKey, count: visibleLimit + 200 })}
                    className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    {tr('+200 lagi', '+200 more')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleState({ scope: scopeKey, count: filteredItems.length })}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    {tr('Tampilkan Semua', 'Show All')}
                  </button>
                </>
              )}
            </div>
            <span>
              {tr('Dipilih', 'Selected')}: <strong>{selectedIds.length}</strong>
            </span>
          </div>

          {loading ? (
            <LoadingSkeleton variant="row" count={6} />
          ) : filteredItems.length === 0 ? (
            <EmptyState title={tr('Tidak ada data yang cocok', 'No matching items found')} />
          ) : (
            <div className="max-h-[460px] divide-y divide-[#E2E8F0] overflow-y-auto">
              {filteredItems.slice(0, visibleLimit).map((it) => {
                const checked = selectedIds.includes(it.id);
                return (
                  <div
                    key={it.id}
                    className={`flex items-center justify-between gap-2 px-2 py-2.5 text-xs transition ${
                      checked ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(it.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0369A1]"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-bold text-[#0F172A]">
                          <span className="text-[#0369A1]">{it.code}</span> · {it.title}
                        </span>
                        <span className="block truncate text-[11px] text-[#64748B]">
                          {it.subtitle}
                          {it.location ? ` · Lok: ${it.location}` : ''}
                        </span>
                      </span>
                    </label>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void downloadPng(it)}
                        className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-slate-100"
                      >
                        PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadSvg(it)}
                        className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-slate-100"
                      >
                        SVG
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Live Label Preview */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F172A]">
              {tr('Preview Stiker Label', 'Label Sticker Preview')}
            </h2>
            <StatusBadge label={LABEL_SIZES[sizeKey].label.split(' ')[0]} tone="info" />
          </div>

          {selectedItems.length === 0 ? (
            <EmptyState
              title={tr('Pilih minimal 1 item', 'Select at least 1 item')}
              description={tr(
                'Centang item di sebelah kiri untuk melihat pratinjau label dan mencetak.',
                'Check items on the left to preview and print labels.'
              )}
            />
          ) : (
            <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
              {selectedItems.slice(0, 12).map((it) => (
                <div
                  key={it.id}
                  className="flex items-center gap-3 rounded-xl border-2 border-[#0F172A] bg-white p-3 text-[#0F172A] shadow-xs"
                >
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1">
                    {previewQrMap[it.id] ? (
                      <Image
                        src={previewQrMap[it.id]}
                        alt={it.code}
                        width={88}
                        height={88}
                        unoptimized
                        className="h-[88px] w-[88px]"
                      />
                    ) : (
                      <span className="h-6 w-6 animate-spin rounded-full border-2 border-[#0369A1] border-t-transparent" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-[#0F172A]">
                      <span className="rounded bg-[#0369A1] px-1.5 py-0.5 text-[9px] text-white">
                        SQ
                      </span>
                      <span>SUQMA CMMS</span>
                    </div>
                    <p className="mt-1 truncate text-sm font-extrabold text-[#0369A1]">{it.code}</p>
                    <p className="line-clamp-2 text-xs font-bold leading-snug text-[#0F172A]">
                      {it.title}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-[#64748B]">
                      {it.location ? `Lok: ${it.location} · ` : ''}
                      {it.subtitle}
                    </p>
                    <p className="mt-1.5 border-t border-slate-200 pt-1 text-[9px] font-extrabold tracking-wider text-[#0F172A]">
                      {it.category === 'EQUIPMENT' ? 'SCAN FOR MAINTENANCE' : 'SCAN WITH SUQMA CMMS'}
                    </p>
                  </div>
                </div>
              ))}
              {selectedItems.length > 12 && (
                <p className="text-center text-xs text-[#64748B]">
                  +{selectedItems.length - 12} {tr('label lainnya akan ikut dicetak.', 'more labels will be included in print.')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
