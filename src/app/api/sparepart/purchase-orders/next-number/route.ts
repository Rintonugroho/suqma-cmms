import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canAccessPurchaseOrder } from '@/lib/roles';

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canAccessPurchaseOrder(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Akses khusus Purchasing, Plant Manager, atau Admin Sistem.' },
        { status: 403 }
      );
    }

    const rawTax = (new URL(req.url).searchParams.get('tax_type') || 'PPN').trim().toUpperCase();
    const taxType = rawTax === 'NON-PPN' || rawTax === 'NON_PPN' ? 'NON-PPN' : 'PPN';
    const prefix = taxType === 'NON-PPN' ? 'PO/NON-PPN/' : 'PO/PPN/';
    const regexPattern = taxType === 'NON-PPN' ? '^PO/NON-PPN/([0-9]+)$' : '^PO/PPN/([0-9]+)$';

    const rows = await sql`
      WITH all_po_nos AS (
        SELECT po_no FROM purchase_orders WHERE po_no IS NOT NULL
        UNION ALL
        SELECT po_no FROM purchase_orders_monitoring WHERE po_no IS NOT NULL
      )
      SELECT COALESCE(
        MAX((regexp_match(UPPER(TRIM(po_no)), ${regexPattern}))[1]::int),
        0
      )::int AS max_seq
      FROM all_po_nos
      WHERE UPPER(TRIM(po_no)) ~ ${regexPattern}
    `;

    const nextSeq = Number(rows[0]?.max_seq ?? 0) + 1;
    const poNo = `${prefix}${String(nextSeq).padStart(4, '0')}`;

    return NextResponse.json({
      tax_type: taxType,
      next_seq: nextSeq,
      po_no: poNo,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal membuat nomor PO otomatis';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
