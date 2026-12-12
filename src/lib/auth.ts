import crypto from 'crypto';
import { cookies } from 'next/headers';
import { sql } from '@/lib/db';
import { runSafeDdl } from '@/lib/ddlSafe';
import { normalizeRole, type UserRole } from '@/lib/roles';

export const SESSION_COOKIE = 'suqma_session';

export interface SessionUser {
  id_teknisi: number;
  username: string;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: UserRole;
  email?: string | null;
  departemen?: string;
  is_field_technician?: boolean;
  is_system_admin?: boolean;
  avatar_url?: string | null;
  session_version?: number;
}

let userSchemaReadyPromise: Promise<void> | null = null;

export async function ensureUserSchema(): Promise<void> {
  if (!userSchemaReadyPromise) {
    userSchemaReadyPromise = (async () => {
      const colRows = await sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'master_teknisi'
          AND column_name IN (
            'email', 'departemen', 'is_field_technician',
            'is_system_admin', 'avatar_url', 'session_version'
          )
      `;
      const existing = new Set(colRows.map((r) => String(r.column_name)));
      const missingCols =
        !existing.has('email') ||
        !existing.has('departemen') ||
        !existing.has('is_field_technician') ||
        !existing.has('is_system_admin') ||
        !existing.has('avatar_url') ||
        !existing.has('session_version');

      if (missingCols) {
        await runSafeDdl(async () => {
          await sql`
            ALTER TABLE master_teknisi
              ADD COLUMN IF NOT EXISTS email VARCHAR(120),
              ADD COLUMN IF NOT EXISTS departemen VARCHAR(50) DEFAULT 'Maintenance',
              ADD COLUMN IF NOT EXISTS is_field_technician BOOLEAN DEFAULT TRUE,
              ADD COLUMN IF NOT EXISTS is_system_admin BOOLEAN NOT NULL DEFAULT FALSE,
              ADD COLUMN IF NOT EXISTS avatar_url TEXT,
              ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1
          `;
        });
      }

      await sql`
        UPDATE master_teknisi
        SET is_system_admin = TRUE
        WHERE status_akun = 'ACTIVE'
          AND role_akses IN ('MGR_MAINTENANCE', 'ADMIN')
          AND NOT EXISTS (
            SELECT 1 FROM master_teknisi WHERE is_system_admin = TRUE AND status_akun = 'ACTIVE'
          )
      `;
    })().catch((err) => {
      userSchemaReadyPromise = null;
      throw err;
    });
  }
  return userSchemaReadyPromise;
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
  const { avatar_url: _omitAvatar, ...cookieUser } = user;
  void _omitAvatar;
  const payload = {
    ...cookieUser,
    session_version: Number(cookieUser.session_version ?? 1),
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
    return {
      ...parsed,
      role_akses: normalizeRole(parsed.role_akses),
      is_system_admin: Boolean(parsed.is_system_admin),
      session_version: Number(parsed.session_version ?? 1),
    };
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

  await ensureUserSchema();

  const rows = await sql`
    SELECT
      id_teknisi,
      username,
      nama_karyawan,
      nama_panggilan,
      role_akses,
      status_akun,
      email,
      COALESCE(departemen, 'Maintenance') AS departemen,
      COALESCE(is_field_technician, TRUE) AS is_field_technician,
      COALESCE(is_system_admin, FALSE) AS is_system_admin,
      avatar_url,
      COALESCE(session_version, 1) AS session_version
    FROM master_teknisi
    WHERE id_teknisi = ${payload.id_teknisi}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row || row.status_akun !== 'ACTIVE' || !row.username) return null;

  const dbSessionVersion = Number(row.session_version ?? 1);
  const tokenSessionVersion = Number(payload.session_version ?? 1);
  if (tokenSessionVersion !== dbSessionVersion) {
    return null;
  }

  return {
    id_teknisi: Number(row.id_teknisi),
    username: String(row.username),
    nama_karyawan: String(row.nama_karyawan),
    nama_panggilan: String(row.nama_panggilan),
    role_akses: normalizeRole(row.role_akses),
    email: row.email ? String(row.email) : null,
    departemen: String(row.departemen || 'Maintenance'),
    is_field_technician: Boolean(row.is_field_technician),
    is_system_admin: Boolean(row.is_system_admin),
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    session_version: dbSessionVersion,
  };
}
