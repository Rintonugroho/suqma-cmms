import {
  canAccessSparepartSubTab,
  canManageInventory,
  isCmmsAdmin,
} from '@/lib/roles';
import type { SparepartSubTab } from '@/components/SparepartModule';
import type { AnalisisSubTab, MesinSubTab, NavSectionKey } from '@/components/AppShell';

export type MoreMenuIconKey =
  | 'box'
  | 'arrowLeftRight'
  | 'layers'
  | 'clipboardList'
  | 'shoppingCart'
  | 'fileText'
  | 'chartColumn'
  | 'calendarCheck'
  | 'factory'
  | 'fileChart'
  | 'database'
  | 'settings';

export type MoreMenuTone = 'sky' | 'emerald' | 'indigo' | 'amber';
export type MoreBadgeTone = 'red' | 'amber' | 'blue';

export interface MoreMenuSubItem {
  id: string;
  labelId: string;
  labelEn: string;
  aliases: string[];
  action:
    | { kind: 'analisis'; sub: AnalisisSubTab }
    | { kind: 'mesin'; sub: MesinSubTab };
}

export interface MoreMenuItemConfig {
  id: string;
  labelId: string;
  labelEn: string;
  icon: MoreMenuIconKey;
  iconTone: MoreMenuTone;
  aliases: string[];
  badgeCount: number;
  badgeTone: MoreBadgeTone;
  action:
    | { kind: 'section'; section: NavSectionKey; analisisSub?: AnalisisSubTab }
    | { kind: 'sparepart'; sub: SparepartSubTab }
    | { kind: 'mesin'; sub: MesinSubTab };
  subItems?: MoreMenuSubItem[];
}

export interface MoreMenuGroupConfig {
  id: 'inventory' | 'procurement' | 'operations' | 'account';
  titleId: string;
  titleEn: string;
  items: MoreMenuItemConfig[];
}

export interface NavigationPermissionFlags {
  allowPr: boolean;
  allowPo: boolean;
  allowPoDoc: boolean;
  allowOpname: boolean;
  allowQrLabel: boolean;
}

export function getNavigationPermissions(
  userRole: string,
  isSystemAdmin?: boolean
): NavigationPermissionFlags {
  return {
    allowPr: canAccessSparepartSubTab('PR', userRole, isSystemAdmin),
    allowPo: canAccessSparepartSubTab('PO', userRole, isSystemAdmin),
    allowPoDoc: canAccessSparepartSubTab('PO_DOC', userRole, isSystemAdmin),
    allowOpname: canAccessSparepartSubTab('OPNAME', userRole, isSystemAdmin),
    allowQrLabel:
      Boolean(isSystemAdmin) || isCmmsAdmin(userRole) || canManageInventory(userRole),
  };
}

