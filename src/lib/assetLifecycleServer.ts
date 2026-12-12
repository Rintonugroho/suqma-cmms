import { isPgPermissionError } from '@/lib/ddlSafe';
import { sql } from '@/lib/db';

let lifecycleReadyPromise: Promise<void> | null = null;

export async function ensureAssetLifecycleColumns(): Promise<void> {
  if (!lifecycleReadyPromise) {
    lifecycleReadyPromise = (async () => {
      await sql`
        ALTER TABLE master_equipment_sub
          ADD COLUMN IF NOT EXISTS status_aset VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
          ADD COLUMN IF NOT EXISTS active_since DATE,
          ADD COLUMN IF NOT EXISTS lifecycle_note TEXT,
          ADD COLUMN IF NOT EXISTS lifecycle_updated_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS lifecycle_updated_by VARCHAR(100)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_eq_status_aset
        ON master_equipment_sub(status_aset, kode_equipment)
      `;
    })().catch((err) => {
      if (isPgPermissionError(err)) return;
      lifecycleReadyPromise = null;
      throw err;
    });
  }
  return lifecycleReadyPromise;
}
