import { isCmmsAdmin } from '@/lib/roles';
import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';


export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || !isCmmsAdmin(user.role_akses)) {
      return NextResponse.json({ error: 'Akses khusus Admin.' }, { status: 403 });
    }

    const samples = await sql`
      SELECT
        e.grup_equipment,
        t.kode_equipment,
        t.equipment,
        t.kode_sub_equipment,
        t.sub_equipment,
        t.kode_task,
        t.pekerjaan_pm,
        t.frekuensi,
        t.kondisi_mesin,
        t.durasi_estimasi_menit,
        t.pelaksana_usulan
      FROM master_task_list t
      LEFT JOIN master_equipment_sub e ON e.kode_sub_equipment = t.kode_sub_equipment
      WHERE UPPER(TRIM(COALESCE(e.status_aset, 'ACTIVE'))) = 'ACTIVE'
      ORDER BY t.kode_task ASC
      LIMIT 3
    `;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SUQMA CMMS';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('JADWAL_PM', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    sheet.columns = [
      { header: 'Week No.', key: 'week_no', width: 11 },
      { header: 'Date', key: 'date', width: 13 },
      { header: 'Day', key: 'day', width: 11 },
      { header: 'Grup Equipment', key: 'grup_equipment', width: 18 },
      { header: 'Kode Equipment', key: 'kode_equipment', width: 16 },
      { header: 'Equipment', key: 'equipment', width: 22 },
      { header: 'Kode Sub-Equipment', key: 'kode_sub_equipment', width: 20 },
      { header: 'Sub-Equipment', key: 'sub_equipment', width: 28 },
      { header: 'Kode Task', key: 'kode_task', width: 18 },
      { header: 'Maintenance Task', key: 'maintenance_task', width: 42 },
      { header: 'Frequency', key: 'frequency', width: 14 },
      { header: 'Kondisi Mesin', key: 'kondisi_mesin', width: 20 },
      { header: 'Durasi (Menit)', key: 'durasi_menit', width: 15 },
      { header: 'Responsible Party', key: 'responsible_party', width: 18 },
      { header: 'Comment', key: 'comment', width: 24 },
      { header: 'Status', key: 'status', width: 12 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0369A1' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    samples.forEach((s) => {
      sheet.addRow({
        week_no: 'W01',
        date: '2033-01-03',
        day: 'Senin',
        grup_equipment: s.grup_equipment || '',
        kode_equipment: s.kode_equipment || '',
        equipment: s.equipment || '',
        kode_sub_equipment: s.kode_sub_equipment || '',
        sub_equipment: s.sub_equipment || '',
        kode_task: s.kode_task || '',
        maintenance_task: s.pekerjaan_pm || '',
        frequency: s.frekuensi || '',
        kondisi_mesin: s.kondisi_mesin || '',
        durasi_menit: Number(s.durasi_estimasi_menit || 0),
        responsible_party: s.pelaksana_usulan || '',
        comment: '',
        status: 'Open',
      });
    });

    const guide = workbook.addWorksheet('PETUNJUK_IMPOR');
    guide.columns = [
      { header: 'Aturan Impor Jadwal PM Multi-Tahun', key: 'rule', width: 90 },
    ];
    guide.getRow(1).font = { bold: true };
    [
      '1. Kolom wajib diisi: Date (format YYYY-MM-DD atau tanggal Excel) dan Kode Task (harus cocok dengan master_task_list).',
      '2. Kolom lainnya (Equipment, Sub-Equipment, Grup, Maintenance Task, Frequency, Durasi, Responsible Party, Week No., Day) boleh dikosongkan dan akan otomatis diisi dari master_task_list.',
      '3. Jika Responsible Party diisi manual, gunakan nama_panggilan yang terdaftar di master_teknisi (misal: Adhi, Rijal, Restu, Putra, Adi Dwi, Ardi, Musyana, Fachri, Maulana).',
      '4. Hapus 3 baris contoh pada tab JADWAL_PM sebelum mengunggah jadwal asli tahun berikutnya.',
      '5. Baris dengan kombinasi Date + Kode Task yang sudah ada di database akan otomatis dilewati jika opsi Anti-Duplikat dicentang.',
    ].forEach((rule) => guide.addRow({ rule }));

    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="Template_Import_Jadwal_PM_SUQMA.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat template Excel';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
