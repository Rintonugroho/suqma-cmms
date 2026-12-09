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

export function isFieldRole(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'MGR_MAINTENANCE' || r === 'STAFF_SUPERVISOR' || r === 'TEKNISI' || r === 'ADMIN';
}

/** Akses pengelolaan penuh CMMS (reassign PM, impor PM, kelola akun, master data) */
export function isCmmsAdmin(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'STAFF_SUPERVISOR' || r === 'ADMIN';
}

/** Akses baca seluruh data SPK, PM, mesin, dan laporan pabrik */
export function canViewAllCmms(role?: string | null): boolean {
  const r = normalizeRole(role);
  return isCmmsAdmin(r) || r === 'VIEWER' || r === 'PURCHASING';
}

/** Akses kelola akun & persetujuan registrasi di menu Pengaturan */
export function canManageUsers(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'STAFF_SUPERVISOR' || r === 'ADMIN';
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

/** Akses catat barang masuk/keluar gudang & edit katalog part */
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
    r === 'TEKNISI' ||
    r === 'ADMIN'
  );
}

/** Tahap 1 Digital Approval PP: Checked by Manager Maintenance (Harinto) */
export function canCheckPp(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'MGR_MAINTENANCE' || r === 'PLANT_MANAGER' || r === 'ADMIN';
}

/** Tahap 2 (Final) Digital Approval PP: Approved by Plant Manager (Mulyadi) -> otomatis ke Purchasing */
export function canApprovePp(role?: string | null): boolean {
  return normalizeRole(role) === 'PLANT_MANAGER';
}

/** Akses memperbarui Monitoring PO (No PO, Tgl PO, Supplier, ETA, Status) */
export function canManagePo(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PURCHASING' || r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE';
}

/** Akses posting penyesuaian akhir Stock Opname */
export function canPostOpname(role?: string | null): boolean {
  const r = normalizeRole(role);
  return r === 'PLANT_MANAGER' || r === 'MGR_MAINTENANCE' || r === 'ADMIN';
}

export function isReadOnlyRole(role?: string | null): boolean {
  return normalizeRole(role) === 'VIEWER';
}
