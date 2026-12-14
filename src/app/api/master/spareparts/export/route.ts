import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageUsers } from '@/lib/roles';

interface UsageEntry {
  equipment?: string | null;
  sub_equipment?: string | null;
}

function formatEquipmentAndSub(row: Record<string, unknown>) {
  const usages: UsageEntry[] = Array.isArray(row.usages) ? (row.usages as UsageEntry[]) : [];
  if (usages.length > 0) {
    const eqList = Array.from(
      new Set(usages.map((u) => String(u.equipment || '').trim()).filter(Boolean))
    );
    const subList = Array.from(
      new Set(usages.map((u) => String(u.sub_equipment || '').trim()).filter(Boolean))
    );
    return {
      equipment:
        eqList.length > 0
          ? eqList.join(', ')
          : String(row.equipment || 'GENERAL').trim() || 'GENERAL',
      sub_equipment:
        subList.length > 0
          ? subList.join(', ')
          : String(row.sub_equipment || '').trim() || '-',
    };
  }
  return {
    equipment: String(row.equipment || 'GENERAL').trim() || 'GENERAL',
    sub_equipment: String(row.sub_equipment || '').trim() || '-',
  };
}

function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageUsers(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Export Excel Master Sparepart hanya dapat diakses oleh Admin Sistem.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || 'SPAREPART').trim().toUpperCase();
    const equipment = (searchParams.get('equipment') || 'ALL').trim();
    const qPattern = q ? `%${q}%` : null;

    const rows = await sql`
      SELECT
        p.item_id,
        p.descriptions,
        p.equipment,
        p.sub_equipment,
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'equipment', u.equipment,
                'sub_equipment', u.sub_equipment
              ) ORDER BY u.equipment ASC, u.sub_equipment ASC NULLS FIRST
            )
            FROM part_equipment_usages u
            WHERE u.item_id = p.item_id
          ),
          '[]'::json
        ) AS usages
      FROM master_parts p
      WHERE p.aktif = TRUE
        AND (
          ${category} = 'ALL'
          OR (${category} = 'SPAREPART' AND UPPER(TRIM(COALESCE(p.category, ''))) <> 'SERVICE')
          OR UPPER(TRIM(COALESCE(p.category, ''))) = ${category}
        )
        AND (
          ${equipment} = 'ALL'
          OR UPPER(TRIM(COALESCE(p.kode_equipment, ''))) = UPPER(${equipment})
          OR UPPER(TRIM(COALESCE(p.equipment, ''))) = UPPER(${equipment})
          OR EXISTS (
            SELECT 1 FROM part_equipment_usages u
            WHERE u.item_id = p.item_id
              AND (
                UPPER(TRIM(COALESCE(u.kode_equipment, ''))) = UPPER(${equipment})
                OR UPPER(TRIM(COALESCE(u.equipment, ''))) = UPPER(${equipment})
              )
          )
        )
        AND (
          ${qPattern}::text IS NULL
          OR p.item_id ILIKE ${qPattern}
          OR COALESCE(p.descriptions, '') ILIKE ${qPattern}
          OR COALESCE(p.equipment, '') ILIKE ${qPattern}
          OR COALESCE(p.sub_equipment, '') ILIKE ${qPattern}
          OR EXISTS (
            SELECT 1 FROM part_equipment_usages u
            WHERE u.item_id = p.item_id
              AND (
                COALESCE(u.equipment, '') ILIKE ${qPattern}
                OR COALESCE(u.sub_equipment, '') ILIKE ${qPattern}
              )
          )
        )
      ORDER BY p.item_id ASC
    `;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();

    const ws = wb.addWorksheet('Master Sparepart', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    ws.columns = [
      { header: 'No', key: 'no', width: 7 },
      { header: 'Item ID', key: 'item_id', width: 15 },
      { header: 'Nama Part', key: 'nama_part', width: 48 },
      { header: 'Equipment', key: 'equipment', width: 30 },
      { header: 'Sub Equipment', key: 'sub_equipment', width: 36 },
    ];

    const headerRow = ws.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF334155' } },
        bottom: { style: 'thin', color: { argb: 'FF334155' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } },
      };
    });

    rows.forEach((r, idx) => {
      const formatted = formatEquipmentAndSub(r);
      const excelRow = ws.addRow({
        no: idx + 1,
        item_id: String(r.item_id),
        nama_part: String(r.descriptions || ''),
        equipment: formatted.equipment,
        sub_equipment: formatted.sub_equipment,
      });

      const isEven = (idx + 1) % 2 === 0;
      excelRow.eachCell((cell, colNumber) => {
        cell.font = { size: 10, bold: colNumber === 2 };
        cell.alignment = {
          vertical: 'top',
          horizontal: colNumber === 1 || colNumber === 2 ? 'center' : 'left',
          wrapText: colNumber >= 3,
        };
        if (isEven) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    ws.autoFilter = 'A1:E1';

    const rawBuf = await wb.xlsx.writeBuffer();
    const bytes = new Uint8Array(Buffer.from(rawBuf));
    const filename = `Master_Sparepart_SUQMA_${getTodayWib()}.xlsx`;

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Master Sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
