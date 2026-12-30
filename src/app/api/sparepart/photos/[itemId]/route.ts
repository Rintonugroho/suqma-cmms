import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { detectImageFormat, downloadFromNextcloud, isNextcloudConfigured } from '@/lib/nextcloud';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return new NextResponse('Unauthorized', { status: 401 });
    }
    if (!isNextcloudConfigured()) {
      return new NextResponse('Nextcloud storage not configured', { status: 503 });
    }

    const { itemId: rawParam } = await context.params;
    let itemId = String(rawParam || '').trim();
    if (!itemId) {
      return new NextResponse('Bad Request', { status: 400 });
    }
    // Hindari double decodeURIComponent (Next.js App Router sudah men-decode params)
    itemId = itemId.trim();

    const size = (req.nextUrl.searchParams.get('size') || 'full').trim().toLowerCase();
    const version = (req.nextUrl.searchParams.get('v') || '').trim();

    const rows = await sql`
      SELECT photo_path, photo_thumb_path
      FROM master_parts
      WHERE item_id = ${itemId}
      LIMIT 1
    `;
    const row = rows[0];
    const fullPath = row?.photo_path ? String(row.photo_path) : null;
    const thumbPath = row?.photo_thumb_path ? String(row.photo_thumb_path) : null;

    if (!fullPath && !thumbPath) {
      return new NextResponse('Not Found', { status: 404 });
    }

    const primaryTarget = size === 'thumb' ? thumbPath || fullPath! : fullPath || thumbPath!;
    let dl = await downloadFromNextcloud(primaryTarget);

    // Fallback ke foto full bila thumbnail tidak ditemukan di Nextcloud
    if (!dl.ok && size === 'thumb' && fullPath && fullPath !== primaryTarget) {
      dl = await downloadFromNextcloud(fullPath);
    }

    if (!dl.ok || !dl.buffer) {
      return new NextResponse('Photo unavailable', { status: dl.status === 404 ? 404 : 502 });
    }

    const rawCt = String(dl.contentType || '').split(';')[0].trim().toLowerCase();
    const detected = detectImageFormat(new Uint8Array(dl.buffer));
    const safeContentType =
      detected &&
      (ALLOWED_IMAGE_TYPES.has(rawCt) || rawCt === '' || rawCt === 'application/octet-stream')
        ? detected.mime
        : null;
    if (!safeContentType) {
      return new NextResponse('Unsupported image media type', { status: 415 });
    }

    return new NextResponse(dl.buffer, {
      status: 200,
      headers: {
        'Content-Type': safeContentType,
        'Cache-Control': version
          ? 'private, max-age=31536000, immutable'
          : 'private, max-age=1800',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: unknown) {
    console.error('GET /api/sparepart/photos/[itemId] error:', error);
    return new NextResponse('Failed to fetch photo', { status: 502 });
  }
}
