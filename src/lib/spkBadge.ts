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
    SELECT
      m.id_teknisi,
      m.nama_panggilan,
      COALESCE(m.nama_karyawan, m.nama_panggilan) AS nama_karyawan,
      UPPER(TRIM(COALESCE(m.role_akses, 'TEKNISI'))) AS role_akses,
      counts.open,
      counts.pending,
      counts.unassigned_open,
      counts.mine_open,
      counts.breakdown_unassigned_open,
      counts.all_open,
      (extract(epoch FROM statement_timestamp()) * 1000000)::bigint::text AS revision
    FROM master_teknisi m
    CROSS JOIN LATERAL (
      WITH scoped AS (
        SELECT
          UPPER(TRIM(s.status)) AS st,
          COALESCE(s.jenis_spk, 'CORRECTIVE') AS jenis,
          NULLIF(TRIM(s.teknisi), '') IS NULL AS is_unassigned,
          UPPER(COALESCE(s.kondisi_mesin_saat_lapor, '')) LIKE '%BREAKDOWN%' AS is_breakdown,
          EXISTS (
            SELECT 1
            FROM unnest(string_to_array(COALESCE(s.teknisi, ''), ',')) AS tech(name)
            WHERE TRIM(tech.name) <> ''
              AND (
                LOWER(TRIM(tech.name)) = LOWER(TRIM(m.nama_panggilan))
                OR LOWER(TRIM(tech.name)) = LOWER(TRIM(COALESCE(m.nama_karyawan, '')))
              )
          ) AS is_mine
        FROM spk_corrective s
        WHERE UPPER(TRIM(s.status)) IN ('OPEN', 'PENDING PART')
      ),
      role_flags AS (
        SELECT
          UPPER(TRIM(COALESCE(m.role_akses, 'TEKNISI'))) IN ('STAFF_SUPERVISOR', 'SUPERVISOR', 'MGR_MAINTENANCE', 'ADMIN') AS is_dispatcher,
          UPPER(TRIM(COALESCE(m.role_akses, 'TEKNISI'))) = 'TEKNISI' AS is_tech
      )
      SELECT
        CASE
          WHEN rf.is_dispatcher OR rf.is_tech THEN
            COUNT(*) FILTER (
              WHERE sc.st = 'OPEN'
                AND ((sc.is_unassigned AND sc.jenis <> 'PREVENTIVE') OR sc.is_mine)
            )::int
          ELSE 0
        END AS open,
        CASE
          WHEN rf.is_dispatcher THEN
            COUNT(*) FILTER (
              WHERE sc.st = 'PENDING PART'
                AND ((sc.is_unassigned AND sc.jenis <> 'PREVENTIVE') OR sc.is_mine)
            )::int
          WHEN rf.is_tech THEN
            COUNT(*) FILTER (
              WHERE sc.st = 'PENDING PART'
                AND sc.is_mine
            )::int
          ELSE 0
        END AS pending,
        CASE
          WHEN rf.is_dispatcher OR rf.is_tech THEN
            COUNT(*) FILTER (
              WHERE sc.st = 'OPEN' AND sc.is_unassigned AND sc.jenis <> 'PREVENTIVE'
            )::int
          ELSE 0
        END AS unassigned_open,
        CASE
          WHEN rf.is_dispatcher OR rf.is_tech THEN
            COUNT(*) FILTER (WHERE sc.st = 'OPEN' AND sc.is_mine)::int
          ELSE 0
        END AS mine_open,
        CASE
          WHEN rf.is_dispatcher OR rf.is_tech THEN
            COUNT(*) FILTER (
              WHERE sc.st = 'OPEN' AND sc.is_unassigned AND sc.jenis <> 'PREVENTIVE' AND sc.is_breakdown
            )::int
          ELSE 0
        END AS breakdown_unassigned_open,
        CASE
          WHEN rf.is_dispatcher OR rf.is_tech THEN
            COUNT(*) FILTER (WHERE sc.st = 'OPEN')::int
          ELSE 0
        END AS all_open
      FROM role_flags rf
      LEFT JOIN scoped sc ON TRUE
      GROUP BY rf.is_dispatcher, rf.is_tech
    ) counts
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
