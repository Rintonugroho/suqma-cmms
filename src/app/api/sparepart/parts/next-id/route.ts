import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { canManageInventory } from '@/lib/roles';
import { generateNextItemId, getCategoryPrefix } from '@/lib/sparepart';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || !canManageInventory(user.role_akses)) {
      return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 });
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
