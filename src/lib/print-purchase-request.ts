import { createHash } from 'crypto';
import { findSignatureByName, type SignatureMapEntry } from '@/lib/signature';

export interface PrintLine {
  approval_status: string;
  fully_approved: boolean;
  pp_no: string;
  line_no: number;
  request_date: string;
  item_id: string;
  description: string;
  qty: number | string;
  unit: string | null;
  eta: string | null;
  min_stock: number | string | null;
  stock_at_request: number | string | null;
  kategori_pembelian: string | null;
  urgency: string | null;
  remark: string | null;
  equipment: string | null;
  purpose: string | null;
  created_by: string | null;
  created_at?: Date | string | null;
  checked_by: string | null;
  checked_at?: Date | string | null;
  approved_by: string | null;
  approved_at?: Date | string | null;
}

// Nama pembuat PP impor yang telah dikonfirmasi per nomor dokumen.
const importedCreators = new Map<string, string>([
  ['013/170/SMP/XII/2026', 'Handy Octafianto'],
]);

function fmtNum(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  const cleaned = Number(num.toFixed(4));
  return Object.is(cleaned, -0) ? '0' : String(cleaned);
}

function fmtWibStamp(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}-${get('month')}-${get('year')} ${get('hour')}:${get('minute')} WIB`;
}

function statusLabel(raw: string): string {
  switch (String(raw || '').trim().toUpperCase()) {
    case 'APPROVED_PLANT_MGR':
      return 'Disetujui Plant Mgr';
    case 'MENUNGGU_APPROVE_PM':
      return 'Menunggu Approve Plant Mgr';
    case 'MENUNGGU_CHECK_MGR':
      return 'Menunggu Check Mgr';
    default:
      return raw || '-';
  }
}

function esc(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function choices(title: string, labels: string[], selected: Set<string>) {
  return `<p><b>${title}</b></p><table class="choice"><tr>${labels.map(label => '<th>' + label + '</th>').join('')}</tr><tr>${labels.map(label => '<td>' + (selected.has(label) ? '✓' : '&nbsp;') + '</td>').join('')}</tr></table>`;
}

function buildVerificationCode(rows: PrintLine[], checkedBy: string, approvedBy: string, approvedAt: string): string {
  const head = rows[0];
  const payload = [
    head.pp_no,
    head.request_date,
    checkedBy,
    approvedBy,
    approvedAt,
    ...rows.map(r => `${r.line_no}:${r.item_id}:${fmtNum(r.qty)}:${r.approval_status}`),
  ].join('|');
  const hex = createHash('sha256').update(payload).digest('hex').slice(0, 12).toUpperCase();
  return `SQ-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

interface SignatureSlot {
  label: string;
  name: string;
  stampTitle?: string;
  stampTime?: string;
}

