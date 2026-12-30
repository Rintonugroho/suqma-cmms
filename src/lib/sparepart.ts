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

export function parsePositiveInt(
  raw: unknown,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER
): number {
  const safeFallback = Math.min(max, Math.max(min, Math.trunc(fallback)));
  if (raw === null || raw === undefined) return safeFallback;
  const s = String(raw).trim();
  if (!s) return safeFallback;
  const n = Number(s);
  if (!Number.isFinite(n)) return safeFallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function toNumber(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const raw = String(val).trim().replace(/\s+/g, '');
  if (!raw) return null;

  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');
  let normalized = raw;

  if (hasDot && hasComma) {
    if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
      // Format Indonesia/Eropa: "1.000,50" -> "1000.50"
      normalized = raw.replace(/\./g, '').replace(',', '.');
    } else {
      // Format Inggris/US: "1,000.50" -> "1000.50"
      normalized = raw.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Format ribuan dengan koma: "1,000" atau "1,234,567" -> "1000" / "1234567"
    if (/^[+-]?[1-9]\d{0,2}(?:,\d{3})+$/.test(raw)) {
      normalized = raw.replace(/,/g, '');
    } else {
      // Koma desimal: "1,5", "0,500", "12,75" -> "1.5"
      normalized = raw.replace(',', '.');
    }
  } else if (hasDot) {
    // Format ribuan bertingkat dengan titik: "1.000.000" -> "1000000"
    if (/^[+-]?[1-9]\d{0,2}(?:\.\d{3}){2,}$/.test(raw)) {
      normalized = raw.replace(/\./g, '');
    }
  }

  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function toPositiveNumber(val: unknown): number | null {
  const num = toNumber(val);
  if (num === null || num <= 0) return null;
  return Math.round(num * 10000) / 10000;
}

export function toNonNegativeNumber(val: unknown, fallback = 0): number {
  const num = toNumber(val);
  if (num === null || num < 0) return fallback;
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
