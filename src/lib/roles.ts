export const ALL_USER_ROLES = [
  'PLANT_MANAGER',
  'MGR_MAINTENANCE',
  'STAFF_SUPERVISOR',
  'TEKNISI',
  'PURCHASING',
  'VIEWER',
] as const;

export type UserRole = (typeof ALL_USER_ROLES)[number] | 'ADMIN';

export function normalizeRole(raw: unknown): UserRole {
  const r = String(raw || '').trim().toUpperCase();
  if (r === 'SUPERVISOR' || r === 'STAFF/SUPERVISOR' || r === 'STAFF / SUPERVISOR') {
    return 'STAFF_SUPERVISOR';
  }
  if (
    r === 'PLANT_MANAGER' ||
    r === 'MGR_MAINTENANCE' ||
    r === 'STAFF_SUPERVISOR' ||
    r === 'TEKNISI' ||
    r === 'PURCHASING' ||
    r === 'VIEWER' ||
    r === 'ADMIN'
  ) {
    return r;
  }
  return 'TEKNISI';
}

export function getRoleLabel(role?: string | null): string {
  switch (normalizeRole(role)) {
    case 'PLANT_MANAGER':
      return 'Plant Manager';
    case 'MGR_MAINTENANCE':
      return 'Manager Maintenance';
    case 'STAFF_SUPERVISOR':
      return 'Staff / Supervisor';
    case 'TEKNISI':
      return 'Teknisi';
    case 'PURCHASING':
      return 'Purchasing';
    case 'VIEWER':
      return 'Viewer / Auditor';
    case 'ADMIN':
      return 'Admin Maintenance';
  }
}

export function getDefaultDepartmentForRole(role?: string | null): string {
  switch (normalizeRole(role)) {
    case 'PLANT_MANAGER':
      return 'Management';
    case 'PURCHASING':
      return 'Purchasing';
    case 'VIEWER':
      return 'Audit / SMP';
    default:
      return 'Maintenance';
  }
}

/** Bawaan status teknisi lapangan (tampil di dropdown SPK/PM): hanya Staff/Supervisor & Teknisi */
export function isFieldRole(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'STAFF_SUPERVISOR' || r === 'TEKNISI';
}

/** Akses pengelolaan operasional CMMS (reassign PM, impor PM, master data mesin) */
export function isCmmsAdmin(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'STAFF_SUPERVISOR' || r === 'ADMIN';
}

/** Akses baca seluruh data SPK, PM, mesin, dan laporan pabrik */
export function canViewAllCmms(role?: string | null): boolean {
  const r = normalizeRole(role);
  return isCmmsAdmin(r) || r === 'VIEWER' || r === 'PURCHASING';
}

/**
 * Hak Admin Sistem (terpisah dari peran alur perusahaan):
 * Menyetujui registrasi, mengubah peran, reset password, & aktif/nonaktifkan akun.
 */
export function canManageUsers(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (typeof isSystemAdmin === 'boolean') return isSystemAdmin;
  return normalizeRole(role) === 'ADMIN';
}

/**
 * Opsi 1 (Ketat — Persis V4):
 * Registrasi Part/Jasa Baru khusus Admin Sistem atau Manager Maintenance.
 */
export function canRegisterMasterPart(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  const r = normalizeRole(role);
  return r === 'MGR_MAINTENANCE' || r === 'ADMIN';
}

/**
 * Opsi 1 (Ketat — Persis V4):
 * Edit & Nonaktifkan/Aktifkan Master Part khusus Admin Sistem.
 */
export function canEditMasterPart(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (typeof isSystemAdmin === 'boolean') return isSystemAdmin;
  return normalizeRole(role) === 'ADMIN';
}

/** Akses hapus SPK khusus Admin Sistem CMMS (is_system_admin = true) */
export function canDeleteSpk(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (typeof isSystemAdmin === 'boolean') return isSystemAdmin;
  return normalizeRole(role) === 'ADMIN';
}

/** Akses eksekusi SPK & checklist PM di lapangan */
export function canExecuteMaintenance(role?: string | null): boolean {
  const r = normalizeRole(role);
  return (
    r === 'PLANT_MANAGER' ||
    r === 'MGR_MAINTENANCE' ||
    r === 'STAFF_SUPERVISOR' ||
    r === 'TEKNISI' ||
    r === 'ADMIN'
  );
}

/** Akses catat barang masuk/keluar gudang */
export function canManageInventory(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'STAFF_SUPERVISOR' || r === 'ADMIN';
}

/** Akses membuat pengajuan Purchase Request (PP) */
export function canCreatePp(role?: string | null): boolean {
  const r = normalizeRole(role);
  return (
    r === 'PLANT_MANAGER' ||
    r === 'MGR_MAINTENANCE' ||
    r === 'STAFF_SUPERVISOR' ||
    r === 'ADMIN'
  );
}

/** Tahap 1 Digital Approval PP: Checked by Manager Maintenance */
export function canCheckPp(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'MGR_MAINTENANCE' || r === 'PLANT_MANAGER' || r === 'ADMIN';
}

/** Tahap 2 (Final) Digital Approval PP: Approved by Plant Manager -> otomatis ke Purchasing */
export function canApprovePp(role?: string | null): boolean {
  return normalizeRole(role) === 'PLANT_MANAGER';
}

/** Akses memperbarui Proses Purchasing (No PO, Tgl PO, Supplier, ETA, Status) */
export function canManagePo(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PURCHASING' || r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'ADMIN';
}

/** Akses posting penyesuaian akhir Stock Opname */
export function canPostOpname(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'ADMIN';
}

export function isReadOnlyRole(role?: string | null): boolean {
  return normalizeRole(role) === 'VIEWER';
}

/** Akses menu & pengelolaan dokumen Purchase Order (PO): khusus Purchasing, Plant Manager, atau Admin Sistem */
export function canAccessPurchaseOrder(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  const r = normalizeRole(role);
  return r === 'PURCHASING' || r === 'PLANT_MANAGER' || r === 'ADMIN';
}

/** Akses menolak / meminta revisi dokumen Purchase Order: khusus Plant Manager atau Admin Sistem */
export function canRejectPurchaseOrder(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'ADMIN';
}

/** Akses melihat & mengakses Purchase Request (PP): semua peran kecuali Teknisi */
export function canAccessPurchaseRequest(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  return normalizeRole(role) !== 'TEKNISI';
}

/** Akses melihat & mengakses Proses Purchasing (Monitoring PO): semua peran kecuali Teknisi */
export function canAccessPurchasingProcess(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  return normalizeRole(role) !== 'TEKNISI';
}

/** Akses melihat & mengakses Stock Opname: semua peran kecuali Teknisi */
export function canAccessStockOpname(role?: string | null, isSystemAdmin?: boolean): boolean {
  if (isSystemAdmin) return true;
  return normalizeRole(role) !== 'TEKNISI';
}

/** Akses per sub-tab pada modul Sparepart & Procurement */
export function canAccessSparepartSubTab(
  subTab: 'KATALOG' | 'TRANSAKSI' | 'PR' | 'PO' | 'PO_DOC' | 'OPNAME',
  role?: string | null,
  isSystemAdmin?: boolean
): boolean {
  switch (subTab) {
    case 'PR':
      return canAccessPurchaseRequest(role, isSystemAdmin);
    case 'PO':
      return canAccessPurchasingProcess(role, isSystemAdmin);
    case 'PO_DOC':
      return canAccessPurchaseOrder(role, isSystemAdmin);
    case 'OPNAME':
      return canAccessStockOpname(role, isSystemAdmin);
    default:
      return true;
  }
}
