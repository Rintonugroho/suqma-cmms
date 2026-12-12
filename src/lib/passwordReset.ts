import { sql } from '@/lib/db';

let pwdResetSchemaPromise: Promise<void> | null = null;

export async function ensurePasswordResetSchema(): Promise<void> {
  if (!pwdResetSchemaPromise) {
    pwdResetSchemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS password_reset_requests (
          id_reset SERIAL PRIMARY KEY,
          id_teknisi INT NOT NULL REFERENCES master_teknisi(id_teknisi) ON DELETE CASCADE,
          username VARCHAR(100) NOT NULL,
          new_password_hash TEXT NOT NULL,
          reason TEXT,
          status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
          requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          reviewed_at TIMESTAMPTZ,
          reviewed_by VARCHAR(100)
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_pwd_reset_status
        ON password_reset_requests(status, requested_at DESC)
      `;
    })().catch((err) => {
      pwdResetSchemaPromise = null;
      throw err;
    });
  }
  return pwdResetSchemaPromise;
}
