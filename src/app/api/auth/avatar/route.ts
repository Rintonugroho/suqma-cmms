import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { ensureUserSchema, getSessionUser } from '@/lib/auth';

const MAX_DATA_URL_LENGTH = 260_000; // ~190 KB batas aman untuk data-URI JPEG/WebP 200x200

export async function POST(req: NextRequest) {
  try {
    await ensureUserSchema();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    const body = await req.json();
    const dataUrl = String(body.avatar_url || '').trim();

    if (!dataUrl.startsWith('data:image/jpeg;base64,') && !dataUrl.startsWith('data:image/webp;base64,') && !dataUrl.startsWith('data:image/png;base64,')) {
      return NextResponse.json(
        { error: 'Format foto tidak didukung. Gunakan gambar JPG, PNG, atau WebP.' },
        { status: 400 }
      );
    }
    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      return NextResponse.json(
        { error: 'Ukuran foto terlalu besar setelah kompresi. Pilih foto lain.' },
        { status: 400 }
      );
    }

    await sql`
      UPDATE master_teknisi
      SET avatar_url = ${dataUrl}
      WHERE id_teknisi = ${user.id_teknisi}
    `;

    return NextResponse.json({
      success: true,
      avatar_url: dataUrl,
      message: 'Foto profil berhasil diperbarui.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan foto profil';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    await ensureUserSchema();
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login kembali.' }, { status: 401 });
    }

    await sql`
      UPDATE master_teknisi
      SET avatar_url = NULL
      WHERE id_teknisi = ${user.id_teknisi}
    `;

    return NextResponse.json({
      success: true,
      avatar_url: null,
      message: 'Foto profil dihapus.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus foto profil';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
