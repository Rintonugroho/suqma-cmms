import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { sql } from '@/lib/db';

function isMissingRelation(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01' || code === '42703';
}

export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Silakan login.' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const markAll = Boolean(body.mark_all);
    const idEventRaw = body.id_event ? String(body.id_event).trim() : '';

    if (markAll) {
      const updated = await sql`
        UPDATE notification_recipients
        SET read_at = NOW()
        WHERE id_teknisi = ${user.id_teknisi}
          AND read_at IS NULL
        RETURNING id_event
      `;
      return NextResponse.json({ ok: true, updatedCount: updated.length });
    }

    if (idEventRaw.startsWith('live:')) {
      // Fallback mode sebelum migrasi DB: tidak memutasi dokumen
      return NextResponse.json({ ok: true, persisted: false });
    }

    const idEvent = Number(idEventRaw);
    if (!Number.isSafeInteger(idEvent) || idEvent <= 0) {
      return NextResponse.json({ error: 'ID notifikasi tidak valid.' }, { status: 400 });
    }

    await sql`
      UPDATE notification_recipients
      SET read_at = COALESCE(read_at, NOW())
      WHERE id_event = ${idEvent}
        AND id_teknisi = ${user.id_teknisi}
    `;

    return NextResponse.json({ ok: true, persisted: true });
  } catch (err: unknown) {
    if (isMissingRelation(err)) {
      return NextResponse.json(
        {
          ok: false,
          code: 'MIGRATION_REQUIRED',
          error: 'Tabel notification_recipients belum dimigrasi.',
        },
        { status: 503 }
      );
    }
    console.error('NOTIFICATIONS_READ_FAILED:', err);
    return NextResponse.json({ error: 'Gagal memperbarui status baca.' }, { status: 500 });
  }
}
