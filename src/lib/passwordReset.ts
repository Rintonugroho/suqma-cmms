import { sql } from '@/lib/db';
import { runSafeDdl } from '@/lib/ddlSafe';

let pwdResetSchemaPromise: Promise<void> | null = null;

export async function ensurePasswordResetSchema(): Promise<void> {
  if (!pwdResetSchemaPromise) {
    pwdResetSchemaPromise = (async () => {
      const colRows = await sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'password_reset_requests'
          AND column_name = 'expires_at'
      `;
      if (colRows.length > 0) return;

      await runSafeDdl(async () => {
        await sql`
          CREATE TABLE IF NOT EXISTS password_reset_requests (
            id_reset SERIAL PRIMARY KEY,
            id_teknisi INT NOT NULL REFERENCES master_teknisi(id_teknisi) ON DELETE CASCADE,
            username VARCHAR(100) NOT NULL,
            new_password_hash TEXT NOT NULL,
            reason TEXT,
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
            requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
            reviewed_at TIMESTAMPTZ,
            reviewed_by VARCHAR(100)
          )
        `;
        await sql`
          ALTER TABLE password_reset_requests
            ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_pwd_reset_status
          ON password_reset_requests(status, requested_at DESC)
        `;
      });
    })().catch((err) => {
      pwdResetSchemaPromise = null;
      throw err;
    });
  }
  return pwdResetSchemaPromise;
}
