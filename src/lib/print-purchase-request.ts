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
  checked_by: string | null;
  approved_by: string | null;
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

function esc(value: unknown) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function choices(title: string, labels: string[], selected: Set<string>) {
  return `<p><b>${title}</b></p><table class="choice"><tr>${labels.map(label => '<th>' + label + '</th>').join('')}</tr><tr>${labels.map(label => '<td>' + (selected.has(label) ? '✓' : '&nbsp;') + '</td>').join('')}</tr></table>`;
}

export function renderPurchaseRequest(rows: PrintLine[], purchasing = false) {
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
  const creators = rows.map(row => row.created_by?.trim()).filter(name => name && !/^migrasi v4$/i.test(name));
  const creatorName = [...new Set(creators)].join(' / ') || importedCreators.get(head.pp_no) || '';
  const names = (key: 'checked_by' | 'approved_by') => [...new Set(rows.map(row => row[key]).filter(Boolean))].join(' / ');
  const signatures = [ ['Dibuat', creatorName], ['Departement<br>Disetujui', names('checked_by')], ['Disetujui', head.fully_approved ? names('approved_by') : ''], ['Pembelian<br>Diterima oleh', ''], ['Disetujui', ''] ];
  const lines = rows.map(row => {
    const status = head.fully_approved ? '' : 'Status: ' + row.approval_status;
    const note = [status, row.remark, row.equipment && 'Equipment: ' + row.equipment, row.purpose && 'Purpose: ' + row.purpose].filter(Boolean).join('\n');
    const values = [row.line_no, row.item_id, row.description, fmtNum(row.qty), row.unit, row.eta, fmtNum(row.min_stock), fmtNum(row.stock_at_request), note];
    return '<tr>' + values.map(value => '<td>' + esc(value) + '</td>').join('') + '</tr>';
  }).join('');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PP ${esc(head.pp_no)}</title><style>
  @page { size:A4 portrait; margin:10mm 15mm 13mm }
  *{box-sizing:border-box}body{margin:0;background:#e9edf2;color:#111;font:10pt/1.2 Arial,sans-serif}main{background:white;max-width:210mm;margin:auto;padding:10mm 15mm 13mm}nav{max-width:210mm;margin:auto;padding:12px;text-align:right}button{padding:8px 15px;cursor:pointer}header{display:grid;grid-template-columns:34% 36% 30%;align-items:center}.brand img{display:block;width:46mm;max-width:100%;height:auto}.brand b{font-size:8pt}h1{text-align:center;font-size:15pt;line-height:1.08;margin:0}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:.25mm solid #222;padding:1.5mm;overflow-wrap:anywhere}.control{font-size:8pt}.control td,.control th{text-align:left;padding:.8mm}.metadata{display:grid;grid-template-columns:58% 40%;gap:2%;margin:8mm 0 4mm}dl,p{margin:0}dt{font-weight:bold}dl div{display:grid;grid-template-columns:34mm 3mm auto;align-items:baseline;min-height:7mm}dd{margin:0}.metadata p{margin:1.7mm 0 .6mm}.choice td,.choice th{text-align:center;padding:.7mm;font-size:9pt}.choice:last-child{width:66%}.grid{font-size:9.5pt}.grid th,.grid td{text-align:center}.grid td{height:22mm;white-space:pre-line}.grid td:nth-child(3),.grid td:last-child{text-align:left}.signatures{display:grid;grid-template-columns:repeat(5,1fr);gap:2mm;text-align:center;margin-top:8mm;font-size:9pt;break-inside:avoid}.signature{display:flex;flex-direction:column;justify-content:space-between;min-height:29mm}.name{border-bottom:1px dotted #444;min-height:4mm;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}
  @media print{nav{display:none}body{background:white}main{padding:0;max-width:none;margin:0}}
  @media screen and (max-width:650px){body{font-size:9pt}main{padding:12px}.metadata{grid-template-columns:1fr;gap:10px}dl div{min-height:1.6em}.grid{font-size:7pt}.grid td,.grid th{padding:2px}.control{font-size:6pt}h1{font-size:11pt}.brand b,.signatures{font-size:7pt}}
  </style></head><body><nav><button onclick="window.print()">Cetak / Simpan PDF</button></nav><main>
  <header><div class="brand"><img src="/suqma-cable-print.png" alt="SUQMA Cable"><b>PT. SUMMA MAKMUR PERSADA</b></div><h1>PERMINTAAN<br>PEMBELIAN</h1><table class="control"><tr><th>No Dokumen</th><td>FR.003.01.01.1</td></tr><tr><th>No Revisi</th><td>00</td></tr><tr><th>Tanggal terbit</th><td>05-01-2024</td></tr></table></header>
  <div class="metadata"><dl><div><dt>Tanggal Permintaan</dt><span>:</span><dd>${esc(head.request_date)}</dd></div><div><dt>Departemen</dt><span>:</span><dd>${costCenter === '013' ? 'Maintenance' : ''}</dd></div><div><dt>Cost Center</dt><span>:</span><dd>${esc(costCenter)}</dd></div><div><dt>Lampiran</dt><span>:</span><dd></dd></div></dl><section><b>No PP &nbsp;: &nbsp; ${esc(head.pp_no)}</b>${choices('Jenis Pembelian', ['Barang / Material', 'Sparepart', 'Jasa'], categories)}${choices('Sifat Pembelian', ['Regular','Urgent'], priorities)}</section></div>
  ${head.fully_approved ? '' : rows.some(r => r.approval_status === 'APPROVED_PLANT_MGR') ? '<p>Persetujuan sebagian. ' + (purchasing ? 'Hanya item yang disetujui Plant Manager ditampilkan.' : 'Lihat status setiap item pada kolom Keterangan.') + '</p>' : '<p>Menunggu persetujuan digital (dapat digunakan untuk tanda tangan basah). Lihat status setiap item pada kolom Keterangan.</p>'}
  <table class="grid"><colgroup>${[5,12,31,6,8,10,7,7,14].map(n => '<col style="width:'+n+'%">').join('')}</colgroup><thead><tr>${['No Urut','Kode Barang','Nama Barang / Jasa &amp; Spesifikasi','Qty','Satuan','ETA','Min Stock','Sisa Stock','Keterangan'].map(label => '<th>'+label+'</th>').join('')}</tr></thead><tbody>${lines}</tbody></table>
  <footer class="signatures">${signatures.map(([label,name]) => '<div class="signature"><b>'+label+'</b><span class="name">'+esc(name)+'</span></div>').join('')}</footer></main><script>window.addEventListener('load',()=>window.print(),{once:true})</script></body></html>`;
}
