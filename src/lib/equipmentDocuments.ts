import { canManageUsers, normalizeRole } from '@/lib/roles';

export const DOC_CATEGORIES = [
  'WIRING_DIAGRAM',
  'MANUAL_BOOK',
  'PARTS_CATALOG',
  'PNEUMATIC_HYDRAULIC',
  'SOP_WI',
  'DATASHEET',
  'MODIFICATION',
] as const;

export type EquipmentDocCategory = (typeof DOC_CATEGORIES)[number];

export type EquipmentDocStatus = 'ACTIVE' | 'SUPERSEDED' | 'ARCHIVED';
export type EquipmentDocStorageType = 'NEXTCLOUD' | 'EXTERNAL_LINK';

export interface EquipmentDocCategoryMeta {
  key: EquipmentDocCategory;
  labelId: string;
  labelEn: string;
  shortId: string;
  shortEn: string;
  badgeCls: string;
}

export const DOC_CATEGORY_META: Record<EquipmentDocCategory, EquipmentDocCategoryMeta> = {
  WIRING_DIAGRAM: {
    key: 'WIRING_DIAGRAM',
    labelId: 'Wiring Diagram & Skematik PLC',
    labelEn: 'Wiring Diagram & PLC Schematic',
    shortId: 'Wiring Diagram',
    shortEn: 'Wiring Diagram',
    badgeCls: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  MANUAL_BOOK: {
    key: 'MANUAL_BOOK',
    labelId: 'Manual Operasi & Maintenance (OEM)',
    labelEn: 'Operation & Maintenance Manual',
    shortId: 'Manual Book',
    shortEn: 'Manual Book',
    badgeCls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  PARTS_CATALOG: {
    key: 'PARTS_CATALOG',
    labelId: 'Parts Catalog / Exploded Drawing',
    labelEn: 'Parts Catalog / Exploded Drawing',
    shortId: 'Parts Catalog',
    shortEn: 'Parts Catalog',
    badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  PNEUMATIC_HYDRAULIC: {
    key: 'PNEUMATIC_HYDRAULIC',
    labelId: 'Diagram Pneumatik / Hidrolik / Cooling',
    labelEn: 'Pneumatic / Hydraulic / Cooling',
    shortId: 'Pneumatik/Hidrolik',
    shortEn: 'Pneumatic/Hydraulic',
    badgeCls: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  SOP_WI: {
    key: 'SOP_WI',
    labelId: 'SOP / Work Instruction / Parameter / LOTO',
    labelEn: 'SOP / Work Instruction / LOTO',
    shortId: 'SOP / WI / LOTO',
    shortEn: 'SOP / WI / LOTO',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  DATASHEET: {
    key: 'DATASHEET',
    labelId: 'Datasheet / Foto Nameplate / Sertifikat',
    labelEn: 'Datasheet / Nameplate / Certificate',
    shortId: 'Datasheet/Nameplate',
    shortEn: 'Datasheet',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  MODIFICATION: {
    key: 'MODIFICATION',
    labelId: 'Catatan Modifikasi / As-Built Drawing',
    labelEn: 'Modification Record / As-Built',
    shortId: 'Modifikasi',
    shortEn: 'Modification',
    badgeCls: 'bg-violet-50 text-violet-800 border-violet-200',
  },
};

export interface EquipmentDocumentRow {
  id_doc: number;
  kode_equipment: string;
  kode_sub_equipment: string | null;
  sub_equipment: string | null;
  doc_category: EquipmentDocCategory;
  doc_no: string | null;
  title: string;
  rev_no: string;
  revision_note: string | null;
  status: EquipmentDocStatus;
  parent_doc_id: number | null;
  storage_type: EquipmentDocStorageType;
  storage_path: string | null;
  external_url: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  is_pinned: boolean;
  uploaded_by: string;
  uploaded_at: string;
  updated_by: string | null;
  updated_at: string | null;
  archived_by: string | null;
  archived_at: string | null;
}

export const MAX_DIRECT_DOC_BYTES = 3.5 * 1024 * 1024; // 3.5 MB (di bawah batas 4.5 MB Vercel)
export const MAX_CHUNKED_DOC_BYTES = 50 * 1024 * 1024; // 50 MB via WebDAV chunked upload
export const DOC_CHUNK_SIZE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per chunk

export const ALLOWED_DOC_EXTENSIONS = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'xlsx',
  'docx',
] as const;

export type AllowedDocExt = (typeof ALLOWED_DOC_EXTENSIONS)[number];

export function normalizeDocCategory(raw: unknown): EquipmentDocCategory {
  const s = String(raw || '').trim().toUpperCase();
  if ((DOC_CATEGORIES as readonly string[]).includes(s)) {
    return s as EquipmentDocCategory;
  }
  return 'MANUAL_BOOK';
}

export function inferCategoryFromFileName(fileName: string): EquipmentDocCategory {
  const low = fileName.toLowerCase();
  if (/(wiring|skematik|schematic|panel|plc|listrik|electric|diagram.?el|sld)/.test(low)) {
    return 'WIRING_DIAGRAM';
  }
  if (/(pneumat|hydraul|hidrolik|cooling|lube|pelumas|oil.?circ)/.test(low)) {
    return 'PNEUMATIC_HYDRAULIC';
  }
  if (/(part|spare|bom|exploded|catalog|katalog)/.test(low)) {
    return 'PARTS_CATALOG';
  }
  if (/(sop|wi[\s_-]|work.?inst|loto|param|setting|checklist|prosedur)/.test(low)) {
    return 'SOP_WI';
  }
  if (/(modif|as[\s_-]?built|retrofit|upgrade|perubahan)/.test(low)) {
    return 'MODIFICATION';
  }
  if (/(datasheet|spec|spesifikasi|nameplate|sertifikat|kalibrasi|slo|motor|inverter)/.test(low)) {
    return 'DATASHEET';
  }
  return 'MANUAL_BOOK';
}

export function sanitizeExternalUrl(raw: unknown): string | null {
  const s = String(raw || '').trim();
  if (!s || s.length > 2000) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeRevNo(raw: unknown, fallback = 'Rev 00'): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  return s.slice(0, 24);
}

export function nextRevisionLabel(currentRev?: string | null): string {
  const s = String(currentRev || '').trim();
  const m = s.match(/(\d+)/);
  if (m) {
    const num = Number(m[1]) + 1;
    const width = Math.max(2, m[1].length);
    return `Rev ${String(num).padStart(width, '0')}`;
  }
  return 'Rev 01';
}

export function formatFileSize(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isPreviewableMime(mime?: string | null, fileName?: string | null): 'pdf' | 'image' | null {
  const m = String(mime || '').toLowerCase();
  const f = String(fileName || '').toLowerCase();
  if (m === 'application/pdf' || f.endsWith('.pdf')) return 'pdf';
  if (
    m.startsWith('image/') ||
    f.endsWith('.png') ||
    f.endsWith('.jpg') ||
    f.endsWith('.jpeg') ||
    f.endsWith('.webp')
  ) {
    return 'image';
  }
  return null;
}

/** RBAC: Upload / tambah / buat revisi / edit / sync dokumen teknis -> Khusus Admin Sistem CMMS */
export function canUploadEquipmentDoc(role?: string | null, isSystemAdmin?: boolean): boolean {
  return canManageUsers(role, isSystemAdmin);
}

/** RBAC: Arsipkan / pulihkan dokumen teknis -> Khusus Admin Sistem CMMS */
export function canArchiveEquipmentDoc(
  role?: string | null,
  isSystemAdmin?: boolean
): boolean {
  return canManageUsers(role, isSystemAdmin);
}

/** RBAC: Hapus permanen (DB + file Nextcloud) -> Khusus Admin Sistem */
export function canHardDeleteEquipmentDoc(role?: string | null, isSystemAdmin?: boolean): boolean {
  return canManageUsers(role, isSystemAdmin);
}

/** RBAC: Lihat dokumen arsip -> Admin Sistem, Plant Manager, Manager Maintenance */
export function canViewArchivedDocs(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  const r = normalizeRole(role);
  return r === 'ADMIN' || r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE';
}
