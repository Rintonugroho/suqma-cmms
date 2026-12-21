'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export interface InstantQrItem {
  badgeLabel?: string;
  code: string;
  title: string;
  subtitle: string;
  location?: string;
  qrPayload: string;
}

type SizeKey = '50x30' | '70x40' | '100x60';

const SIZES: Record<SizeKey, { label: string; widthMm: number; heightMm: number }> = {
  '50x30': { label: '50 × 30 mm (Compact Part)', widthMm: 50, heightMm: 30 },
  '70x40': { label: '70 × 40 mm (Standard)', widthMm: 70, heightMm: 40 },
  '100x60': { label: '100 × 60 mm (Mesin / Panel)', widthMm: 100, heightMm: 60 },
};

function escHtml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeFileName(code: string): string {
  return code.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'QR_LABEL';
}

export default function InstantQrModal({
  heading,
  items,
  defaultSize = '70x40',
  onClose,
}: {
  heading: string;
  items: InstantQrItem[];
  defaultSize?: SizeKey;
  onClose: () => void;
}) {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [sizeKey, setSizeKey] = useState<SizeKey>(defaultSize);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all(
      items.map(async (it, idx) => {
        const key = `${idx}:${it.qrPayload}`;
        const url = await QRCode.toDataURL(it.qrPayload, {
          width: 280,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#000000', light: '#FFFFFF' },
        });
        return [key, url] as const;
      })
    )
      .then((entries) => {
        if (!active) return;
        const next: Record<string, string> = {};
        for (const [k, v] of entries) next[k] = v;
        setQrMap(next);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [items]);

  async function handleDownloadPng(item: InstantQrItem) {
    const dataUrl = await QRCode.toDataURL(item.qrPayload, {
      width: 600,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `QR_${safeFileName(item.code)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function handleDownloadSvg(item: InstantQrItem) {
    const svg = await QRCode.toString(item.qrPayload, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR_${safeFileName(item.code)}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handlePrint(targetItems: InstantQrItem[]) {
    setPrinting(true);
    try {
      const sz = SIZES[sizeKey];
      const qrH = Math.round(sz.heightMm * 0.72);
      const rendered = await Promise.all(
        targetItems.map(async (it) => ({
          it,
          dataUrl: await QRCode.toDataURL(it.qrPayload, {
            width: 420,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' },
          }),
        }))
      );

      const win = window.open('', '_blank', 'width=860,height=640');
      if (!win) return;

      const cardsHtml = rendered
        .map(
          ({ it, dataUrl }) => `
            <div class="sticker">
              <img class="qr" src="${dataUrl}" alt="${escHtml(it.code)}" />
              <div class="meta">
                <div class="brand"><span class="sq">SQ</span> SUQMA CMMS</div>
                <div class="code">${escHtml(it.code)}</div>
                <div class="title">${escHtml(it.title)}</div>
                <div class="sub">${escHtml(it.subtitle)}${it.location ? ` · ${escHtml(it.location)}` : ''}</div>
                <div class="foot">SCAN WITH SUQMA CMMS</div>
              </div>
            </div>
          `
        )
        .join('');

      win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escHtml(heading)}</title>
  <style>
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 12px; display: flex; flex-wrap: wrap; gap: 8px; background: #fff; color: #0f172a; }
    .sticker {
      width: ${sz.widthMm}mm;
      height: ${sz.heightMm}mm;
      border: 1.5px solid #0f172a;
      border-radius: 3mm;
      padding: 2.5mm;
      display: flex;
      align-items: center;
      gap: 2.5mm;
      page-break-inside: avoid;
      overflow: hidden;
    }
    .qr { width: ${qrH}mm; height: ${qrH}mm; object-fit: contain; flex-shrink: 0; }
    .meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 0.8mm; }
    .brand { font-size: 6.5pt; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 1.2mm; }
    .sq { background: #0369a1; color: #fff; padding: 0.4mm 1.1mm; border-radius: 0.8mm; font-size: 6pt; }
    .code { font-size: 10pt; font-weight: 800; color: #0369a1; line-height: 1.1; }
    .title { font-size: 7.5pt; font-weight: 700; color: #0f172a; line-height: 1.15; max-height: 2.4em; overflow: hidden; }
    .sub { font-size: 6.2pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .foot { margin-top: auto; font-size: 5.5pt; font-weight: 800; letter-spacing: 0.3px; color: #0f172a; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  ${cardsHtml}
  <script>window.onload = function(){ window.focus(); window.print(); };</script>
</body>
</html>`);
      win.document.close();
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"
    >
      <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
              QR Code Otomatis Dibuat
            </span>
            <h3 className="mt-1 text-sm font-extrabold text-slate-900">{heading}</h3>
            <p className="text-xs text-slate-500">
              Siap langsung dicetak ke stiker atau diunduh (PNG / SVG). Data juga otomatis tersedia di menu QR Label Management.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Tutup
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-700">Ukuran Stiker:</span>
            <select
              value={sizeKey}
              onChange={(e) => setSizeKey(e.target.value as SizeKey)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
            >
              {(Object.keys(SIZES) as SizeKey[]).map((k) => (
                <option key={k} value={k}>
                  {SIZES[k].label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={printing || items.length === 0}
            onClick={() => void handlePrint(items)}
            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {printing ? 'Menyiapkan...' : `Cetak / PDF (${items.length})`}
          </button>
        </div>

        <div className="space-y-3">
          {items.map((it, idx) => {
            const key = `${idx}:${it.qrPayload}`;
            const qrUrl = qrMap[key];
            return (
              <div
                key={key}
                className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
              >
                {it.badgeLabel && (
                  <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700">
                    {it.badgeLabel}
                  </p>
                )}
                <div className="flex flex-col gap-3 rounded-xl border-2 border-slate-900 bg-white p-3 sm:flex-row sm:items-center">
                  <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5">
                    {qrUrl ? (
                      <Image
                        src={qrUrl}
                        alt={`QR ${it.code}`}
                        width={112}
                        height={112}
                        unoptimized
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400">Membuat QR...</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-900">
                      <span className="rounded bg-sky-700 px-1.5 py-0.5 text-[10px] text-white">SQ</span>
                      <span>SUQMA CMMS</span>
                    </div>
                    <p className="font-mono text-sm font-extrabold text-sky-700">{it.code}</p>
                    <p className="text-xs font-bold text-slate-900">{it.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {it.subtitle}
                      {it.location ? ` · Lok: ${it.location}` : ''}
                    </p>
                    <p className="truncate font-mono text-[10px] text-slate-400">
                      Isi QR: {it.qrPayload}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5 sm:flex-col">
                    <button
                      type="button"
                      onClick={() => void handleDownloadPng(it)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                    >
                      Unduh PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadSvg(it)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                    >
                      Unduh SVG
                    </button>
                    <button
                      type="button"
                      disabled={printing}
                      onClick={() => void handlePrint([it])}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
                    >
                      Cetak
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
