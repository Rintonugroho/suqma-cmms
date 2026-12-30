import { createHash } from 'crypto';
import { findSignatureByName, type SignatureMapEntry } from '@/lib/signature';

export interface PrintablePoHeader {
  id_po: number;
  po_no: string;
  tax_type: string;
  po_date: string | null;
  delivery_date: string | null;
  vendor_name: string;
  vendor_address: string | null;
  vendor_contact: string | null;
  delivery_to_name: string;
  delivery_to_address: string;
  currency: string;
  payment_term: string | null;
  notes: string | null;
  subtotal: number | string;
  discount_amount: number | string;
  ppn_rate: number | string;
  ppn_amount: number | string;
  grand_total: number | string;
  po_status: string;
  rejection_reason?: string | null;
  prepared_by: string | null;
  checked_by: string | null;
  approved_by: string | null;
}

export interface PrintablePoItem {
  line_no: number;
  pp_no: string | null;
  item_id: string;
  description: string;
  qty: number | string;
  unit: string;
  unit_price: number | string;
  line_total: number | string;
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtDateSlash(val?: string | Date | null): string {
  if (!val) return '-';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(val);
  }
  const raw = String(val).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(parsed);
  }
  return raw;
}

function fmtQty(val: number | string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return String(val ?? '');
  const clean = Number(n.toFixed(4));
  return Object.is(clean, -0) ? '0' : String(clean);
}

