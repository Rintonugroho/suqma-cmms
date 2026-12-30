import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageUsers } from '@/lib/roles';
import { toNumber } from '@/lib/sparepart';

const MAX_IMPORT_ROWS = 2000;

const ALLOWED_CATEGORIES = new Set(['MECHANICAL', 'ELECTRICAL', 'CONSUMABLE', 'SERVICE']);
const CATEGORY_PREFIX: Record<string, string> = {
  MECHANICAL: 'M',
  ELECTRICAL: 'E',
  CONSUMABLE: 'C',
  SERVICE: 'S',
};

function cellToText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((p) => p.text || '').join('').trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
  }
  return String(val).trim();
}

function normHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function parseBoolFlag(raw: string): boolean {
  const s = raw.trim().toUpperCase();
  return s === 'YA' || s === 'YES' || s === 'TRUE' || s === '1' || s === 'Y';
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = toNumber(trimmed);
  return n === null ? NaN : n;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageUsers(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Import sparepart dari Excel hanya dapat diakses oleh Admin Sistem.' },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    const duplicateModeRaw = String(formData.get('duplicate_mode') || 'SKIP').trim().toUpperCase();
    const duplicateMode: 'SKIP' | 'UPDATE' = duplicateModeRaw === 'UPDATE' ? 'UPDATE' : 'SKIP';

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'File Excel (.xlsx) wajib dipilih.' }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      return NextResponse.json(
        { error: 'Format file harus .xlsx (gunakan tombol Export Template terlebih dahulu).' },
        { status: 400 }
      );
    }
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ukuran file maksimal 5 MB.' }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuf);

    const ws = wb.getWorksheet('TEMPLATE_IMPORT_PART') || wb.worksheets[0];
    if (!ws || ws.rowCount < 2) {
      return NextResponse.json(
        { error: 'Sheet template kosong atau tidak berisi baris data.' },
        { status: 400 }
      );
    }

    const headerMap = new Map<string, number>();
    ws.getRow(1).eachCell((cell, colNumber) => {
      const key = normHeader(cellToText(cell.value));
      if (key && !headerMap.has(key)) headerMap.set(key, colNumber);
    });

    const colOf = (...aliases: string[]): number | null => {
      for (const a of aliases) {
        const idx = headerMap.get(a);
        if (idx) return idx;
      }
      return null;
    };

    const idxItemId = colOf('item_id', 'kode_part', 'kode_barang');
    const idxCategory = colOf('category', 'kategori');
    const idxDesc = colOf('descriptions', 'description', 'nama_part', 'deskripsi', 'deskripsi_barang');
    const idxUnit = colOf('unit', 'satuan');
    const idxType = colOf('type_kelompok', 'type_name', 'type', 'kelompok');
    const idxSubCat = colOf('sub_category', 'sub_kategori', 'subcategory');
    const idxEq = colOf('kode_equipment', 'equipment', 'mesin');
    const idxSubEq = colOf('kode_sub_equipment', 'sub_equipment', 'sub_mesin');
    const idxLoc = colOf('location', 'lokasi', 'lokasi_rak');
    const idxStock = colOf('current_stock', 'stock', 'stok', 'stok_awal');
    const idxMin = colOf('min_stock', 'min', 'stok_min', 'minimum_stok');
    const idxMax = colOf('max_stock', 'max', 'stok_max');
    const idxLead = colOf('lead_time', 'lead_time_days');
    const idxLocalImp = colOf('local_import', 'localimport');
    const idxRisk = colOf('risk_level', 'risk');
    const idxCritical = colOf('critical', 'is_critical', 'kritis');
    const idxSupplier = colOf('default_supplier', 'supplier');

    if (!idxCategory || !idxDesc) {
      return NextResponse.json(
        {
          error:
            'Header Excel tidak sesuai template. Pastikan kolom "Category *" dan "Descriptions *" tersedia pada baris 1.',
        },
        { status: 400 }
      );
    }

    const [existingPartsRows, eqSubRows] = await Promise.all([
      sql`SELECT item_id FROM master_parts`,
      sql`
        SELECT kode_equipment, equipment, kode_sub_equipment, sub_equipment
        FROM master_equipment_sub
      `.catch(() => []),
    ]);

    const existingIdSet = new Set<string>();
    const maxSeqByPrefix: Record<string, number> = { M: 0, E: 0, C: 0, S: 0 };
    for (const r of existingPartsRows) {
      const id = String(r.item_id || '').trim().toUpperCase();
      if (!id) continue;
      existingIdSet.add(id);
      const m = /^([MECS])-(\d+)$/.exec(id);
      if (m) {
        const num = Number(m[2]);
        if (num > (maxSeqByPrefix[m[1]] ?? 0)) maxSeqByPrefix[m[1]] = num;
      }
    }

    const eqByKode = new Map<string, { kode_equipment: string; equipment: string }>();
    const eqByName = new Map<string, { kode_equipment: string; equipment: string }>();
    const subByKode = new Map<
      string,
      { kode_equipment: string; equipment: string; kode_sub_equipment: string; sub_equipment: string }
    >();
    const subByEqAndName = new Map<
      string,
      { kode_equipment: string; equipment: string; kode_sub_equipment: string; sub_equipment: string }
    >();

    for (const r of eqSubRows) {
      const kEq = String(r.kode_equipment || '').trim();
      const nEq = String(r.equipment || '').trim();
      const kSub = String(r.kode_sub_equipment || '').trim();
      const nSub = String(r.sub_equipment || '').trim();
      if (kEq && nEq) {
        eqByKode.set(kEq.toUpperCase(), { kode_equipment: kEq, equipment: nEq });
        eqByName.set(nEq.toUpperCase(), { kode_equipment: kEq, equipment: nEq });
      }
      if (kSub && nSub && kEq && nEq) {
        const entry = {
          kode_equipment: kEq,
          equipment: nEq,
          kode_sub_equipment: kSub,
          sub_equipment: nSub,
        };
        subByKode.set(kSub.toUpperCase(), entry);
        subByEqAndName.set(`${kEq.toUpperCase()}|${nSub.toUpperCase()}`, entry);
      }
    }

    function nextAutoId(cat: string): string {
      const prefix = CATEGORY_PREFIX[cat] || 'M';
      let seq = (maxSeqByPrefix[prefix] ?? 0) + 1;
      let candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
      while (existingIdSet.has(candidate)) {
        seq++;
        candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
      }
      maxSeqByPrefix[prefix] = seq;
      return candidate;
    }

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: Array<{ row: number; item_id: string; reason: string }> = [];

    const totalDataRows = Math.max(0, ws.rowCount - 1);
    const truncatedCount = Math.max(0, totalDataRows - MAX_IMPORT_ROWS);
    const maxRow = Math.min(ws.rowCount, MAX_IMPORT_ROWS + 1);
    for (let r = 2; r <= maxRow; r++) {
      const row = ws.getRow(r);
      const getVal = (col: number | null) => (col ? cellToText(row.getCell(col).value) : '');

      const rawId = getVal(idxItemId).toUpperCase();
      const rawCat = getVal(idxCategory).toUpperCase();
      const desc = getVal(idxDesc);
      const unitRaw = getVal(idxUnit);

      if (!rawId && !rawCat && !desc && !unitRaw) continue;
      if (rawId === 'CONTOH-HAPUS') {
        skippedCount++;
        continue;
      }

      if (!ALLOWED_CATEGORIES.has(rawCat)) {
        errors.push({
          row: r,
          item_id: rawId || '(Auto)',
          reason: `Category "${rawCat || '-'}" tidak valid. Gunakan MECHANICAL, ELECTRICAL, CONSUMABLE, atau SERVICE.`,
        });
        continue;
      }
      if (!desc) {
        errors.push({
          row: r,
          item_id: rawId || '(Auto)',
          reason: 'Descriptions wajib diisi.',
        });
        continue;
      }

      const isService = rawCat === 'SERVICE';
      const unit = unitRaw || (isService ? 'lot' : 'pcs');
      const typeName = getVal(idxType) || (isService ? 'Jasa / Service' : null);
      const subCategory = getVal(idxSubCat) || null;
      const location = getVal(idxLoc) || null;
      const defaultSupplier = getVal(idxSupplier) || null;

      const curStockNum = parseOptionalNumber(getVal(idxStock));
      const minStockNum = parseOptionalNumber(getVal(idxMin));
      const maxStockNum = parseOptionalNumber(getVal(idxMax));
      const leadNum = parseOptionalNumber(getVal(idxLead));

      if (
        (curStockNum !== null && (Number.isNaN(curStockNum) || curStockNum < 0)) ||
        (minStockNum !== null && (Number.isNaN(minStockNum) || minStockNum < 0)) ||
        (maxStockNum !== null && (Number.isNaN(maxStockNum) || maxStockNum < 0)) ||
        (leadNum !== null && (Number.isNaN(leadNum) || leadNum < 1))
      ) {
        errors.push({
          row: r,
          item_id: rawId || '(Auto)',
          reason:
            leadNum !== null && !Number.isNaN(leadNum) && leadNum < 1
              ? 'Nilai Lead Time minimal 1 hari.'
              : 'Nilai angka Current Stock / Min Stock / Max Stock / Lead Time tidak valid atau negatif.',
        });
        continue;
      }

      const currentStock = isService ? 0 : curStockNum ?? 0;
      const minStock = isService ? 0 : minStockNum ?? 1;
      const maxStock = isService ? null : maxStockNum;
      if (!isService && maxStock !== null && maxStock < minStock) {
        errors.push({
          row: r,
          item_id: rawId || '(Auto)',
          reason: `Stok Maksimum (${maxStock}) tidak boleh lebih kecil dari Stok Minimum (${minStock}).`,
        });
        continue;
      }
      const leadTimeDays = leadNum !== null ? Math.max(1, Math.round(leadNum)) : 7;

      const rawLocImp = getVal(idxLocalImp).toLowerCase();
      const localImport = rawLocImp === 'import' ? 'Import' : 'Local';

      const rawRisk = getVal(idxRisk).toLowerCase();
      const riskLevel =
        rawRisk === 'low'
          ? 'Low'
          : rawRisk === 'high'
            ? 'High'
            : rawRisk === 'critical'
              ? 'Critical'
              : 'Medium';
      const isCritical = isService ? false : parseBoolFlag(getVal(idxCritical));

      const rawEq = getVal(idxEq);
      const rawSubEq = getVal(idxSubEq);
      let kodeEquipment = 'SMP-GEN';
      let equipment = 'GENERAL';
      let kodeSubEquipment: string | null = null;
      let subEquipment: string | null = null;

      if (rawSubEq) {
        const hitSub = subByKode.get(rawSubEq.toUpperCase());
        if (hitSub) {
          kodeEquipment = hitSub.kode_equipment;
          equipment = hitSub.equipment;
          kodeSubEquipment = hitSub.kode_sub_equipment;
          subEquipment = hitSub.sub_equipment;
        }
      }
      if (rawEq && rawEq.toUpperCase() !== 'SMP-GEN' && rawEq.toUpperCase() !== 'GENERAL') {
        const hitEq = eqByKode.get(rawEq.toUpperCase()) || eqByName.get(rawEq.toUpperCase());
        if (hitEq) {
          kodeEquipment = hitEq.kode_equipment;
          equipment = hitEq.equipment;
        } else if (!kodeSubEquipment) {
          kodeEquipment = rawEq.toUpperCase();
          equipment = rawEq;
        }
      }
      if (rawSubEq && !kodeSubEquipment) {
        const hitByName = subByEqAndName.get(`${kodeEquipment.toUpperCase()}|${rawSubEq.toUpperCase()}`);
        if (hitByName) {
          kodeSubEquipment = hitByName.kode_sub_equipment;
          subEquipment = hitByName.sub_equipment;
        } else {
          subEquipment = rawSubEq;
        }
      }

      const targetItemId = rawId || nextAutoId(rawCat);
      const exists = existingIdSet.has(targetItemId);

      try {
        if (exists) {
          if (duplicateMode === 'SKIP') {
            skippedCount++;
            continue;
          }
          await sql`
            UPDATE master_parts
            SET
              category = ${rawCat},
              type_name = COALESCE(${typeName}::text, type_name),
              sub_category = COALESCE(${subCategory}::text, sub_category),
              descriptions = ${desc},
              unit = ${unit},
              kode_equipment = ${kodeEquipment},
              equipment = ${equipment},
              sub_equipment = ${subEquipment},
              location = COALESCE(${location}::text, location),
              min_stock = ${minStock}::numeric,
              max_stock = CASE WHEN ${isService}::boolean THEN NULL ELSE COALESCE(${maxStock}::numeric, max_stock) END,
              lead_time_days = ${leadTimeDays}::int,
              local_import = ${localImport},
              risk_level = ${riskLevel},
              default_supplier = COALESCE(${defaultSupplier}::text, default_supplier),
              is_critical = ${isCritical},
              updated_at = NOW()
            WHERE item_id = ${targetItemId}
          `;
          updatedCount++;
        } else {
          await sql`
            INSERT INTO master_parts (
              item_id, category, type_name, sub_category, descriptions, unit,
              kode_equipment, equipment, sub_equipment, location,
              min_stock, max_stock, lead_time_days, local_import,
              risk_level, default_supplier, current_stock, is_critical, aktif, updated_at
            ) VALUES (
              ${targetItemId},
              ${rawCat},
              ${typeName},
              ${subCategory},
              ${desc},
              ${unit},
              ${kodeEquipment},
              ${equipment},
              ${subEquipment},
              ${location},
              ${minStock}::numeric,
              ${maxStock}::numeric,
              ${leadTimeDays}::int,
              ${localImport},
              ${riskLevel},
              ${defaultSupplier},
              ${currentStock}::numeric,
              ${isCritical},
              TRUE,
              NOW()
            )
          `;
          existingIdSet.add(targetItemId);
          insertedCount++;
        }

        if (kodeEquipment && kodeEquipment !== 'SMP-GEN') {
          try {
            await sql`
              INSERT INTO part_equipment_usages (
                item_id, kode_equipment, equipment, kode_sub_equipment, sub_equipment
              )
              SELECT
                ${targetItemId},
                ${kodeEquipment},
                ${equipment},
                ${kodeSubEquipment},
                ${subEquipment}
              WHERE NOT EXISTS (
                SELECT 1
                FROM part_equipment_usages
                WHERE item_id = ${targetItemId}
                  AND kode_equipment = ${kodeEquipment}
                  AND COALESCE(kode_sub_equipment, '') = COALESCE(${kodeSubEquipment}, '')
                  AND COALESCE(sub_equipment, '') = COALESCE(${subEquipment}, '')
              )
            `;
          } catch {
            // Abaikan jika tabel part_equipment_usages belum tersedia
          }
        }
      } catch (rowErr: unknown) {
        errors.push({
          row: r,
          item_id: targetItemId,
          reason: rowErr instanceof Error ? rowErr.message : 'Gagal menyimpan baris ke database.',
        });
      }
    }

    const messageParts = [`${insertedCount} item baru ditambahkan`];
    if (updatedCount > 0) messageParts.push(`${updatedCount} diperbarui`);
    if (skippedCount > 0) messageParts.push(`${skippedCount} dilewati`);
    if (errors.length > 0) messageParts.push(`${errors.length} baris gagal`);
    const warning =
      truncatedCount > 0
        ? `Peringatan: File berisi ${totalDataRows} baris data; hanya ${MAX_IMPORT_ROWS} baris pertama yang diproses (${truncatedCount} baris selebihnya tidak diimpor).`
        : null;
    if (warning) {
      messageParts.push(`${truncatedCount} baris melewati batas ${MAX_IMPORT_ROWS} baris`);
    }

    return NextResponse.json({
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      truncatedCount,
      ...(warning ? { warning } : {}),
      errorCount: errors.length,
      errors: errors.slice(0, 50),
      message: `Import Excel selesai: ${messageParts.join(', ')}.${warning ? ` ${warning}` : ''}`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memproses file Excel sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
