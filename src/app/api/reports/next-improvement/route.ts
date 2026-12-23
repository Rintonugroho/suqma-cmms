import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';
import { canEditNextImprovementRole } from '@/lib/maintenanceReport';

function isMissingRelation(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
  return code === '42P01' || code === '42703';
}

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401 });
  }

  if (!canEditNextImprovementRole(user.role_akses, user.is_system_admin)) {
    return NextResponse.json(
      { error: 'Peran Anda tidak memiliki izin untuk mengubah catatan Next Improvement.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const idSpk = Number(body.id_spk);
    const nextImprovement = String(body.next_improvement ?? '').trim();
    const expectedVersion =
      body.expected_version !== undefined && body.expected_version !== null
        ? Number(body.expected_version)
        : null;

    if (!Number.isSafeInteger(idSpk) || idSpk <= 0) {
      return NextResponse.json({ error: 'ID SPK tidak valid.' }, { status: 400 });
    }
    if (nextImprovement.length > 2000) {
      return NextResponse.json(
        { error: 'Catatan Next Improvement maksimal 2000 karakter.' },
        { status: 400 }
      );
    }
    if (expectedVersion !== null && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
      return NextResponse.json({ error: 'expected_version tidak valid.' }, { status: 400 });
    }

    const spkCheck = await sql`
      SELECT id_spk, no_spk FROM spk_corrective WHERE id_spk = ${idSpk} LIMIT 1
    `;
    if (spkCheck.length === 0) {
      return NextResponse.json({ error: 'Data SPK tidak ditemukan.' }, { status: 404 });
    }

    const actorName = String(user.nama_panggilan || user.nama_karyawan || 'User').trim();
    const actorId = Number(user.id_teknisi) || null;

    const existingRows = await sql`
      SELECT id_spk, next_improvement, updated_by, updated_at, version
      FROM spk_next_improvements
      WHERE id_spk = ${idSpk}
      LIMIT 1
    `;

    const existing = existingRows[0] || null;
    const currentVersion = existing ? Number(existing.version || 1) : 0;

    if (expectedVersion !== null && expectedVersion !== currentVersion) {
      return NextResponse.json(
        {
          error:
            'Catatan Next Improvement telah diperbarui oleh pengguna lain. Muat ulang data terbaru sebelum menyimpan.',
          code: 'VERSION_CONFLICT',
          current: existing
            ? {
                next_improvement: String(existing.next_improvement || ''),
                updated_by: String(existing.updated_by || ''),
                updated_at: existing.updated_at ? new Date(existing.updated_at).toISOString() : null,
                version: currentVersion,
              }
            : null,
        },
        { status: 409 }
      );
    }

    const prevValue = existing ? String(existing.next_improvement || '') : '';
    const nextVersion = currentVersion + 1;

    if (!existing) {
      // Insert baru (aman dari race condition lewat ON CONFLICT DO NOTHING)
      const [inserted] = await sql.transaction([
        sql`
          INSERT INTO spk_next_improvements (id_spk, next_improvement, updated_by, updated_by_id, updated_at, version)
          VALUES (${idSpk}, ${nextImprovement}, ${actorName}, ${actorId}, NOW(), 1)
          ON CONFLICT (id_spk) DO NOTHING
          RETURNING id_spk, next_improvement, updated_by, updated_at, version
        `,
      ]);

      if (!inserted || inserted.length === 0) {
        const latest = await sql`
          SELECT next_improvement, updated_by, updated_at, version
          FROM spk_next_improvements
          WHERE id_spk = ${idSpk}
          LIMIT 1
        `;
        return NextResponse.json(
          {
            error: 'Catatan baru saja dibuat oleh pengguna lain. Silakan muat ulang.',
            code: 'VERSION_CONFLICT',
            current: latest[0] || null,
          },
          { status: 409 }
        );
      }

      // Log audit opsional (tidak menggagalkan simpan jika tabel log belum ada)
      await sql`
        INSERT INTO spk_next_improvement_logs (id_spk, previous_value, new_value, changed_by, changed_by_id, version)
        VALUES (${idSpk}, '', ${nextImprovement}, ${actorName}, ${actorId}, 1)
      `.catch(() => {});

      const row = inserted[0];
      return NextResponse.json({
        ok: true,
        data: {
          id_spk: Number(row.id_spk),
          next_improvement: String(row.next_improvement || ''),
          updated_by: String(row.updated_by || actorName),
          updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
          version: Number(row.version || 1),
        },
      });
    }

    // Update dengan optimistic lock (WHERE version = currentVersion) + audit log dalam satu transaksi
    const [updated] = await sql.transaction([
      sql`
        UPDATE spk_next_improvements
        SET
          next_improvement = ${nextImprovement},
          updated_by = ${actorName},
          updated_by_id = ${actorId},
          updated_at = NOW(),
          version = ${nextVersion}
        WHERE id_spk = ${idSpk}
          AND version = ${currentVersion}
        RETURNING id_spk, next_improvement, updated_by, updated_at, version
      `,
    ]);

    if (!updated || updated.length === 0) {
      const latest = await sql`
        SELECT next_improvement, updated_by, updated_at, version
        FROM spk_next_improvements
        WHERE id_spk = ${idSpk}
        LIMIT 1
      `;
      return NextResponse.json(
        {
          error: 'Konflik pembaruan terdeteksi: pengguna lain baru saja menyimpan perubahan.',
          code: 'VERSION_CONFLICT',
          current: latest[0] || null,
        },
        { status: 409 }
      );
    }

    await sql`
      INSERT INTO spk_next_improvement_logs (id_spk, previous_value, new_value, changed_by, changed_by_id, version)
      VALUES (${idSpk}, ${prevValue}, ${nextImprovement}, ${actorName}, ${actorId}, ${nextVersion})
    `.catch(() => {});

    const row = updated[0];
    return NextResponse.json({
      ok: true,
      data: {
        id_spk: Number(row.id_spk),
        next_improvement: String(row.next_improvement || ''),
        updated_by: String(row.updated_by || actorName),
        updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
        version: Number(row.version || nextVersion),
      },
    });
  } catch (err: unknown) {
    if (isMissingRelation(err)) {
      return NextResponse.json(
        {
          error:
            'Tabel spk_next_improvements belum dimigrasi di database. Jalankan file src/app/migrate_maintenance_report_next_improvement.sql terlebih dahulu setelah disetujui.',
          code: 'MIGRATION_REQUIRED',
        },
        { status: 503 }
      );
    }
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan Next Improvement.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