function fmtMoney(val: number | string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function fmtWibNow(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}-${get('month')}-${get('year')} ${get('hour')}:${get('minute')} WIB`;
}

export function renderPurchaseOrder(po: PrintablePoHeader, items: PrintablePoItem[], signatureEntries: SignatureMapEntry[] = []): string {
  const currency = (po.currency || 'IDR').toUpperCase();
  const ppnRate = Number(po.ppn_rate ?? 0);
  const ppNumbers = [...new Set(items.map((i) => (i.pp_no || '').trim()).filter(Boolean))];
  const ppDisplay = ppNumbers.length
    ? ppNumbers.map((pp) => (/^013\//.test(pp) ? `${pp} (Maintenance)` : pp)).join(', ')
    : '-';

  const digest = createHash('sha256')
    .update(
      [
        po.po_no,
        po.vendor_name,
        fmtMoney(po.grand_total),
        ...items.map((i) => `${i.line_no}:${i.item_id}:${fmtQty(i.qty)}:${fmtMoney(i.unit_price)}`),
      ].join('|')
    )
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  const verifyCode = `SQ-PO-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;

  const itemRowsHtml = items
    .map((item, idx) => {
      return `<tr>
        <td class="c">${item.line_no || idx + 1}</td>
        <td class="desc">${esc(item.description)}<div class="sub-code">Kode: ${esc(item.item_id)}${item.pp_no ? ` · PP: ${esc(item.pp_no)}` : ''}</div></td>
        <td class="c">${esc(fmtQty(item.qty))} ${esc(item.unit || 'Pcs')}</td>
        <td class="r">${esc(fmtMoney(item.unit_price))}</td>
        <td class="r">${esc(fmtMoney(item.line_total))}</td>
      </tr>`;
    })
    .join('');

  const statusBanner =
    po.po_status === 'REJECTED'
      ? `<div class="warn-banner">DOKUMEN PERLU REVISI — ${esc(po.rejection_reason || 'Menunggu perbaikan Purchasing sebelum dikirim ke vendor.')}</div>`
      : po.po_status === 'CANCELLED'
        ? `<div class="warn-banner">DOKUMEN DIBATALKAN — Purchase Order ini sudah tidak berlaku.</div>`
        : '';

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PO ${esc(po.po_no)} — ${esc(po.vendor_name)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #e2e8f0; color: #111827; font: 9.5pt/1.35 Arial, Helvetica, sans-serif; }
    nav { max-width: 210mm; margin: 0 auto; padding: 10px 14px; display: flex; justify-content: flex-end; gap: 8px; }
    nav button { padding: 7px 14px; font-weight: 700; border: 1px solid #0284c7; background: #0284c7; color: #fff; border-radius: 6px; cursor: pointer; }
    main { max-width: 210mm; min-height: 270mm; margin: 0 auto 20px; background: #fff; padding: 12mm 14mm 14mm; box-shadow: 0 2px 10px rgba(0,0,0,.08); }
    .top-bar { display: grid; grid-template-columns: minmax(0, 44fr) minmax(0, 56fr); gap: 4mm; width: 100%; align-items: start; border-bottom: 1.6px solid #0f172a; padding-bottom: 3.5mm; }
    .top-bar > *, .title-row > * { min-width: 0; }
    .brand img { width: 48mm; max-width: 100%; height: auto; display: block; }
    .brand .co-name { margin-top: 1mm; font-size: 9.5pt; font-weight: 700; color: #0f172a; }
    .office-info { font-size: 7.8pt; line-height: 1.35; }
    .office-info table { width: 100%; border-collapse: collapse; }
    .office-info td { padding: .5mm 0; vertical-align: top; }
    .office-info td:first-child { width: 22mm; font-weight: 700; }
    .office-info td:nth-child(2) { width: 3mm; }
    .office-info td:last-child { overflow-wrap: anywhere; }
    .title-row { display: grid; grid-template-columns: minmax(0, 52fr) minmax(0, 48fr); gap: 4mm; width: 100%; margin-top: 4.5mm; align-items: start; }
    .po-title { text-align: right; font-size: 17pt; font-weight: 800; letter-spacing: .5px; color: #0f172a; margin: 0 0 2mm; }
    .po-meta-right { margin-left: auto; border-collapse: collapse; font-size: 9pt; margin-bottom: 2.5mm; }
    .po-meta-right td { padding: .8mm 1.5mm; }
    .po-meta-right td:first-child { font-weight: 700; text-align: right; }
    .party-box { border: 1px solid #1e293b; padding: 2.2mm 2.8mm; min-height: 24mm; font-size: 8.8pt; }
    .party-head { font-size: 8pt; font-weight: 800; letter-spacing: .4px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 1mm; margin-bottom: 1.5mm; text-transform: uppercase; }
    .party-name { font-weight: 700; font-size: 9.5pt; }
    .party-addr { white-space: pre-line; margin-top: .8mm; color: #1f2937; }
    .meta-strip { width: 100%; border-collapse: collapse; margin-top: 4mm; font-size: 8.5pt; }
    .meta-strip th { background: #f1f5f9; border: 1px solid #1e293b; padding: 1.4mm 2mm; font-size: 7.8pt; text-transform: uppercase; text-align: center; }
    .meta-strip td { border: 1px solid #1e293b; padding: 1.6mm 2mm; text-align: center; font-weight: 600; overflow-wrap: anywhere; }
    .warn-banner { margin-top: 3mm; padding: 2mm 3mm; border: 1px solid #dc2626; background: #fef2f2; color: #991b1b; font-weight: 700; font-size: 8.5pt; text-align: center; }
    .items-tbl { width: 100%; border-collapse: collapse; margin-top: 4mm; font-size: 9pt; table-layout: fixed; }
    .items-tbl th { background: #0f172a; color: #fff; border: 1px solid #0f172a; padding: 2mm 1.8mm; font-size: 8.2pt; text-transform: uppercase; }
    .items-tbl td { border: 1px solid #1e293b; padding: 2mm 1.8mm; vertical-align: top; overflow-wrap: anywhere; }
    .items-tbl .c { text-align: center; }
    .items-tbl .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .items-tbl .desc { text-align: left; }
    .sub-code { margin-top: 1mm; font-size: 7.4pt; color: #475569; }
    .totals-grid { display: grid; grid-template-columns: minmax(0, 56fr) minmax(0, 44fr); gap: 0; width: 100%; border: 1px solid #1e293b; border-top: none; break-inside: avoid; }
    .notes-cell { padding: 2.5mm; border-right: 1px solid #1e293b; font-size: 8.5pt; white-space: pre-line; }
    .notes-cell b { display: block; margin-bottom: 1mm; font-size: 8pt; text-transform: uppercase; }
    .sum-tbl { width: 100%; border-collapse: collapse; font-size: 9pt; }
    .sum-tbl td { padding: 1.6mm 2mm; border-bottom: 1px solid #cbd5e1; }
    .sum-tbl tr:last-child td { border-bottom: none; background: #f1f5f9; font-weight: 800; font-size: 9.5pt; }
    .sum-tbl .lbl { font-weight: 700; width: 42%; }
    .sum-tbl .cur { width: 16%; text-align: center; font-weight: 700; }
    .sum-tbl .val { width: 42%; text-align: right; font-variant-numeric: tabular-nums; }
    .sigs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4mm; width: 100%; margin-top: 12mm; text-align: center; font-size: 8.5pt; break-inside: avoid; }
    .sig-col { display: flex; flex-direction: column; justify-content: space-between; min-height: 28mm; }
    .sig-box { height: 16mm; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 1mm; }
    .sig-img { max-height: 14.5mm; max-width: 100%; object-fit: contain; display: block; }
    .sig-line { border-bottom: 1px solid #1e293b; padding-bottom: 1mm; font-weight: 700; min-height: 5mm; }
    .sig-role { margin-top: 1mm; font-weight: 700; color: #0f172a; }
    .footer-contact { margin-top: 8mm; padding-top: 2.5mm; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; align-items: flex-end; gap: 4mm; font-size: 7.5pt; color: #475569; break-inside: avoid; }
    .verify { text-align: right; font-family: ui-monospace, Consolas, monospace; font-size: 7pt; color: #0f172a; }
    @media print {
      nav { display: none; }
      body { background: #fff; }
      main { margin: 0; padding: 0; width: 100%; max-width: none; min-height: 0; box-shadow: none; }
      .items-tbl th, .meta-strip th, .sum-tbl tr:last-child td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  
    .suqma-print-nav { display: flex !important; justify-content: space-between !important; align-items: center !important; gap: 8px; position: sticky; top: 0; z-index: 50; background: #e2e8f0; border-bottom: 1px solid #cbd5e1; }
    .suqma-back-btn, nav button.suqma-back-btn { padding: 7px 14px; font-weight: 700; font-size: 13px; border: 1px solid #94a3b8 !important; background: #ffffff !important; color: #0f172a !important; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .suqma-back-btn:hover, nav button.suqma-back-btn:hover { background: #f1f5f9 !important; }
    @media print { .suqma-print-nav, .suqma-back-btn { display: none !important; } }
  </style>
</head>
<body>
  <nav class="suqma-print-nav">
    <button type="button" class="suqma-back-btn" onclick="suqmaPrintBack()">&larr; Kembali</button>
    <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
  </nav>
  <main>
    <header class="top-bar">
      <div class="brand">
        <img src="/suqma-cable-print.png" alt="SUQMA Cable">
        <div class="co-name">PT. Summa Makmur Persada</div>
      </div>
      <div class="office-info">
        <table>
          <tr><td>Office</td><td>:</td><td>Wisma Presisi Lt.5, Jl. Taman Aries Blok A1 No.1, Meruya Utara, Kembangan, Jakarta Barat 11620</td></tr>
          <tr><td>Telp / Email</td><td>:</td><td>021-38777789 / purchasing@suqmaelectric.com</td></tr>
          <tr><td>Factory</td><td>:</td><td>Jl. Raya Cikande Rangkasbitung KM 5.2 Serang, Banten 42177</td></tr>
        </table>
      </div>
    </header>

    <section class="title-row">
      <div class="party-box">
        <div class="party-head">Vendor</div>
        <div class="party-name">${esc(po.vendor_name)}</div>
        ${po.vendor_address ? `<div class="party-addr">${esc(po.vendor_address)}</div>` : ''}
        ${po.vendor_contact ? `<div class="party-addr">Attn / Kontak: ${esc(po.vendor_contact)}</div>` : ''}
      </div>
      <div>
        <h1 class="po-title">PURCHASE ORDER</h1>
        <table class="po-meta-right">
          <tr><td>PO Date :</td><td>${esc(fmtDateSlash(po.po_date))}</td></tr>
          <tr><td>PO No :</td><td><b>${esc(po.po_no)}</b></td></tr>
        </table>
        <div class="party-box">
          <div class="party-head">Delivery To</div>
          <div class="party-name">${esc(po.delivery_to_name || 'PT. Summa Makmur Persada')}</div>
          <div class="party-addr">${esc(po.delivery_to_address)}</div>
        </div>
      </div>
    </section>

    ${statusBanner}

    <table class="meta-strip">
      <thead>
        <tr>
          <th style="width:14%">Currency</th>
          <th style="width:18%">Delivery Date</th>
          <th style="width:42%">No PP</th>
          <th style="width:26%">Payment Term</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${esc(currency)}</td>
          <td>${esc(fmtDateSlash(po.delivery_date))}</td>
          <td>${esc(ppDisplay)}</td>
          <td>${esc(po.payment_term || '-')}</td>
        </tr>
      </tbody>
    </table>

    <table class="items-tbl">
      <colgroup>
        <col style="width:7%">
        <col style="width:47%">
        <col style="width:12%">
        <col style="width:17%">
        <col style="width:17%">
      </colgroup>
      <thead>
        <tr>
          <th>No</th>
          <th>Description</th>
          <th>Qty</th>
          <th>Unit Price</th>
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
      </tbody>
    </table>

    <div class="totals-grid">
      <div class="notes-cell">
        <b>Notes:</b>
        ${esc(po.notes || '-')}
      </div>
      <div>
        <table class="sum-tbl">
          <tr>
            <td class="lbl">TOTAL</td>
            <td class="cur">${esc(currency)}</td>
            <td class="val">${esc(fmtMoney(po.subtotal))}</td>
          </tr>
          <tr>
            <td class="lbl">DISCOUNT</td>
            <td class="cur">${esc(currency)}</td>
            <td class="val">${esc(fmtMoney(po.discount_amount))}</td>
          </tr>
          <tr>
            <td class="lbl">${ppnRate > 0 ? `PPN (${fmtQty(ppnRate)}%)` : 'PPN (Non-PPN)'}</td>
            <td class="cur">${esc(currency)}</td>
            <td class="val">${esc(fmtMoney(po.ppn_amount))}</td>
          </tr>
          <tr>
            <td class="lbl">GRAND TOTAL</td>
            <td class="cur">${esc(currency)}</td>
            <td class="val">${esc(fmtMoney(po.grand_total))}</td>
          </tr>
        </table>
      </div>
    </div>

    <footer class="sigs">
      ${(() => {
        const poStatusUpper = String(po.po_status || '').trim().toUpperCase();
        const allowDigitalSignatures = poStatusUpper !== 'REJECTED' && poStatusUpper !== 'CANCELLED';
        return [
          { role: 'Prepared By', name: po.prepared_by },
          { role: 'Checked By', name: po.checked_by },
          { role: 'Approved By', name: po.approved_by },
          { role: 'Supplier', name: '' },
        ]
          .map((slot) => {
            const sigUrl =
              allowDigitalSignatures && slot.name
                ? findSignatureByName(signatureEntries, slot.name)
                : null;
            return `<div class="sig-col">
            <div class="sig-box">${sigUrl ? `<img class="sig-img" src="${esc(sigUrl)}" alt="TTD ${esc(slot.name)}" />` : ''}</div>
            <div class="sig-line">${esc(slot.name || '')}</div>
            <div class="sig-role">${slot.role}</div>
          </div>`;
          })
          .join('');
      })()}
    </footer>

    <div class="footer-contact">
      <div>Untuk pertanyaan terkait Purchase Order ini, hubungi: <b>purchasing@suqmaelectric.com</b></div>
      <div class="verify">
        <div>Verifikasi: <b>${esc(verifyCode)}</b></div>
        <div>Dicetak: ${esc(fmtWibNow())}</div>
      </div>
    </div>
  </main>
  <script>window.addEventListener('load', () => window.print(), { once: true });</script>

  <script>
    function suqmaPrintBack() {
      var fallback = '/dashboard';
      try {
        if (document.referrer && document.referrer.indexOf('http') === 0) {
          fallback = document.referrer;
        } else if (window.opener && !window.opener.closed && window.opener.location && window.opener.location.href) {
          fallback = window.opener.location.href;
        } else if (window.location && window.location.origin && window.location.origin !== 'null') {
          fallback = window.location.origin + '/dashboard';
        }
      } catch (e) {}

      if (window.opener && !window.opener.closed) {
        try { window.opener.focus(); } catch (e) {}
        try { window.close(); } catch (e) {}
      }

      setTimeout(function () {
        if (document.hidden) return;
        if (window.history.length > 1 && window.location.href !== 'about:blank' && window.location.href.indexOf('blob:') !== 0) {
          window.history.back();
          setTimeout(function () {
            if (!document.hidden) window.location.href = fallback;
          }, 350);
        } else {
          window.location.href = fallback;
        }
      }, 120);
    }
  </script>
</body>
</html>`;
}
