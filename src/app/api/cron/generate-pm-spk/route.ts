import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const secret = searchParams.get('secret') || req.headers.get('x-cron-secret');
  const pin = searchParams.get('pin');
  const testDate = searchParams.get('date');

  if (secret !== process.env.CRON_SECRET && pin !== process.env.MAINTENANCE_PIN) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const res = testDate
      ? await sql`SELECT generate_spk_pm_h3(${testDate}::date) AS created`
      : await sql`SELECT generate_spk_pm_h3() AS created`;

    return NextResponse.json({
      success: true,
      spk_pm_terbit: res[0]?.created ?? 0,
      target_date: testDate || 'CURRENT_DATE + 3',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal generate SPK PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
