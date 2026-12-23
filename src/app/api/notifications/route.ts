import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getNotificationsForUser } from '@/lib/notificationCenter';
import type { NotificationModule, NotificationTab } from '@/lib/notificationConfig';

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  }

  try {
    const q = req.nextUrl.searchParams;
    const rawTab = (q.get('tab') || 'all').trim().toLowerCase();
    const tab: NotificationTab =
      rawTab === 'unread' || rawTab === 'action' ? rawTab : 'all';

    const rawMod = (q.get('module') || 'ALL').trim().toUpperCase();
    const validMods: NotificationModule[] = ['ALL', 'SPK', 'PM', 'PROCUREMENT', 'SHIFT', 'INVENTORY'];
    const mod: NotificationModule = validMods.includes(rawMod as NotificationModule)
      ? (rawMod as NotificationModule)
      : 'ALL';

    const page = Math.max(1, Number(q.get('page') || 1) || 1);
    const pageSize = Math.min(50, Math.max(5, Number(q.get('pageSize') || 20) || 20));

    const payload = await getNotificationsForUser(
      {
        id_teknisi: Number(user.id_teknisi),
        nama_panggilan: String(user.nama_panggilan || ''),
        nama_karyawan: String(user.nama_karyawan || ''),
        role_akses: String(user.role_akses || ''),
        is_system_admin: Boolean(user.is_system_admin),
      },
      { tab, module: mod, page, pageSize }
    );

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err: unknown) {
    console.error('NOTIFICATIONS_GET_FAILED:', err);
    return NextResponse.json(
      { error: 'Gagal memuat notifikasi terbaru.', code: 'NOTIFICATIONS_FETCH_FAILED' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
}
