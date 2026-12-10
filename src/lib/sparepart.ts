import { sql } from '@/lib/db';

const ROMAN_MONTHS = [
  'I', 'II', 'III', 'IV', 'V', 'VI',
  'VII', 'VIII', 'IX', 'X', 'XI', 'XII',
];

export function getWibDateString(): string {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

export function toPositiveNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).trim().replace(',', '.');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 10000) / 10000;
}

export function toNonNegativeNumber(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const cleaned = String(val).trim().replace(',', '.');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num * 10000) / 10000;
}

export function getCategoryPrefix(category: string): 'M' | 'E' | 'C' | 'S' | '' {
  const c = String(category || '').trim().toLowerCase();
  if (c.startsWith('mech') || c === 'm') return 'M';
  if (c.startsWith('elec') || c === 'e') return 'E';
  if (c.startsWith('cons') || c === 'c') return 'C';
  if (c.startsWith('serv') || c.startsWith('jasa') || c === 's') return 'S';
  return '';
}

export async function generateNextPpNo(): Promise<string> {
  const todayWib = getWibDateString();
  const [yearStr, monthStr] = todayWib.split('-');
  const monthIdx = Math.max(0, Math.min(11, Number(monthStr) - 1));
  const roman = ROMAN_MONTHS[monthIdx];
  const suffixPattern = `013/%/SMP/%/${yearStr}`;

  const rows = await sql`
    SELECT COALESCE(
      MAX(
        CASE
          WHEN SPLIT_PART(pp_no, '/', 2) ~ '^[0-9]+$'
          THEN SPLIT_PART(pp_no, '/', 2)::int
          ELSE 0
        END
      ),
      0
    )::int AS max_seq
    FROM purchase_requests
    WHERE pp_no LIKE ${suffixPattern}
  `;

  const nextSeq = Number(rows[0]?.max_seq ?? 0) + 1;
  return `013/${String(nextSeq).padStart(2, '0')}/SMP/${roman}/${yearStr}`;
}

export async function generateNextItemId(category: string): Promise<string> {
  const prefix = getCategoryPrefix(category);
  if (!prefix) {
    throw new Error('Pilih Kategori yang valid (MECHANICAL, ELECTRICAL, CONSUMABLE, atau SERVICE).');
  }
  const pattern = `${prefix}-%`;

  const rows = await sql`
    SELECT COALESCE(
      MAX(
        CASE
          WHEN SUBSTRING(UPPER(item_id) FROM 3) ~ '^[0-9]+$'
          THEN SUBSTRING(UPPER(item_id) FROM 3)::int
          ELSE 0
        END
      ),
      0
    )::int AS max_num
    FROM master_parts
    WHERE UPPER(item_id) LIKE ${pattern}
  `;

  const nextNum = Number(rows[0]?.max_num ?? 0) + 1;
  return `${prefix}-${String(nextNum).padStart(4, '0')}`;
}
