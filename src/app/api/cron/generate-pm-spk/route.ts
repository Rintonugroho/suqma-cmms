import { isCmmsAdmin } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { syncSpkBadges } from '@/lib/notify';
import { getSessionUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (String(process.env.DISABLE_CRON || '').trim().toLowerCase() === 'true') {
    return NextResponse.json({
      success: false,
      disabled: true,
      message: 'Cron PM dinonaktifkan pada environment Preview/Development.',
    });
  }

  const { searchParams } = new URL(req.url);
  const secret = searchParams.get('secret') || req.headers.get('x-cron-secret');
  const testDate = searchParams.get('date');

  const isCronValid = Boolean(secret && secret === process.env.CRON_SECRET);
  if (!isCronValid) {
    const user = await getSessionUser();
    if (!user || !isCmmsAdmin(user.role_akses)) {
      return NextResponse.json({ error: 'Unauthorized (Khusus Admin / Cron)' }, { status: 401 });
    }
  }

  try {
    const res = testDate
      ? await sql`SELECT generate_spk_pm_h3(${testDate}::date) AS created`
      : await sql`SELECT generate_spk_pm_h3() AS created`;

    if (Number(res[0]?.created) > 0) await syncSpkBadges();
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
