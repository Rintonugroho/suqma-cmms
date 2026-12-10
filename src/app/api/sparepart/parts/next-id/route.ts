import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { canRegisterMasterPart } from '@/lib/roles';
import { generateNextItemId, getCategoryPrefix } from '@/lib/sparepart';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !canRegisterMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses ditolak. Registrasi part baru hanya untuk Admin Sistem atau Manager Maintenance.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const category = String(searchParams.get('category') || '').trim();
    if (!getCategoryPrefix(category)) {
      return NextResponse.json(
        { error: 'Kategori wajib dipilih (MECHANICAL, ELECTRICAL, CONSUMABLE, atau SERVICE).' },
        { status: 400 }
      );
    }

    const itemId = await generateNextItemId(category);
    return NextResponse.json({ success: true, item_id: itemId });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat Item ID';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
