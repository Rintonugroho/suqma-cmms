import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getSpkBadges } from '@/lib/spkBadge';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  const [badge] = await getSpkBadges(user.id_teknisi);
  return NextResponse.json({ badge: badge ? { userId: badge.userId, open: badge.open, pending: badge.pending, revision: badge.revision } : null }, { headers: { 'Cache-Control': 'private, no-store' } });
}
