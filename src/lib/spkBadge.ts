import { sql } from '@/lib/db';

export async function getSpkBadges(userId: number | null) {
  const rows = await sql`
    SELECT m.id_teknisi, m.nama_panggilan, counts.open, counts.pending,
           (extract(epoch FROM statement_timestamp()) * 1000000)::bigint::text AS revision
    FROM master_teknisi m
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE upper(trim(s.status)) = 'OPEN')::int AS open,
             count(*) FILTER (WHERE upper(trim(s.status)) = 'PENDING PART')::int AS pending
      FROM spk_corrective s
      WHERE upper(trim(s.status)) IN ('OPEN', 'PENDING PART') AND (
        (nullif(trim(s.teknisi), '') IS NULL AND coalesce(s.jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE')
        OR EXISTS (SELECT 1 FROM unnest(string_to_array(s.teknisi, ',')) AS tech(name)
                   WHERE lower(trim(tech.name)) = lower(trim(m.nama_panggilan)) AND trim(tech.name) <> '')
      )
    ) counts
    WHERE m.status_akun = 'ACTIVE' AND (
      m.id_teknisi = ${userId}::int OR (
        ${userId}::int IS NULL AND EXISTS (
          SELECT 1 FROM device_push_tokens d WHERE d.id_teknisi = m.id_teknisi AND d.platform = 'android-spk-v2'
        )
      )
    )
  `;
  return rows.map(r => ({ userId: Number(r.id_teknisi), nickname: String(r.nama_panggilan), open: Number(r.open), pending: Number(r.pending), revision: String(r.revision) }));
}
