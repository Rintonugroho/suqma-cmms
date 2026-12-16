import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canAccessPurchaseOrder } from '@/lib/roles';
import {
  renderPurchaseOrder,
  type PrintablePoHeader,
  type PrintablePoItem,
} from '@/lib/print-purchase-order';
import type { SignatureMapEntry } from '@/lib/signature';

const baseHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Type': 'text/plain; charset=utf-8',
};

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return new Response('Silakan login kembali untuk mencetak Purchase Order.', { status: 401, headers: baseHeaders });
  }
  if (!canAccessPurchaseOrder(user.role_akses, user.is_system_admin)) {
    return new Response('Akses cetak PO hanya untuk Purchasing, Plant Manager, atau Admin Sistem.', {
      status: 403,
      headers: baseHeaders,
    });
  }

  const url = new URL(request.url);
  const idPoParam = url.searchParams.get('id_po')?.trim();
  const poNoParam = url.searchParams.get('po_no')?.trim();

  if (!idPoParam && !poNoParam) {
    return new Response('Parameter id_po atau po_no diperlukan.', { status: 400, headers: baseHeaders });
  }

  const poRows =
    idPoParam && /^\d+$/.test(idPoParam)
      ? await sql`SELECT * FROM purchase_orders WHERE id_po = ${Number(idPoParam)}::bigint LIMIT 1`
      : await sql`SELECT * FROM purchase_orders WHERE UPPER(TRIM(po_no)) = UPPER(TRIM(${poNoParam || ''})) LIMIT 1`;

  const po = poRows[0];
  if (!po) {
    return new Response('Dokumen Purchase Order tidak ditemukan.', { status: 404, headers: baseHeaders });
  }

  const itemRows = await sql`
    SELECT line_no, pp_no, item_id, description, qty, unit, unit_price, line_total
    FROM purchase_order_items
    WHERE id_po = ${Number(po.id_po)}::bigint
    ORDER BY line_no, id_po_item
  `;

  const sigRows = (await sql`
    SELECT id_teknisi, nama_karyawan, nama_panggilan, COALESCE(role_akses, 'TEKNISI') AS role_akses, signature_url
    FROM master_teknisi
    WHERE signature_url IS NOT NULL AND BTRIM(signature_url) <> ''
  `.catch(() => [])) as SignatureMapEntry[];

  return new Response(
    renderPurchaseOrder(po as unknown as PrintablePoHeader, itemRows as unknown as PrintablePoItem[], sigRows),
    {
      headers: {
        ...baseHeaders,
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}
