import { sql } from '@/lib/db';

export interface SpkBadgeRecord {
  userId: number;
  nickname: string;
  fullName: string;
  role: string;
  open: number;
  pending: number;
  unassignedOpen: number;
  mineOpen: number;
  breakdownUnassignedOpen: number;
  allOpen: number;
  revision: string;
}

export async function getSpkBadges(userId: number | null): Promise<SpkBadgeRecord[]> {
  const rows = await sql`
    WITH global_spk AS (
      SELECT
        COUNT(*) FILTER (WHERE UPPER(TRIM(status)) IN ('OPEN', 'IN PROGRESS'))::int AS open,
        COUNT(*) FILTER (WHERE UPPER(TRIM(status)) = 'PENDING PART')::int AS pending,
        COUNT(*) FILTER (
          WHERE UPPER(TRIM(status)) IN ('OPEN', 'IN PROGRESS')
            AND NULLIF(TRIM(teknisi), '') IS NULL
        )::int AS unassigned_open,
        COUNT(*) FILTER (
          WHERE UPPER(TRIM(status)) IN ('OPEN', 'IN PROGRESS')
            AND NULLIF(TRIM(teknisi), '') IS NULL
            AND UPPER(COALESCE(kondisi_mesin_saat_lapor, '')) LIKE '%BREAKDOWN%'
        )::int AS breakdown_unassigned_open
      FROM spk_corrective
      WHERE UPPER(TRIM(status)) IN ('OPEN', 'IN PROGRESS', 'PENDING PART')
        AND COALESCE(jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
    )
    SELECT
      m.id_teknisi,
      m.nama_panggilan,
      COALESCE(m.nama_karyawan, m.nama_panggilan) AS nama_karyawan,
      UPPER(TRIM(COALESCE(m.role_akses, 'TEKNISI'))) AS role_akses,
      g.open,
      g.pending,
      g.unassigned_open,
      mine.mine_open,
      g.breakdown_unassigned_open,
      g.open AS all_open,
      (extract(epoch FROM statement_timestamp()) * 1000000)::bigint::text AS revision
    FROM master_teknisi m
    CROSS JOIN global_spk g
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS mine_open
      FROM spk_corrective s
      WHERE UPPER(TRIM(s.status)) IN ('OPEN', 'IN PROGRESS')
        AND COALESCE(s.jenis_spk, 'CORRECTIVE') <> 'PREVENTIVE'
        AND EXISTS (
          SELECT 1
          FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS tech(name)
          WHERE TRIM(tech.name) <> ''
            AND (
              LOWER(TRIM(tech.name)) = LOWER(TRIM(m.nama_panggilan))
              OR LOWER(TRIM(tech.name)) = LOWER(TRIM(COALESCE(m.nama_karyawan, '')))
            )
        )
    ) mine
    WHERE m.status_akun = 'ACTIVE' AND (
      m.id_teknisi = ${userId}::int OR (
        ${userId}::int IS NULL AND EXISTS (
          SELECT 1 FROM device_push_tokens d
          WHERE d.id_teknisi = m.id_teknisi AND d.platform = 'android-spk-v2'
        )
      )
    )
  `;

  return rows.map((r) => ({
    userId: Number(r.id_teknisi),
    nickname: String(r.nama_panggilan),
    fullName: String(r.nama_karyawan),
    role: String(r.role_akses),
    open: Number(r.open ?? 0),
    pending: Number(r.pending ?? 0),
    unassignedOpen: Number(r.unassigned_open ?? 0),
    mineOpen: Number(r.mine_open ?? 0),
    breakdownUnassignedOpen: Number(r.breakdown_unassigned_open ?? 0),
    allOpen: Number(r.all_open ?? 0),
    revision: String(r.revision),
  }));
}