export function buildMoreMenuGroups(params: {
  permissions: NavigationPermissionFlags;
  sparepartSubBadges?: Partial<Record<SparepartSubTab, number>>;
  shiftBadgeCount?: number;
}): { groups: MoreMenuGroupConfig[]; totalUniqueOutstanding: number } {
  const { permissions, sparepartSubBadges, shiftBadgeCount = 0 } = params;

  const katalogBadge = Math.max(0, sparepartSubBadges?.KATALOG ?? 0);
  const transaksiBadge = Math.max(0, sparepartSubBadges?.TRANSAKSI ?? 0);
  const opnameBadge = permissions.allowOpname ? Math.max(0, sparepartSubBadges?.OPNAME ?? 0) : 0;
  const prBadge = permissions.allowPr ? Math.max(0, sparepartSubBadges?.PR ?? 0) : 0;
  const poBadge = permissions.allowPo ? Math.max(0, sparepartSubBadges?.PO ?? 0) : 0;
  const poDocBadge = permissions.allowPoDoc ? Math.max(0, sparepartSubBadges?.PO_DOC ?? 0) : 0;
  const shiftBadge = Math.max(0, shiftBadgeCount);

  // GROUP 1 — PERSEDIAAN / INVENTORY
  const inventoryItems: MoreMenuItemConfig[] = [
    {
      id: 'katalog',
      labelId: 'Katalog & Stok',
      labelEn: 'Catalog & Stock',
      icon: 'box',
      iconTone: 'sky',
      aliases: ['stok', 'stock', 'katalog', 'catalog', 'sparepart', 'part', 'gudang', 'inventory', 'persediaan'],
      badgeCount: katalogBadge,
      badgeTone: 'red',
      action: { kind: 'sparepart', sub: 'KATALOG' },
    },
    {
      id: 'transaksi',
      labelId: 'Masuk / Keluar',
      labelEn: 'In / Out',
      icon: 'arrowLeftRight',
      iconTone: 'emerald',
      aliases: ['masuk', 'keluar', 'transaksi', 'in', 'out', 'issue', 'receive', 'barang masuk', 'barang keluar', 'mutasi'],
      badgeCount: transaksiBadge,
      badgeTone: 'blue',
      action: { kind: 'sparepart', sub: 'TRANSAKSI' },
    },
  ];
  if (permissions.allowOpname) {
    inventoryItems.push({
      id: 'opname',
      labelId: 'Stock Opname',
      labelEn: 'Stock Opname',
      icon: 'layers',
      iconTone: 'sky',
      aliases: ['opname', 'stok', 'stock', 'audit stok', 'cek fisik', 'penyesuaian stok'],
      badgeCount: opnameBadge,
      badgeTone: 'amber',
      action: { kind: 'sparepart', sub: 'OPNAME' },
    });
  }

  // GROUP 2 — PENGADAAN / PROCUREMENT
  const procurementItems: MoreMenuItemConfig[] = [];
  if (permissions.allowPr) {
    procurementItems.push({
      id: 'pr',
      labelId: 'Purchase Request (PP)',
      labelEn: 'Purchase Request (PR)',
      icon: 'clipboardList',
      iconTone: 'sky',
      aliases: ['pp', 'pr', 'purchase request', 'permintaan pembelian', 'pengajuan', 'pengadaan'],
      badgeCount: prBadge,
      badgeTone: 'amber',
      action: { kind: 'sparepart', sub: 'PR' },
    });
  }
  if (permissions.allowPo) {
    procurementItems.push({
      id: 'po-process',
      labelId: 'Proses Purchasing',
      labelEn: 'Purchasing Process',
      icon: 'shoppingCart',
      iconTone: 'emerald',
      aliases: ['purchasing', 'proses purchasing', 'monitoring po', 'pengadaan', 'pembelian', 'supplier', 'eta'],
      badgeCount: poBadge,
      badgeTone: 'blue',
      action: { kind: 'sparepart', sub: 'PO' },
    });
  }
  if (permissions.allowPoDoc) {
    procurementItems.push({
      id: 'po-doc',
      labelId: 'Purchase Order (PO)',
      labelEn: 'Purchase Order (PO)',
      icon: 'fileText',
      iconTone: 'sky',
      aliases: ['po', 'purchase order', 'pesanan pembelian', 'dokumen po', 'cetak po'],
      badgeCount: poDocBadge,
      badgeTone: 'amber',
      action: { kind: 'sparepart', sub: 'PO_DOC' },
    });
  }

  // GROUP 3 — OPERASIONAL / OPERATIONS
  const mesinSubItems: MoreMenuSubItem[] = [
    {
      id: 'mesin-assets',
      labelId: 'Equipment & Aset',
      labelEn: 'Equipment & Assets',
      aliases: ['mesin', 'equipment', 'aset', 'asset', 'daftar mesin', 'machine'],
      action: { kind: 'mesin', sub: 'ASSETS' },
    },
    {
      id: 'mesin-history',
      labelId: 'Equipment History',
      labelEn: 'Equipment History',
      aliases: ['history', 'riwayat', 'riwayat mesin', 'riwayat peralatan', 'histori', 'jejak'],
      action: { kind: 'mesin', sub: 'HISTORY' },
    },
  ];
  if (permissions.allowQrLabel) {
    mesinSubItems.push({
      id: 'mesin-qr',
      labelId: 'QR Label Management',
      labelEn: 'QR Label Management',
      aliases: ['qr', 'label', 'barcode', 'cetak qr', 'qr label'],
      action: { kind: 'mesin', sub: 'QR_LABELS' },
    });
  }

  const operationsItems: MoreMenuItemConfig[] = [
    {
      id: 'analisis',
      labelId: 'Analisis',
      labelEn: 'Analytics',
      icon: 'chartColumn',
      iconTone: 'sky',
      aliases: ['analisis', 'analitik', 'analytics', 'availability', 'mttr', 'mtbf', 'downtime', 'grafik', 'kpi', 'analisis spk', 'analisis pm'],
      badgeCount: 0,
      badgeTone: 'blue',
      action: { kind: 'section', section: 'analisis', analisisSub: 'AVAILABILITY' },
      subItems: [
        {
          id: 'analisis-avail',
          labelId: 'Analisis Availability',
          labelEn: 'Availability Analytics',
          aliases: ['availability', 'downtime', 'mttr', 'mtbf', 'uptime', 'kpi'],
          action: { kind: 'analisis', sub: 'AVAILABILITY' },
        },
        {
          id: 'analisis-spk',
          labelId: 'Analisis SPK',
          labelEn: 'SPK Analytics',
          aliases: ['spk', 'work order', 'corrective', 'breakdown', 'analisis spk'],
          action: { kind: 'analisis', sub: 'SPK' },
        },
        {
          id: 'analisis-pm',
          labelId: 'Analisis PM',
          labelEn: 'PM Analytics',
          aliases: ['pm', 'preventive', 'prediktif', 'predictive', 'analisis pm'],
          action: { kind: 'analisis', sub: 'PM' },
        },
      ],
    },
    {
      id: 'shift',
      labelId: 'Jadwal Shift',
      labelEn: 'Shift Schedule',
      icon: 'calendarCheck',
      iconTone: 'emerald',
      aliases: ['shift', 'jadwal', 'jadwal shift', 'lembur', 'ot', 'roster', 'schedule'],
      badgeCount: shiftBadge,
      badgeTone: 'amber',
      action: { kind: 'section', section: 'shift' },
    },
    {
      id: 'mesin',
      labelId: 'Equipment & Aset',
      labelEn: 'Equipment & Assets',
      icon: 'factory',
      iconTone: 'sky',
      aliases: ['mesin', 'equipment', 'aset', 'asset', 'peralatan', 'history', 'riwayat', 'qr', 'label'],
      badgeCount: 0,
      badgeTone: 'blue',
      action: { kind: 'mesin', sub: 'ASSETS' },
      subItems: mesinSubItems,
    },
    {
      id: 'laporan',
      labelId: 'Laporan Maintenance',
      labelEn: 'Maintenance Report',
      icon: 'fileChart',
      iconTone: 'sky',
      aliases: ['laporan', 'report', 'reports', 'maintenance report', 'rekap', 'excel', 'pdf'],
      badgeCount: 0,
      badgeTone: 'blue',
      action: { kind: 'section', section: 'laporan' },
    },
  ];

  // GROUP 4 — AKUN & SISTEM / ACCOUNT & SYSTEM
  const accountItems: MoreMenuItemConfig[] = [
    {
      id: 'master',
      labelId: 'Master Data',
      labelEn: 'Master Data',
      icon: 'database',
      iconTone: 'sky',
      aliases: ['master', 'master data', 'teknisi', 'departemen', 'template', 'kategori'],
      badgeCount: 0,
      badgeTone: 'blue',
      action: { kind: 'section', section: 'master' },
    },
    {
      id: 'pengaturan',
      labelId: 'Pengaturan',
      labelEn: 'Settings',
      icon: 'settings',
      iconTone: 'sky',
      aliases: ['pengaturan', 'settings', 'profil', 'profile', 'akun', 'password', 'bahasa', 'tema', 'dark mode', 'user'],
      badgeCount: 0,
      badgeTone: 'blue',
      action: { kind: 'section', section: 'pengaturan' },
    },
  ];

  const rawGroups: MoreMenuGroupConfig[] = [
    { id: 'inventory', titleId: 'PERSEDIAAN', titleEn: 'INVENTORY', items: inventoryItems },
    { id: 'procurement', titleId: 'PENGADAAN', titleEn: 'PROCUREMENT', items: procurementItems },
    { id: 'operations', titleId: 'OPERASIONAL', titleEn: 'OPERATIONS', items: operationsItems },
    { id: 'account', titleId: 'AKUN & SISTEM', titleEn: 'ACCOUNT & SYSTEM', items: accountItems },
  ];
  const allGroups = rawGroups.filter((g) => g.items.length > 0);

  const totalUniqueOutstanding =
    katalogBadge + transaksiBadge + opnameBadge + prBadge + poBadge + poDocBadge + shiftBadge;

  return { groups: allGroups, totalUniqueOutstanding };
}

export function matchesMenuSearch(
  item: MoreMenuItemConfig,
  rawQuery: string
): { matchedItem: boolean; matchedSubIds: string[] } {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return { matchedItem: true, matchedSubIds: [] };

  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = [item.labelId, item.labelEn, ...item.aliases].join(' ').toLowerCase();
  const directMatch = tokens.every((t) => haystack.includes(t));

  const matchedSubIds: string[] = [];
  if (item.subItems) {
    for (const sub of item.subItems) {
      const subHay = [sub.labelId, sub.labelEn, ...sub.aliases, item.labelId, item.labelEn]
        .join(' ')
        .toLowerCase();
      if (tokens.every((t) => subHay.includes(t))) {
        matchedSubIds.push(sub.id);
      }
    }
  }

  return {
    matchedItem: directMatch || matchedSubIds.length > 0,
    matchedSubIds,
  };
}
