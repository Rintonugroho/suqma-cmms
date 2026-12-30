import { sql } from '@/lib/db';

export interface RateLimitResult {
  allowed: boolean;
  currentAttempts: number;
  retryAfterSeconds: number;
}

function extractRightmostIp(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const parts = headerValue
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts[parts.length - 1].slice(0, 64);
}

export function getClientIp(req: Request): string {
  const vercelIp = extractRightmostIp(req.headers.get('x-vercel-forwarded-for'));
  if (vercelIp) return vercelIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  const xffIp = extractRightmostIp(req.headers.get('x-forwarded-for'));
  if (xffIp) return xffIp;
  return 'unknown';
}

function isUndefinedFunctionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  return code === '42883' || /consume_auth_rate_limit|reset_auth_rate_limit/i.test(msg) && /does not exist/i.test(msg);
}

export async function consumeAuthRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
  blockSeconds: number
): Promise<RateLimitResult> {
  try {
    const rows = await sql`
      SELECT allowed, current_attempts, retry_after_seconds
      FROM public.consume_auth_rate_limit(
        ${bucketKey},
        ${maxAttempts},
        ${windowSeconds},
        ${blockSeconds}
      )
    `;
    const row = rows[0];
    return {
      allowed: Boolean(row?.allowed ?? true),
      currentAttempts: Number(row?.current_attempts ?? 0),
      retryAfterSeconds: Number(row?.retry_after_seconds ?? 0),
    };
  } catch (err) {
    if (isUndefinedFunctionError(err)) {
      console.warn('[rateLimit] Fungsi consume_auth_rate_limit belum tersedia di database ini.');
      return { allowed: true, currentAttempts: 0, retryAfterSeconds: 0 };
    }
    throw err;
  }
}

export async function resetAuthRateLimit(bucketKey: string): Promise<void> {
  try {
    await sql`SELECT public.reset_auth_rate_limit(${bucketKey})`;
  } catch (err) {
    if (isUndefinedFunctionError(err)) return;
    console.warn('[rateLimit] Gagal mereset rate limit:', err);
  }
}
