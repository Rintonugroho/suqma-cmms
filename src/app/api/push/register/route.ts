import { isCmmsAdmin } from '@/lib/roles';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdmin = Boolean(user.is_system_admin) || isCmmsAdmin(user.role_akses);
    const rows = isAdmin
      ? await sql`
          SELECT
            d.id_teknisi,
            m.nama_panggilan,
            m.role_akses,
            d.platform,
            RIGHT(d.fcm_token, 8) AS token_suffix,
            d.updated_at
          FROM device_push_tokens d
          LEFT JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
          ORDER BY d.updated_at DESC
          LIMIT 100
        `
      : await sql`
          SELECT
            d.id_teknisi,
            m.nama_panggilan,
            m.role_akses,
            d.platform,
            RIGHT(d.fcm_token, 8) AS token_suffix,
            d.updated_at
          FROM device_push_tokens d
          LEFT JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
          WHERE d.id_teknisi = ${user.id_teknisi}
          ORDER BY d.updated_at DESC
        `;

    return NextResponse.json({ devices: rows }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat status perangkat';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const token = String(body?.token || '').trim();
    const platform = String(body?.platform || 'android').trim().slice(0, 20);

    if (!token || token.length < 20 || token.length > 512) {
      return NextResponse.json({ error: 'Token perangkat tidak valid.' }, { status: 400 });
    }

    await sql`
      INSERT INTO device_push_tokens (id_teknisi, fcm_token, platform, updated_at)
      VALUES (${user.id_teknisi}, ${token}, ${platform}, NOW())
      ON CONFLICT (fcm_token)
      DO UPDATE SET
        id_teknisi = EXCLUDED.id_teknisi,
        platform = EXCLUDED.platform,
        updated_at = NOW()
    `;

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan token push';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const token = String(body?.token || '').trim();
    if (token) {
      await sql`DELETE FROM device_push_tokens WHERE fcm_token = ${token} AND id_teknisi = ${user.id_teknisi}`;
    }
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
