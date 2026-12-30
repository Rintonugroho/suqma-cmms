import crypto from 'crypto';
import { isCmmsAdmin } from '@/lib/roles';
import { connection, NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { syncSpkBadges } from '@/lib/notify';
import { getSessionUser } from '@/lib/auth';

function extractCronSecret(req: NextRequest, searchParams: URLSearchParams): string | null {
  const authHeader = req.headers.get('authorization') || '';
  if (/^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }
  const headerSecret = req.headers.get('x-cron-secret')?.trim();
  if (headerSecret) return headerSecret;
  const querySecret = searchParams.get('secret')?.trim();
  if (querySecret) return querySecret;
  return null;
}

function timingSafeSecretMatch(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isValidCalendarYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function getWibDatePlusDays(days: number): string {
  const todayWib = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m, d] = todayWib.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  await connection();
  if (String(process.env.DISABLE_CRON || '').trim().toLowerCase() === 'true') {
    const message = 'Cron PM dinonaktifkan pada environment Preview/Development.';
    return NextResponse.json({
      success: false,
      disabled: true,
      error: message,
      message,
    });
  }

  const { searchParams } = new URL(req.url);
  const secret = extractCronSecret(req, searchParams);
  const rawDate = searchParams.get('date');
  const testDate = rawDate !== null ? rawDate.trim() : null;

  const isCronValid = timingSafeSecretMatch(secret, process.env.CRON_SECRET);
  if (!isCronValid) {
    const user = await getSessionUser();
    if (!user || !isCmmsAdmin(user.role_akses)) {
      return NextResponse.json({ error: 'Unauthorized (Khusus Admin / Cron)' }, { status: 401 });
    }
  }

  if (testDate && !isValidCalendarYmd(testDate)) {
    return NextResponse.json(
      { error: 'Parameter date tidak valid. Gunakan tanggal kalender YYYY-MM-DD yang valid.' },
      { status: 400 }
    );
  }

  const targetDate = testDate || getWibDatePlusDays(3);

  try {
    const res = await sql`SELECT generate_spk_pm_h3(${targetDate}::date) AS created`;

    if (Number(res[0]?.created) > 0) await syncSpkBadges();
    return NextResponse.json({
      success: true,
      spk_pm_terbit: res[0]?.created ?? 0,
      target_date: targetDate,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal generate SPK PM';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
