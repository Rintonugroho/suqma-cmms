import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canManageUsers } from '@/lib/roles';

function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function styleSheet(ws: ExcelJS.Worksheet) {
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const header = ws.getRow(1);
  header.height = 24;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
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
  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) return;
    row.eachCell((cell) => {
      cell.font = { size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canManageUsers(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Export Excel Master Data hanya dapat diakses oleh Admin Sistem.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const type = (searchParams.get('type') || '').trim().toLowerCase();
    const q = (searchParams.get('q') || '').trim();
    const qPattern = q ? `%${q}%` : null;
    const dateStamp = todayWib();

    const wb = new ExcelJS.Workbook();
    wb.creator = 'SUQMA CMMS';
    wb.created = new Date();
    let filename = `Master_Data_SUQMA_${dateStamp}.xlsx`;

    if (type === 'aset') {
      const rows = await sql`
        SELECT no_urut, grup_equipment, kode_equipment, equipment, kode_sub_equipment, sub_equipment
        FROM master_equipment_sub
        WHERE (
          ${qPattern}::text IS NULL
          OR COALESCE(grup_equipment, '') ILIKE ${qPattern}
          OR equipment ILIKE ${qPattern}
          OR kode_equipment ILIKE ${qPattern}
          OR sub_equipment ILIKE ${qPattern}
          OR kode_sub_equipment ILIKE ${qPattern}
        )
        ORDER BY no_urut ASC, kode_equipment ASC, kode_sub_equipment ASC
      `;
      const ws = wb.addWorksheet('Struktur Aset');
      ws.columns = [
        { header: 'No Urut', key: 'no_urut', width: 10 },
        { header: 'Grup Equipment', key: 'grup_equipment', width: 26 },
        { header: 'Kode Equipment', key: 'kode_equipment', width: 18 },
        { header: 'Equipment', key: 'equipment', width: 28 },
        { header: 'Kode Sub-Equipment', key: 'kode_sub_equipment', width: 22 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 38 },
      ];
      rows.forEach((r) => ws.addRow(r));
      styleSheet(ws);
      filename = `Master_Struktur_Aset_SUQMA_${dateStamp}.xlsx`;
    } else if (type === 'departemen') {
      const rows = await sql`
        SELECT id_departemen, nama_departemen
        FROM master_departemen
        WHERE (${qPattern}::text IS NULL OR nama_departemen ILIKE ${qPattern})
        ORDER BY id_departemen ASC
      `;
      const ws = wb.addWorksheet('Master Departemen');
      ws.columns = [
        { header: 'No', key: 'no', width: 8 },
        { header: 'ID Departemen', key: 'id_departemen', width: 16 },
        { header: 'Nama Departemen', key: 'nama_departemen', width: 40 },
      ];
      rows.forEach((r, idx) =>
        ws.addRow({ no: idx + 1, id_departemen: r.id_departemen, nama_departemen: r.nama_departemen })
      );
      styleSheet(ws);
      filename = `Master_Departemen_SUQMA_${dateStamp}.xlsx`;
    } else if (type === 'teknisi') {
      const rows = await sql`
        SELECT id_teknisi, nik, nama_karyawan, nama_panggilan, jabatan_role, seksi_line, aktif
        FROM master_teknisi
        WHERE aktif = TRUE
          AND COALESCE(status_akun, 'ACTIVE') <> 'NONAKTIF'
          AND (
            ${qPattern}::text IS NULL
            OR nama_karyawan ILIKE ${qPattern}
            OR nama_panggilan ILIKE ${qPattern}
            OR COALESCE(jabatan_role, '') ILIKE ${qPattern}
            OR COALESCE(seksi_line, '') ILIKE ${qPattern}
          )
        ORDER BY id_teknisi ASC
      `;
      const ws = wb.addWorksheet('Master Teknisi');
      ws.columns = [
        { header: 'No', key: 'no', width: 8 },
        { header: 'NIK', key: 'nik', width: 16 },
        { header: 'Nama Karyawan', key: 'nama_karyawan', width: 30 },
        { header: 'Nama Panggilan', key: 'nama_panggilan', width: 20 },
        { header: 'Jabatan / Role', key: 'jabatan_role', width: 24 },
        { header: 'Seksi / Line', key: 'seksi_line', width: 22 },
        { header: 'Status', key: 'status', width: 12 },
      ];
      rows.forEach((r, idx) =>
        ws.addRow({
          no: idx + 1,
          nik: r.nik || '-',
          nama_karyawan: r.nama_karyawan,
          nama_panggilan: r.nama_panggilan,
          jabatan_role: r.jabatan_role || '-',
          seksi_line: r.seksi_line || '-',
          status: r.aktif ? 'AKTIF' : 'NONAKTIF',
        })
      );
      styleSheet(ws);
      filename = `Master_Teknisi_SUQMA_${dateStamp}.xlsx`;
    } else if (type === 'template_pm') {
      const freq = (searchParams.get('freq') || 'ALL').trim();
      const rows = await sql`
        SELECT
          kode_task, kode_equipment, equipment, kode_sub_equipment, sub_equipment,
          frekuensi, pekerjaan_pm, metode_pemeriksaan, kriteria_standar,
          pelaksana_usulan, durasi_estimasi_menit, jumlah_personel,
          is_predictive, parameter_ukur, satuan_ukur
        FROM master_task_list
        WHERE (${freq} = 'ALL' OR LOWER(TRIM(COALESCE(frekuensi, ''))) = LOWER(${freq}))
          AND COALESCE(UPPER(TRIM(kode_equipment)), '') <> ALL(
            ARRAY(
              SELECT DISTINCT UPPER(TRIM(me.kode_equipment))
              FROM master_equipment_sub me
              WHERE UPPER(TRIM(COALESCE(me.status_aset, 'ACTIVE'))) IN ('ON_ORDER', 'COMMISSIONING', 'INACTIVE')
                AND NULLIF(TRIM(me.kode_equipment), '') IS NOT NULL
            )
          )
          AND (
            ${qPattern}::text IS NULL
            OR kode_task ILIKE ${qPattern}
            OR COALESCE(equipment, '') ILIKE ${qPattern}
            OR COALESCE(sub_equipment, '') ILIKE ${qPattern}
            OR pekerjaan_pm ILIKE ${qPattern}
          )
        ORDER BY kode_equipment ASC, kode_task ASC
      `;
      const ws = wb.addWorksheet('Template PM');
      ws.columns = [
        { header: 'Kode Task', key: 'kode_task', width: 22 },
        { header: 'Kode Mesin', key: 'kode_equipment', width: 14 },
        { header: 'Equipment', key: 'equipment', width: 24 },
        { header: 'Kode Sub', key: 'kode_sub_equipment', width: 18 },
        { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
        { header: 'Frekuensi', key: 'frekuensi', width: 14 },
        { header: 'Pekerjaan PM', key: 'pekerjaan_pm', width: 44 },
        { header: 'Metode Pemeriksaan', key: 'metode_pemeriksaan', width: 26 },
        { header: 'Kriteria Standar', key: 'kriteria_standar', width: 32 },
        { header: 'Pelaksana Usulan', key: 'pelaksana_usulan', width: 18 },
        { header: 'Durasi (Menit)', key: 'durasi_estimasi_menit', width: 14 },
        { header: 'Personel', key: 'jumlah_personel', width: 10 },
        { header: 'Predictive', key: 'predictive', width: 12 },
        { header: 'Parameter Ukur', key: 'parameter_ukur', width: 22 },
        { header: 'Satuan', key: 'satuan_ukur', width: 12 },
      ];
      rows.forEach((r) =>
        ws.addRow({
          ...r,
          predictive: r.is_predictive ? 'YA' : 'TIDAK',
        })
      );
      styleSheet(ws);
      filename = `Master_Template_PM_SUQMA_${dateStamp}.xlsx`;
    } else if (type === 'kategori_sparepart') {
      const cat = (searchParams.get('category') || 'ALL').trim().toUpperCase();
      const family = (searchParams.get('family') || 'ALL').trim();
      const rows = await sql`
        WITH part_counts AS (
          SELECT
            UPPER(TRIM(category)) AS cat_key,
            LOWER(TRIM(COALESCE(sub_category, ''))) AS sub_key,
            COUNT(*)::int AS cnt
          FROM master_parts
          GROUP BY 1, 2
        )
        SELECT
          c.sub_cat_code,
          UPPER(TRIM(c.category)) AS category,
          COALESCE(c.type_code, '') AS type_code,
          TRIM(c.type_name) AS type_name,
          TRIM(c.sub_category) AS sub_category,
          COALESCE(c.description, '') AS description,
          COALESCE(pc.cnt, 0)::int AS sku_count
        FROM master_part_categories c
        LEFT JOIN part_counts pc
          ON pc.cat_key = UPPER(TRIM(c.category))
         AND pc.sub_key = LOWER(TRIM(c.sub_category))
        WHERE (${cat} = 'ALL' OR UPPER(TRIM(c.category)) = ${cat})
          AND (${family} = 'ALL' OR LOWER(TRIM(COALESCE(c.type_name, ''))) = LOWER(${family}))
          AND (
            ${qPattern}::text IS NULL
            OR c.sub_cat_code ILIKE ${qPattern}
            OR COALESCE(c.type_name, '') ILIKE ${qPattern}
            OR COALESCE(c.sub_category, '') ILIKE ${qPattern}
            OR COALESCE(c.description, '') ILIKE ${qPattern}
          )
        ORDER BY UPPER(TRIM(c.category)) ASC, TRIM(c.type_name) ASC, TRIM(c.sub_category) ASC
      `;
      const ws = wb.addWorksheet('Kategori Sparepart');
      ws.columns = [
        { header: 'No', key: 'no', width: 8 },
        { header: 'Kode Sub-Kategori', key: 'sub_cat_code', width: 20 },
        { header: 'Kategori Utama', key: 'category', width: 16 },
        { header: 'Kode Tipe', key: 'type_code', width: 14 },
        { header: 'Kelompok / Tipe', key: 'type_name', width: 28 },
        { header: 'Sub-Kategori / Jenis', key: 'sub_category', width: 32 },
        { header: 'Deskripsi', key: 'description', width: 34 },
        { header: 'Jumlah SKU', key: 'sku_count', width: 14 },
      ];
      rows.forEach((r, idx) => ws.addRow({ no: idx + 1, ...r }));
      styleSheet(ws);
      filename = `Master_Kategori_Sparepart_SUQMA_${dateStamp}.xlsx`;
    } else {
      return NextResponse.json({ error: 'Parameter type export tidak valid.' }, { status: 400 });
    }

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
    const message = error instanceof Error ? error.message : 'Gagal mengekspor Master Data ke Excel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
