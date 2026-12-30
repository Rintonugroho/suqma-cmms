import { isPgPermissionError } from '@/lib/ddlSafe';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { sendRolePushNotification } from '@/lib/notify';
import { canManageInventory } from '@/lib/roles';
import { getWibDateString, toNumber } from '@/lib/sparepart';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;
const ALLOWED_EXTENSIONS = ['.xlsx', '.xls', '.csv'] as const;

let batchColPromise: Promise<void> | null = null;
async function ensureBatchCol(): Promise<void> {
  if (!batchColPromise) {
    batchColPromise = (async () => {
      await sql`ALTER TABLE stock_opname_logs ADD COLUMN IF NOT EXISTS batch_id VARCHAR(60), ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ DEFAULT NOW()`;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      batchColPromise = null;
      throw err;
    });
  }
  return batchColPromise;
}

function normHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickCell(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const [k, v] of Object.entries(row)) {
    const nk = normHeader(k);
    if (aliases.includes(nk)) return v;
  }
  return undefined;
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || String(v).trim() === '';
}

function parseNonNegativeQty(raw: unknown): number | null {
  const n = toNumber(raw);
  return n !== null && n >= 0 ? n : null;
}

function normalizeCondition(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.startsWith('damag') || s.includes('rusak')) return 'Damaged';
  if (s.startsWith('obsol')) return 'Obsolete';
  return 'Good';
}

function buildBatchId(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `BATCH-SO-${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}-${rand}`;
}

