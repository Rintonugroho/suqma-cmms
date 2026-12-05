import crypto from 'crypto';
import { cookies } from 'next/headers';
import { sql } from '@/lib/db';

export const SESSION_COOKIE = 'suqma_session';

export interface SessionUser {
  id_teknisi: number;
  username: string;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: 'ADMIN' | 'TEKNISI';
}

function getSecret(): string {
  return process.env.CRON_SECRET || process.env.MAINTENANCE_PIN || 'suqma-cmms-secret-2027';
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signSession(user: SessionUser): string {
  const payload = {
    ...user,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): (SessionUser & { exp: number }) | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const rows = await sql`
    SELECT id_teknisi, username, nama_karyawan, nama_panggilan, role_akses, status_akun
    FROM master_teknisi
    WHERE id_teknisi = ${payload.id_teknisi}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row || row.status_akun !== 'ACTIVE' || !row.username) return null;

  return {
    id_teknisi: Number(row.id_teknisi),
    username: String(row.username),
    nama_karyawan: String(row.nama_karyawan),
    nama_panggilan: String(row.nama_panggilan),
    role_akses: row.role_akses === 'ADMIN' ? 'ADMIN' : 'TEKNISI',
  };
}
