import { getSessionUser } from '@/lib/auth';
import { normalizeRole, canAccessPurchaseRequest } from '@/lib/roles';
import { sql } from '@/lib/db';
import { renderPurchaseRequest, type PrintLine } from '@/lib/print-purchase-request';
import type { SignatureMapEntry } from '@/lib/signature';

const headers = { 'Cache-Control': 'private, no-store', 'Content-Type': 'text/plain; charset=utf-8' };

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response('Silakan login kembali untuk mencetak PP.', { status: 401, headers });
  if (!canAccessPurchaseRequest(user.role_akses, user.is_system_admin)) {
    return new Response("Akun Teknisi tidak memiliki akses cetak Purchase Request (PP).", { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  const ppNo = new URL(request.url).searchParams.get('pp_no')?.trim();
  if (!ppNo) return new Response('Nomor PP diperlukan.', { status: 400, headers });

  const purchasing = normalizeRole(user.role_akses) === 'PURCHASING';
  const rows = await sql`
    WITH document AS (
      SELECT r.*,
             bool_and(r.approval_status IS NOT DISTINCT FROM 'APPROVED_PLANT_MGR') OVER () AS fully_approved
      FROM purchase_requests r
      WHERE r.pp_no = ${ppNo}
        AND COALESCE(r.approval_status, '') <> 'REJECTED'
    )
    SELECT pr.approval_status, pr.fully_approved, pr.pp_no, pr.line_no, to_char(pr.pp_date, 'DD-MM-YYYY') AS request_date,
           pr.item_id, pr.description, pr.qty, COALESCE(NULLIF(trim(pr.unit), ''), p.unit) AS unit,
           to_char(pr.required_date, 'DD-MM-YYYY') AS eta, p.min_stock, pr.stock_at_request,
           pr.kategori_pembelian, pr.urgency, pr.remark, pr.equipment, pr.purpose,
           pr.created_by, pr.created_at, pr.checked_by, pr.checked_at, pr.approved_by, pr.approved_at
    FROM document pr
    LEFT JOIN master_parts p ON p.item_id = pr.item_id
    WHERE (NOT ${purchasing}::boolean OR pr.approval_status = 'APPROVED_PLANT_MGR')
    ORDER BY pr.line_no, pr.id_pp
  `;
  if (!rows.length) {
    return new Response(
      purchasing
        ? 'Lembar PP tersedia untuk nomor PP yang memiliki item disetujui Plant Manager.'
        : 'Lembar PP tidak ditemukan atau seluruh item berstatus ditolak.',
      { status: 404, headers }
    );
  }
  const sigRows = (await sql`
    SELECT id_teknisi, nama_karyawan, nama_panggilan, COALESCE(role_akses, 'TEKNISI') AS role_akses, signature_url
    FROM master_teknisi
    WHERE signature_url IS NOT NULL AND BTRIM(signature_url) <> ''
  `.catch(() => [])) as SignatureMapEntry[];

  return new Response(renderPurchaseRequest(rows as PrintLine[], purchasing, sigRows), {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
  });
}
