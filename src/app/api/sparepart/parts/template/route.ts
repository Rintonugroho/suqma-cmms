import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canRegisterMasterPart } from '@/lib/roles';

function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function styleHeaderRow(ws: ExcelJS.Worksheet, requiredCols: number[] = []) {
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const header = ws.getRow(1);
  header.height = 26;
  const reqSet = new Set(requiredCols);
  header.eachCell((cell, colNumber) => {
    const isReq = reqSet.has(colNumber);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isReq ? 'FF0369A1' : 'FF0F172A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: ws.columnCount },
  };
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canRegisterMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Export template import sparepart khusus Admin Sistem atau Manager Maintenance.' },
        { status: 403 }
      );
    }

    const [equipRows, catRows] = await Promise.all([
      sql`
        SELECT kode_equipment, equipment, kode_sub_equipment, sub_equipment
        FROM master_equipment_sub
        ORDER BY equipment ASC, sub_equipment ASC
      `.catch(() => []),
      sql`
        SELECT category, type_name, sub_category
        FROM master_part_categories
        ORDER BY category ASC, type_name ASC, sub_category ASC
      `.catch(() => []),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    // Sheet 1: Template Import Part
    const ws = wb.addWorksheet('TEMPLATE_IMPORT_PART');
    ws.columns = [
      { header: 'Item ID', key: 'item_id', width: 15 },
      { header: 'Category *', key: 'category', width: 15 },
      { header: 'Descriptions *', key: 'descriptions', width: 42 },
      { header: 'Unit *', key: 'unit', width: 11 },
      { header: 'Type / Kelompok', key: 'type_name', width: 22 },
      { header: 'Sub-Category', key: 'sub_category', width: 24 },
      { header: 'Kode Equipment', key: 'kode_equipment', width: 18 },
      { header: 'Kode Sub-Equipment', key: 'kode_sub_equipment', width: 22 },
      { header: 'Location', key: 'location', width: 14 },
      { header: 'Current Stock', key: 'current_stock', width: 14 },
      { header: 'Min Stock', key: 'min_stock', width: 12 },
      { header: 'Max Stock', key: 'max_stock', width: 12 },
      { header: 'Lead Time (Hari)', key: 'lead_time_days', width: 16 },
      { header: 'Local / Import', key: 'local_import', width: 14 },
      { header: 'Risk Level', key: 'risk_level', width: 13 },
      { header: 'Critical (YA/TIDAK)', key: 'is_critical', width: 18 },
      { header: 'Default Supplier', key: 'default_supplier', width: 26 },
    ];
    styleHeaderRow(ws, [2, 3, 4]);

    // Baris contoh (otomatis dilewati oleh parser jika masih bertanda CONTOH-HAPUS)
    const sampleRow = ws.addRow({
      item_id: 'CONTOH-HAPUS',
      category: 'MECHANICAL',
      descriptions: 'Ball Bearing SKF 6207-2Z/C3 (Baris contoh — otomatis dilewati saat import)',
      unit: 'pcs',
      type_name: 'Bearing',
      sub_category: 'Ball Bearing',
      kode_equipment: 'SMP-GEN',
      kode_sub_equipment: '',
      location: 'R1-A2',
      current_stock: 4,
      min_stock: 2,
      max_stock: 10,
      lead_time_days: 7,
      local_import: 'Local',
      risk_level: 'Medium',
      is_critical: 'TIDAK',
      default_supplier: 'CV Contoh Supplier',
    });
    sampleRow.eachCell((cell) => {
      cell.font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    });

    // Pasang dropdown validasi Excel pada baris 2..500
    for (let r = 2; r <= 500; r++) {
      ws.getCell(r, 2).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"MECHANICAL,ELECTRICAL,CONSUMABLE,SERVICE"'],
      };
      ws.getCell(r, 14).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Local,Import"'],
      };
      ws.getCell(r, 15).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Low,Medium,High,Critical"'],
      };
      ws.getCell(r, 16).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"TIDAK,YA"'],
      };
    }

    // Sheet 2: Referensi Equipment & Sub-Equipment
    const wsEq = wb.addWorksheet('REF_EQUIPMENT');
    wsEq.columns = [
      { header: 'Kode Equipment', key: 'kode_equipment', width: 18 },
      { header: 'Nama Equipment', key: 'equipment', width: 28 },
      { header: 'Kode Sub-Equipment', key: 'kode_sub_equipment', width: 22 },
      { header: 'Nama Sub-Equipment', key: 'sub_equipment', width: 38 },
    ];
    styleHeaderRow(wsEq);
    wsEq.addRow({
      kode_equipment: 'SMP-GEN',
      equipment: 'GENERAL',
      kode_sub_equipment: '',
      sub_equipment: 'Umum / Tanpa Mesin Spesifik',
    });
    equipRows.forEach((r) => wsEq.addRow(r));

    // Sheet 3: Referensi Kategori Sparepart
    const wsCat = wb.addWorksheet('REF_KATEGORI');
    wsCat.columns = [
      { header: 'Category', key: 'category', width: 16 },
      { header: 'Type / Kelompok', key: 'type_name', width: 28 },
      { header: 'Sub-Category', key: 'sub_category', width: 32 },
    ];
    styleHeaderRow(wsCat);
    catRows.forEach((r) => wsCat.addRow(r));

    // Sheet 4: Petunjuk Pengisian
    const wsGuide = wb.addWorksheet('PETUNJUK');
    wsGuide.columns = [
      { header: 'Aturan Pengisian Template Import Sparepart SUQMA CMMS', key: 'info', width: 96 },
    ];
    styleHeaderRow(wsGuide, [1]);
    [
      '1. Isi data sparepart pada sheet "TEMPLATE_IMPORT_PART" mulai baris ke-3 (atau timpa baris ke-2). Baris dengan Item ID "CONTOH-HAPUS" otomatis dilewati.',
      '2. Kolom header biru bertanda (*) wajib diisi: Category * (MECHANICAL / ELECTRICAL / CONSUMABLE / SERVICE), Descriptions *, dan Unit *.',
      '3. Kolom "Item ID" boleh dikosongkan — sistem otomatis membuat nomor urut sesuai kategori (M-xxxx, E-xxxx, C-xxxx, S-xxxx).',
      '4. Jika "Kode Equipment" dikosongkan, otomatis diisi SMP-GEN (GENERAL). Gunakan referensi dari sheet "REF_EQUIPMENT".',
      '5. Untuk item bertipe SERVICE / JASA, Current Stock dan Min Stock otomatis disetel 0.',
      '6. Saat mengunggah file: mode "Lewati jika Item ID sudah ada" aman untuk penambahan massal; mode "Perbarui metadata" (khusus Admin Sistem) memperbarui data master TANPA mengubah stok berjalan.',
    ].forEach((text) => wsGuide.addRow({ info: text }));

    const filename = `Template_Import_Sparepart_SUQMA_${todayWib()}.xlsx`;
    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buf as ArrayBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat template Excel sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
