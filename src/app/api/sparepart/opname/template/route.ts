import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageInventory } from '@/lib/roles';
import { getWibDateString } from '@/lib/sparepart';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !canManageInventory(user.role_akses)) {
      return NextResponse.json(
        { error: 'Hanya Staff/Supervisor atau Manager Maintenance yang dapat mengunduh template Stock Opname.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const category = (searchParams.get('category') || 'ALL').trim().toUpperCase();

    const rows = await sql`
      SELECT
        item_id,
        descriptions,
        category,
        COALESCE(location, '') AS location,
        COALESCE(unit, 'pcs') AS unit,
        COALESCE(current_stock, 0)::float8 AS current_stock
      FROM master_parts
      WHERE aktif = TRUE
        AND UPPER(COALESCE(category, '')) <> 'SERVICE'
        AND (${category} = 'ALL' OR UPPER(COALESCE(category, '')) = ${category})
      ORDER BY COALESCE(NULLIF(TRIM(location), ''), 'ZZZ') ASC, item_id ASC
    `;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    const ws = wb.addWorksheet('Stock Opname', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    ws.columns = [
      { header: 'Item ID', key: 'item_id', width: 14 },
      { header: 'Deskripsi', key: 'descriptions', width: 42 },
      { header: 'Kategori', key: 'category', width: 15 },
      { header: 'Lokasi Rak', key: 'location', width: 16 },
      { header: 'Satuan', key: 'unit', width: 10 },
      { header: 'Stok Sistem', key: 'current_stock', width: 14 },
      { header: 'Stok Fisik Aktual', key: 'actual_stock', width: 18 },
      { header: 'Kondisi Fisik', key: 'physical_condition', width: 15 },
      { header: 'Catatan', key: 'remark', width: 28 },
    ];

    const headerRow = ws.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell, colNumber) => {
      const isInputCol = colNumber >= 7;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isInputCol ? 'FF0F766E' : 'FF0369A1' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    for (const r of rows) {
      const added = ws.addRow({
        item_id: r.item_id,
        descriptions: r.descriptions,
        category: r.category,
        location: r.location,
        unit: r.unit,
        current_stock: Number(r.current_stock ?? 0),
        actual_stock: '',
        physical_condition: 'Good',
        remark: '',
      });

      added.eachCell((cell, colNumber) => {
        cell.alignment = {
          vertical: 'middle',
          horizontal: [1, 3, 5, 6, 7, 8].includes(colNumber) ? 'center' : 'left',
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
        if (colNumber === 7) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEFCE8' } };
        }
      });

      added.getCell(8).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Good,Damaged,Obsolete"'],
      };
    }

    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: ws.columns.length },
    };

    const guide = wb.addWorksheet('Petunjuk');
    guide.columns = [
      { header: 'Aturan Pengisian Template Stock Opname SUQMA CMMS', key: 'rule', width: 90 },
    ];
    guide.getRow(1).font = { bold: true, size: 12 };
    guide.addRow({ rule: '1. Jangan ubah kolom Item ID (kolom A) karena menjadi kunci pencocokan ke Master Parts.' });
    guide.addRow({ rule: '2. Isi angka hasil hitung fisik di kolom "Stok Fisik Aktual" (kolom G, warna kuning). Angka 0 diperbolehkan.' });
    guide.addRow({ rule: '3. Baris yang kolom "Stok Fisik Aktual"-nya dibiarkan KOSONG akan dilewati otomatis (cocok untuk opname parsial per rak).' });
    guide.addRow({ rule: '4. Pilih Kondisi Fisik (kolom H): Good, Damaged, atau Obsolete.' });
    guide.addRow({ rule: '5. Setelah diunggah, semua baris masuk sebagai DRAFT (saldo belum berubah) sampai di-Posting oleh Manager Maintenance / Plant Manager.' });

    const buffer = await wb.xlsx.writeBuffer();
    const todayStr = getWibDateString();
    const safeCat = category.replace(/[^A-Z0-9_-]/g, '_');
    const filename = `Template_Stock_Opname_SUQMA_${safeCat}_${todayStr}.xlsx`;

    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat template Excel Stock Opname';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