export function renderPurchaseRequest(rows: PrintLine[], purchasing = false, signatureEntries: SignatureMapEntry[] = []) {
  const head = rows[0];
  const categories = new Set<string>();
  const priorities = new Set<string>();
  for (const row of rows) {
    const category = (row.kategori_pembelian || '').toLowerCase().replace(/[^a-z]/g, '');
    if (['barangmaterial', 'barang', 'material'].includes(category)) categories.add('Barang / Material');
    if (category === 'sparepart') categories.add('Sparepart');
    if (category === 'jasa') categories.add('Jasa');
    const priority = (row.urgency || '').toLowerCase().trim();
    if (['high', 'urgent', 'top urgent', 'breakdown'].includes(priority)) priorities.add('Urgent');
    if (['normal', 'regular', 'low', 'medium'].includes(priority)) priorities.add('Regular');
  }

  const costCenter = /^(\d+)\//.exec(head.pp_no)?.[1] || '';

  // Baris impor lama menyimpan penanda migrasi sebagai pengganti nama pembuat.
  const realCreators = rows
    .map(row => row.created_by?.trim())
    .filter((name): name is string => Boolean(name && !/^migrasi v4$/i.test(name)));
  const isMigrated = realCreators.length === 0;
  const creatorName = [...new Set(realCreators)].join(' / ') || importedCreators.get(head.pp_no) || '';

  const names = (key: 'checked_by' | 'approved_by') =>
    [...new Set(rows.map(row => row[key]?.trim()).filter(Boolean))].join(' / ');
  const latestTimestamp = (key: 'created_at' | 'checked_at' | 'approved_at') => {
    const stamps = rows
      .map(r => r[key])
      .filter((v): v is Date | string => Boolean(v))
      .map(v => (v instanceof Date ? v : new Date(v)))
      .filter(d => !Number.isNaN(d.getTime()))
      .sort((a, b) => b.getTime() - a.getTime());
    return stamps.length ? fmtWibStamp(stamps[0]) : '';
  };

  const checkedName = names('checked_by');
  const approvedName = head.fully_approved ? names('approved_by') : '';
  const createdTime = isMigrated ? '' : latestTimestamp('created_at');
  const checkedTime = checkedName ? latestTimestamp('checked_at') : '';
  const approvedTime = approvedName ? latestTimestamp('approved_at') : '';

  const signatures: SignatureSlot[] = [
    {
      label: 'Dibuat',
      name: creatorName,
      stampTitle: !isMigrated && creatorName ? 'SUBMITTED DIGITAL' : undefined,
      stampTime: createdTime,
    },
    {
      label: 'Departement<br>Disetujui',
      name: checkedName,
      stampTitle: checkedName ? 'CHECKED DIGITAL' : undefined,
      stampTime: checkedTime,
    },
    {
      label: 'Disetujui',
      name: approvedName,
      stampTitle: approvedName ? 'APPROVED DIGITAL' : undefined,
      stampTime: approvedTime,
    },
    { label: 'Pembelian<br>Diterima oleh', name: '' },
    { label: 'Disetujui', name: '' },
  ];

  const hasAnyDigitalStamp = signatures.some(s => Boolean(s.stampTitle));
  const verifyCode = buildVerificationCode(rows, checkedName, approvedName, approvedTime);
  const printedAt = fmtWibStamp(new Date());

  const lines = rows.map(row => {
    const status = head.fully_approved ? '' : 'Status: ' + statusLabel(row.approval_status);
    const note = [
      status,
      row.remark,
      row.equipment && 'Equipment: ' + row.equipment,
      row.purpose && 'Purpose: ' + row.purpose,
    ].filter(Boolean).join('\n');
    const values = [
      row.line_no,
      row.item_id,
      row.description,
      fmtNum(row.qty),
      row.unit,
      row.eta,
      fmtNum(row.min_stock),
      fmtNum(row.stock_at_request),
      note,
    ];
    return '<tr>' + values.map(value => '<td>' + esc(value) + '</td>').join('') + '</tr>';
  }).join('');

  const statusBanner = head.fully_approved
    ? ''
    : rows.some(r => r.approval_status === 'APPROVED_PLANT_MGR')
      ? '<p class="banner">Persetujuan sebagian. ' + (purchasing ? 'Hanya item yang disetujui Plant Manager ditampilkan.' : 'Lihat status setiap item pada kolom Keterangan.') + '</p>'
      : '<p class="banner">Menunggu persetujuan digital (kolom tanpa stempel dapat digunakan untuk tanda tangan basah). Lihat status setiap item pada kolom Keterangan.</p>';

  const signatureHtml = signatures.map(slot => {
    const sigUrl = slot.stampTitle ? findSignatureByName(signatureEntries, slot.name) : null;
    const mid = slot.stampTitle
      ? sigUrl
        ? `<div class="sig-signed"><img class="sig-img" src="${esc(sigUrl)}" alt="TTD ${esc(slot.name)}" /><div class="stamp-mini">${esc(slot.stampTitle)}${slot.stampTime ? ` · ${esc(slot.stampTime)}` : ''}</div></div>`
        : `<div class="stamp"><div class="stamp-title">${esc(slot.stampTitle)}</div><div class="stamp-sub">SUQMA CMMS</div>${slot.stampTime ? `<div class="stamp-time">${esc(slot.stampTime)}</div>` : ''}</div>`
      : '';
    return `<div class="signature"><b>${slot.label}</b><div class="sig-mid">${mid}</div><span class="name">${esc(slot.name)}</span></div>`;
  }).join('');

  const validityNote = head.fully_approved
    ? 'Dokumen ini diterbitkan dan disetujui secara elektronik melalui SUQMA CMMS. Kolom berstempel digital sah tanpa tanda tangan basah.'
    : hasAnyDigitalStamp
      ? 'Dokumen diterbitkan melalui SUQMA CMMS. Kolom berstempel digital sah secara elektronik; kolom kosong disiapkan untuk tanda tangan basah.'
      : 'Dokumen dicetak melalui SUQMA CMMS untuk pengajuan tanda tangan basah.';

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PP ${esc(head.pp_no)}</title><style>
  @page { size:A4 portrait; margin:10mm 15mm 13mm }
  *{box-sizing:border-box}body{margin:0;background:#e9edf2;color:#111;font:10pt/1.2 Arial,sans-serif}main{background:white;max-width:210mm;margin:auto;padding:10mm 15mm 13mm}nav{max-width:210mm;margin:auto;padding:12px;text-align:right}button{padding:8px 15px;cursor:pointer}header{display:grid;grid-template-columns:34% 36% 30%;align-items:center}.brand img{display:block;width:46mm;max-width:100%;height:auto}.brand b{font-size:8pt}h1{text-align:center;font-size:15pt;line-height:1.08;margin:0}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:.25mm solid #222;padding:1.5mm;overflow-wrap:anywhere}.control{font-size:8pt}.control td,.control th{text-align:left;padding:.8mm}.metadata{display:grid;grid-template-columns:58% 40%;gap:2%;margin:8mm 0 4mm}dl,p{margin:0}dt{font-weight:bold}dl div{display:grid;grid-template-columns:34mm 3mm auto;align-items:baseline;min-height:7mm}dd{margin:0}.metadata p{margin:1.7mm 0 .6mm}.choice td,.choice th{text-align:center;padding:.7mm;font-size:9pt}.choice:last-child{width:66%}.banner{margin:0 0 3mm;padding:1.5mm 2.5mm;border:.2mm solid #94a3b8;background:#f8fafc;font-size:8.5pt}.grid{font-size:9.5pt}.grid th,.grid td{text-align:center}.grid td{height:22mm;white-space:pre-line}.grid td:nth-child(3),.grid td:last-child{text-align:left}.signatures{display:grid;grid-template-columns:repeat(5,1fr);gap:2mm;text-align:center;margin-top:7mm;font-size:8.5pt;break-inside:avoid}.signature{display:flex;flex-direction:column;justify-content:space-between;min-height:33mm}.sig-mid{flex:1;display:flex;align-items:center;justify-content:center;padding:1.5mm .5mm}.stamp{border:1px dashed #1e293b;border-radius:3px;padding:1.4mm 1mm;width:100%;background:#f8fafc;line-height:1.15}.stamp-title{font-size:6.6pt;font-weight:700;letter-spacing:.25px;color:#0f172a;text-transform:uppercase}.stamp-sub{font-size:5.8pt;color:#334155;margin-top:.4mm}.stamp-time{font-size:5.6pt;color:#475569;margin-top:.4mm}.sig-signed{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%}.sig-img{max-height:14mm;max-width:100%;object-fit:contain;display:block}.stamp-mini{font-size:5.4pt;font-weight:700;color:#047857;margin-top:.5mm;line-height:1.1}.name{border-bottom:1px dotted #444;min-height:4mm;overflow-wrap:anywhere;font-weight:600}.doc-footer{margin-top:5mm;padding-top:2.2mm;border-top:.2mm solid #94a3b8;display:flex;justify-content:space-between;align-items:flex-end;gap:4mm;font-size:7pt;color:#334155;break-inside:avoid}.verify-box{text-align:right;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:6.8pt;color:#0f172a}thead{display:table-header-group}tr{break-inside:avoid}
  @media print{nav{display:none}body{background:white}main{padding:0;max-width:none;margin:0}.stamp,.banner{background:white;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  @media screen and (max-width:650px){body{font-size:9pt}main{padding:12px}.metadata{grid-template-columns:1fr;gap:10px}dl div{min-height:1.6em}.grid{font-size:7pt}.grid td,.grid th{padding:2px}.control{font-size:6pt}h1{font-size:11pt}.brand b,.signatures{font-size:7pt}.doc-footer{flex-direction:column;align-items:flex-start}.verify-box{text-align:left}}
    .suqma-print-nav { display: flex !important; justify-content: space-between !important; align-items: center !important; gap: 8px; position: sticky; top: 0; z-index: 50; background: #e2e8f0; border-bottom: 1px solid #cbd5e1; }
    .suqma-back-btn, nav button.suqma-back-btn { padding: 7px 14px; font-weight: 700; font-size: 13px; border: 1px solid #94a3b8 !important; background: #ffffff !important; color: #0f172a !important; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
    .suqma-back-btn:hover, nav button.suqma-back-btn:hover { background: #f1f5f9 !important; }
    @media print { .suqma-print-nav, .suqma-back-btn { display: none !important; } }
  </style></head><body><nav class="suqma-print-nav"><button type="button" class="suqma-back-btn" onclick="suqmaPrintBack()">&larr; Kembali</button><button type="button" onclick="window.print()">Cetak / Simpan PDF</button></nav><main>
  <header><div class="brand"><img src="/suqma-cable-print.png" alt="SUQMA Cable"><b>PT. SUMMA MAKMUR PERSADA</b></div><h1>PERMINTAAN<br>PEMBELIAN</h1><table class="control"><tr><th>No Dokumen</th><td>FR.003.01.01.1</td></tr><tr><th>No Revisi</th><td>00</td></tr><tr><th>Tanggal terbit</th><td>05-01-2024</td></tr></table></header>
  <div class="metadata"><dl><div><dt>Tanggal Permintaan</dt><span>:</span><dd>${esc(head.request_date)}</dd></div><div><dt>Departemen</dt><span>:</span><dd>${costCenter === '013' ? 'Maintenance' : ''}</dd></div><div><dt>Cost Center</dt><span>:</span><dd>${esc(costCenter)}</dd></div><div><dt>Lampiran</dt><span>:</span><dd></dd></div></dl><section><b>No PP &nbsp;: &nbsp; ${esc(head.pp_no)}</b>${choices('Jenis Pembelian', ['Barang / Material', 'Sparepart', 'Jasa'], categories)}${choices('Sifat Pembelian', ['Regular','Urgent'], priorities)}</section></div>
  ${statusBanner}
  <table class="grid"><colgroup>${[5,12,31,6,8,10,7,7,14].map(n => '<col style="width:'+n+'%">').join('')}</colgroup><thead><tr>${['No Urut','Kode Barang','Nama Barang / Jasa &amp; Spesifikasi','Qty','Satuan','ETA','Min Stock','Sisa Stock','Keterangan'].map(label => '<th>'+label+'</th>').join('')}</tr></thead><tbody>${lines}</tbody></table>
  <footer class="signatures">${signatureHtml}</footer>
  <div class="doc-footer"><div>${esc(validityNote)}</div><div class="verify-box"><div>Verifikasi: <b>${esc(verifyCode)}</b></div><div>Dicetak: ${esc(printedAt)}</div></div></div>
  </main><script>window.addEventListener('load',()=>window.print(),{once:true})</script>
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
</body></html>`;
}