export async function POST(req: NextRequest) {
  try {
    await ensureBatchCol();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageInventory(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat mengimpor Excel Stock Opname.' },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'File Excel (.xlsx / .xls / .csv) wajib diunggah.' }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: 'File yang diunggah kosong.' }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran file maksimal 10 MB.' },
        { status: 400 }
      );
    }
    const lowerFileName = String(file.name || '').trim().toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lowerFileName.endsWith(ext))) {
      return NextResponse.json(
        { error: 'Format file harus .xlsx, .xls, atau .csv.' },
        { status: 400 }
      );
    }

    const checkedByRaw = formData.get('checked_by');
    const checkedBy = String(checkedByRaw || user.nama_karyawan).trim() || user.nama_karyawan;
    const opnameDateRaw = String(formData.get('opname_date') || '').trim();
    const opnameDate = /^\d{4}-\d{2}-\d{2}$/.test(opnameDateRaw) ? opnameDateRaw : getWibDateString();

    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(new Uint8Array(arrayBuffer), { type: 'array' });
    const sheetName =
      workbook.SheetNames.find((n) => n.toLowerCase().includes('opname')) ||
      workbook.SheetNames.find((n) => !n.toLowerCase().includes('petunjuk')) ||
      workbook.SheetNames[0];

    if (!sheetName) {
      return NextResponse.json({ error: 'Workbook Excel tidak memiliki sheet data.' }, { status: 400 });
    }

    const sheet = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    if (rawRows.length === 0) {
      return NextResponse.json({ error: 'Sheet Excel kosong.' }, { status: 400 });
    }
    if (rawRows.length > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        {
          error: `Jumlah baris Excel (${rawRows.length}) melebihi batas maksimal ${MAX_IMPORT_ROWS} baris per impor. Pecah file menjadi beberapa bagian.`,
        },
        { status: 400 }
      );
    }

    interface ParsedCandidate {
      rowNum: number;
      itemIdUpper: string;
      actualStock: number;
      physicalCondition: string;
      location: string;
      remark: string;
    }

    const candidates: ParsedCandidate[] = [];
    const errors: Array<{ row: number; item_id: string; reason: string }> = [];
    const seenItems = new Set<string>();
    let skippedEmptyCount = 0;

    rawRows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const itemVal = pickCell(raw, ['item id', 'kode barang', 'kode item', 'itemid']);
      const actualVal = pickCell(raw, [
        'stok fisik aktual',
        'stok fisik',
        'actual stock',
        'fisik aktual',
        'fisik',
        'qty fisik',
      ]);
      const condVal = pickCell(raw, ['kondisi fisik', 'kondisi', 'physical condition']);
      const locVal = pickCell(raw, ['lokasi rak', 'lokasi', 'location', 'rak']);
      const remVal = pickCell(raw, ['catatan', 'remark', 'keterangan']);

      const itemId = String(itemVal ?? '').trim();
      if (!itemId && isBlank(actualVal)) {
        skippedEmptyCount++;
        return;
      }
      if (!itemId) {
        errors.push({ row: rowNum, item_id: '-', reason: 'Item ID kosong padahal Stok Fisik terisi.' });
        return;
      }
      if (isBlank(actualVal)) {
        skippedEmptyCount++;
        return;
      }

      const parsedQty = parseNonNegativeQty(actualVal);
      if (parsedQty === null) {
        errors.push({
          row: rowNum,
          item_id: itemId,
          reason: `Nilai Stok Fisik Aktual "${String(actualVal)}" tidak valid (harus angka >= 0).`,
        });
        return;
      }

      const itemUpper = itemId.toUpperCase();
      if (seenItems.has(itemUpper)) {
        errors.push({
          row: rowNum,
          item_id: itemId,
          reason: 'Duplikat Item ID di dalam file Excel yang sama.',
        });
        return;
      }
      seenItems.add(itemUpper);

      candidates.push({
        rowNum,
        itemIdUpper: itemUpper,
        actualStock: Math.round(parsedQty * 10000) / 10000,
        physicalCondition: normalizeCondition(condVal),
        location: String(locVal ?? '').trim(),
        remark: String(remVal ?? '').trim(),
      });
    });

    if (candidates.length === 0) {
      return NextResponse.json(
        {
          error:
            errors.length > 0
              ? `Tidak ada baris valid untuk diimpor (${errors.length} baris error).`
              : 'Tidak ada baris dengan kolom "Stok Fisik Aktual" yang terisi.',
          skippedEmptyCount,
          errors: errors.slice(0, 50),
        },
        { status: 400 }
      );
    }

    const idList = candidates.map((c) => c.itemIdUpper);
    const dbParts = await sql`
      SELECT
        item_id,
        descriptions,
        category,
        aktif,
        COALESCE(location, '') AS location,
        COALESCE(current_stock, 0)::float8 AS current_stock
      FROM master_parts
      WHERE UPPER(TRIM(item_id)) = ANY(${idList}::text[])
    `;

    const partMap = new Map<
      string,
      {
        item_id: string;
        descriptions: string;
        category: string;
        aktif: boolean;
        location: string;
        current_stock: number;
      }
    >();
    for (const p of dbParts) {
      partMap.set(String(p.item_id).trim().toUpperCase(), {
        item_id: String(p.item_id),
        descriptions: String(p.descriptions || p.item_id),
        category: String(p.category || ''),
        aktif: Boolean(p.aktif),
        location: String(p.location || ''),
        current_stock: Number(p.current_stock ?? 0),
      });
    }

    const auditIds: string[] = [];
    const itemIds: string[] = [];
    const descriptions: string[] = [];
    const locations: string[] = [];
    const systemStocks: number[] = [];
    const actualStocks: number[] = [];
    const differences: number[] = [];
    const statusSelisihs: string[] = [];
    const conditions: string[] = [];
    const remarks: string[] = [];
    let diffCount = 0;

    for (const c of candidates) {
      const part = partMap.get(c.itemIdUpper);
      if (!part) {
        errors.push({ row: c.rowNum, item_id: c.itemIdUpper, reason: 'Item ID tidak ditemukan di Master Parts.' });
        continue;
      }
      if (!part.aktif) {
        errors.push({ row: c.rowNum, item_id: part.item_id, reason: 'Item berstatus Nonaktif.' });
        continue;
      }
      if (part.category.toUpperCase() === 'SERVICE') {
        errors.push({ row: c.rowNum, item_id: part.item_id, reason: 'Item Jasa (SERVICE) bersifat non-stok.' });
        continue;
      }

      const sysStock = part.current_stock;
      const diff = Math.round((c.actualStock - sysStock) * 10000) / 10000;
      if (diff !== 0) diffCount++;
      const statusSelisih = diff === 0 ? 'Sesuai' : diff > 0 ? 'Lebih' : 'Kurang';

      auditIds.push(`SO-${crypto.randomUUID()}`);
      itemIds.push(part.item_id);
      descriptions.push(part.descriptions);
      locations.push(c.location || part.location || '');
      systemStocks.push(sysStock);
      actualStocks.push(c.actualStock);
      differences.push(diff);
      statusSelisihs.push(statusSelisih);
      conditions.push(c.physicalCondition);
      remarks.push(c.remark);
    }

    if (itemIds.length === 0) {
      return NextResponse.json(
        {
          error: `Semua baris gagal validasi (${errors.length} error). Periksa Item ID pada file Excel.`,
          skippedEmptyCount,
          errors: errors.slice(0, 50),
        },
        { status: 400 }
      );
    }

    const batchId = buildBatchId();
    await sql`
      INSERT INTO stock_opname_logs (
        audit_id, batch_id, opname_date, captured_at, item_id, description, location,
        system_stock, actual_stock, difference, status_selisih,
        physical_condition, process_status, checked_by, remark
      )
      SELECT
        u.audit_id,
        ${batchId},
        ${opnameDate}::date,
        NOW(),
        u.item_id,
        u.description,
        NULLIF(u.location, ''),
        u.system_stock,
        u.actual_stock,
        u.difference,
        u.status_selisih,
        u.physical_condition,
        'DRAFT',
        ${checkedBy},
        NULLIF(u.remark, '')
      FROM UNNEST(
        ${auditIds}::text[],
        ${itemIds}::text[],
        ${descriptions}::text[],
        ${locations}::text[],
        ${systemStocks}::numeric[],
        ${actualStocks}::numeric[],
        ${differences}::numeric[],
        ${statusSelisihs}::text[],
        ${conditions}::text[],
        ${remarks}::text[]
      ) AS u(
        audit_id, item_id, description, location,
        system_stock, actual_stock, difference, status_selisih,
        physical_condition, remark
      )
    `;

    await sendRolePushNotification({
      roles: ['MGR_MAINTENANCE', 'PLANT_MANAGER'],
      title: `Impor Stock Opname Massal (${batchId})`,
      body: `${itemIds.length} item masuk draf (${diffCount} item berselisih) oleh ${checkedBy}. Menunggu posting.`,
      tag: `opname-${batchId}`,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        batch_id: batchId,
        insertedCount: itemIds.length,
        diffCount,
        skippedEmptyCount,
        errors: errors.slice(0, 50),
        message: `Impor Excel berhasil (${batchId}): ${itemIds.length} item masuk DRAFT (${diffCount} item berselisih, ${skippedEmptyCount} baris kosong dilewati${errors.length > 0 ? `, ${errors.length} error` : ''}). Menunggu posting Manager.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses file Excel Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
