export type QrEntityType =
  | 'EQUIPMENT'
  | 'SUB_EQUIPMENT'
  | 'PART'
  | 'LOCATION'
  | 'PM_POINT'
  | 'PDM_POINT'
  | 'SPK'
  | 'PP'
  | 'PO'
  | 'UNKNOWN';

export interface ParsedQrPayload {
  valid: boolean;
  type: QrEntityType;
  code: string;
  secondaryCode?: string;
  sourceFormat:
    | 'SUQMA_CANONICAL'
    | 'PUBLIC_URL'
    | 'LEGACY_BARCODE'
    | 'DOCUMENT_NO'
    | 'RAW_FALLBACK'
    | 'INVALID';
  raw: string;
  error?: string;
}

const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file|blob):/i;
const SAFE_CODE_RE = /^[A-Za-z0-9._:/#\-\s()]+$/;
const PART_BARCODE_RE = /^[MECS]-\d{3,6}[A-Za-z0-9-]*$/i;
const EQUIPMENT_CODE_RE = /^SMP-[A-Za-z0-9-]+$/i;
const SPK_CODE_RE = /^#?SPK[\s#-]*(\d+)$/i;
const PP_NO_RE = /^\d{2,4}\/\d{1,4}\/SMP\/[IVX]+\/\d{4}$/i;
const PO_NO_RE = /^(?:PO[\s/-]*|0\d{2}\/PO\/)[A-Za-z0-9/_-]+$/i;

function sanitizeCode(val: string): string {
  return val.trim().replace(/\s+/g, ' ').slice(0, 140);
}

/**
 * Generator payload QR internal konsisten & berversi (tanpa data dinamis/sensitif).
 */
export function buildInternalQrPayload(
  type: Exclude<QrEntityType, 'UNKNOWN'>,
  identifier: string,
  secondary?: string
): string {
  const clean = sanitizeCode(identifier);
  const prefixMap: Record<Exclude<QrEntityType, 'UNKNOWN'>, string> = {
    EQUIPMENT: 'EQ',
    SUB_EQUIPMENT: 'SUB',
    PART: 'PART',
    LOCATION: 'LOC',
    PM_POINT: 'PM',
    PDM_POINT: 'PDM',
    SPK: 'SPK',
    PP: 'PP',
    PO: 'PO',
  };
  const prefix = prefixMap[type];
  if (secondary && sanitizeCode(secondary)) {
    return `SUQMA:${prefix}:${clean}:${sanitizeCode(secondary)}`;
  }
  return `SUQMA:${prefix}:${clean}`;
}

/**
 * Generator URL permanen QR Equipment agar dapat dipindai kamera bawaan HP operator
 * (membuka form public /spk dengan parameter eq) sekaligus dikenali Universal QR Scanner internal.
 */
export function buildEquipmentPublicQrUrl(equipmentCode: string, origin?: string): string {
  const cleanCode = encodeURIComponent(sanitizeCode(equipmentCode));
  const base = (origin || '').trim().replace(/\/+$/, '');
  return base ? `${base}/spk?eq=${cleanCode}` : `/spk?eq=${cleanCode}`;
}

function tryParseUrl(raw: string): URL | null {
  try {
    if (/^https?:\/\//i.test(raw)) {
      return new URL(raw);
    }
    if (raw.startsWith('/')) {
      return new URL(raw, 'https://suqma.local');
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Centralized Universal QR & Barcode Parser.
 * Memblokir skema berbahaya, mempertahankan kompatibilitas URL /spk?eq=...,
 * parameter kode_equipment/item_id, format internal SUQMA:*, serta barcode existing.
 */
export function parseUniversalQr(rawInput: string): ParsedQrPayload {
  const raw = String(rawInput || '').trim();
  if (!raw || raw.length > 512) {
    return {
      valid: false,
      type: 'UNKNOWN',
      code: '',
      sourceFormat: 'INVALID',
      raw: raw.slice(0, 120),
      error: 'Kode QR atau barcode kosong atau terlalu panjang.',
    };
  }

  if (UNSAFE_SCHEME_RE.test(raw)) {
    return {
      valid: false,
      type: 'UNKNOWN',
      code: '',
      sourceFormat: 'INVALID',
      raw,
      error: 'Format QR tidak diizinkan demi keamanan.',
    };
  }

  // 1. Format internal SUQMA:<TYPE>:<ID> atau SUQMA:V1:<TYPE>:<ID>
  if (/^SUQMA:/i.test(raw)) {
    const parts = raw.split(':').map((p) => p.trim());
    const startIdx = /^V\d+$/i.test(parts[1] || '') ? 2 : 1;
    const tag = (parts[startIdx] || '').toUpperCase();
    const primary = sanitizeCode(parts[startIdx + 1] || '');
    const rest = sanitizeCode(parts.slice(startIdx + 2).join(':'));

    const tagMap: Record<string, QrEntityType> = {
      EQ: 'EQUIPMENT',
      EQUIP: 'EQUIPMENT',
      EQUIPMENT: 'EQUIPMENT',
      SUB: 'SUB_EQUIPMENT',
      SUBEQ: 'SUB_EQUIPMENT',
      PART: 'PART',
      ITEM: 'PART',
      LOC: 'LOCATION',
      BIN: 'LOCATION',
      RACK: 'LOCATION',
      PM: 'PM_POINT',
      PDM: 'PDM_POINT',
      POINT: 'PDM_POINT',
      SPK: 'SPK',
      WO: 'SPK',
      PP: 'PP',
      PR: 'PP',
      PO: 'PO',
    };

    const mapped = tagMap[tag];
    if (mapped && primary) {
      return {
        valid: true,
        type: mapped,
        code: mapped === 'SPK' ? primary.replace(/^#?SPK[\s#-]*/i, '') : primary,
        secondaryCode: rest || undefined,
        sourceFormat: 'SUQMA_CANONICAL',
        raw,
      };
    }
    return {
      valid: false,
      type: 'UNKNOWN',
      code: primary,
      sourceFormat: 'INVALID',
      raw,
      error: 'Struktur kode internal SUQMA tidak dikenali.',
    };
  }

  // 2. URL permanen aplikasi existing (misal /spk?eq=SMP-001, ?kode_equipment=..., ?item_id=...)
  const url = tryParseUrl(raw);
  if (url) {
    const params = url.searchParams;
    const itemId = sanitizeCode(params.get('item_id') || params.get('part') || '');
    const subEq = sanitizeCode(params.get('sub_eq') || params.get('kode_sub_equipment') || '');
    const eq = sanitizeCode(
      params.get('eq') || params.get('kode_equipment') || params.get('equipment') || ''
    );
    const loc = sanitizeCode(params.get('loc') || params.get('location') || '');
    const pdm = sanitizeCode(params.get('pdm') || params.get('point') || '');
    const pm = sanitizeCode(params.get('pm') || params.get('kode_task') || '');
    const spk = sanitizeCode(params.get('spk') || params.get('no_spk') || '');
    const pp = sanitizeCode(params.get('pp') || params.get('pp_no') || '');
    const po = sanitizeCode(params.get('po') || params.get('po_no') || '');

    if (itemId) {
      return { valid: true, type: 'PART', code: itemId, sourceFormat: 'PUBLIC_URL', raw };
    }
    if (subEq) {
      return {
        valid: true,
        type: 'SUB_EQUIPMENT',
        code: subEq,
        secondaryCode: eq || undefined,
        sourceFormat: 'PUBLIC_URL',
        raw,
      };
    }
    if (pdm) {
      return {
        valid: true,
        type: 'PDM_POINT',
        code: pdm,
        secondaryCode: eq || undefined,
        sourceFormat: 'PUBLIC_URL',
        raw,
      };
    }
    if (pm) {
      return {
        valid: true,
        type: 'PM_POINT',
        code: pm,
        secondaryCode: eq || undefined,
        sourceFormat: 'PUBLIC_URL',
        raw,
      };
    }
    if (loc) {
      return { valid: true, type: 'LOCATION', code: loc, sourceFormat: 'PUBLIC_URL', raw };
    }
    if (spk) {
      return {
        valid: true,
        type: 'SPK',
        code: spk.replace(/^#?SPK[\s#-]*/i, ''),
        sourceFormat: 'PUBLIC_URL',
        raw,
      };
    }
    if (pp) {
      return { valid: true, type: 'PP', code: pp, sourceFormat: 'PUBLIC_URL', raw };
    }
    if (po) {
      return { valid: true, type: 'PO', code: po, sourceFormat: 'PUBLIC_URL', raw };
    }
    if (eq) {
      return { valid: true, type: 'EQUIPMENT', code: eq, sourceFormat: 'PUBLIC_URL', raw };
    }

    // URL eksternal tanpa parameter SUQMA tidak dibuka otomatis
    return {
      valid: false,
      type: 'UNKNOWN',
      code: '',
      sourceFormat: 'INVALID',
      raw,
      error: 'URL QR tidak memuat identifier SUQMA CMMS yang valid.',
    };
  }

  if (!SAFE_CODE_RE.test(raw)) {
    return {
      valid: false,
      type: 'UNKNOWN',
      code: '',
      sourceFormat: 'INVALID',
      raw,
      error: 'Karakter pada kode QR tidak didukung.',
    };
  }

  // 3. Pola dokumen & barcode existing
  const spkMatch = SPK_CODE_RE.exec(raw);
  if (spkMatch) {
    return { valid: true, type: 'SPK', code: spkMatch[1], sourceFormat: 'DOCUMENT_NO', raw };
  }
  if (PP_NO_RE.test(raw)) {
    return { valid: true, type: 'PP', code: sanitizeCode(raw), sourceFormat: 'DOCUMENT_NO', raw };
  }
  if (PO_NO_RE.test(raw)) {
    return { valid: true, type: 'PO', code: sanitizeCode(raw), sourceFormat: 'DOCUMENT_NO', raw };
  }
  if (PART_BARCODE_RE.test(raw)) {
    return {
      valid: true,
      type: 'PART',
      code: sanitizeCode(raw).toUpperCase(),
      sourceFormat: 'LEGACY_BARCODE',
      raw,
    };
  }
  if (EQUIPMENT_CODE_RE.test(raw)) {
    return {
      valid: true,
      type: 'EQUIPMENT',
      code: sanitizeCode(raw).toUpperCase(),
      sourceFormat: 'LEGACY_BARCODE',
      raw,
    };
  }
  if (/^(?:RAK|BIN|RACK|LOC)[\s:-]+/i.test(raw)) {
    return {
      valid: true,
      type: 'LOCATION',
      code: sanitizeCode(raw.replace(/^(?:LOC)[\s:-]+/i, '')),
      sourceFormat: 'LEGACY_BARCODE',
      raw,
    };
  }

  // 4. Fallback kode bebas (diselesaikan oleh server resolver terhadap master_parts / equipment / lokasi)
  return {
    valid: true,
    type: 'UNKNOWN',
    code: sanitizeCode(raw),
    sourceFormat: 'RAW_FALLBACK',
    raw,
  };
}
