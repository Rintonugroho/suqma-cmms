export const ASSET_LIFECYCLE_STATUSES = [
  'ON_ORDER',
  'COMMISSIONING',
  'ACTIVE',
  'INACTIVE',
] as const;

export type AssetLifecycleStatus = (typeof ASSET_LIFECYCLE_STATUSES)[number];

export interface AssetStatusMeta {
  value: AssetLifecycleStatus;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  includeInAvailabilityDefault: boolean;
  eligibleForPm: boolean;
  allowOperatorSpk: boolean;
}

export const ASSET_STATUS_META: Record<AssetLifecycleStatus, AssetStatusMeta> = {
  ON_ORDER: {
    value: 'ON_ORDER',
    label: 'Dalam Pembelian (On Order)',
    shortLabel: 'On Order',
    description: 'Masih proses pengadaan/pengiriman. Dikecualikan dari Availability, PM, dan Form SPK Operator; tetap bisa dirujuk di PP/PO.',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
    includeInAvailabilityDefault: false,
    eligibleForPm: false,
    allowOperatorSpk: false,
  },
  COMMISSIONING: {
    value: 'COMMISSIONING',
    label: 'Instalasi / Commissioning',
    shortLabel: 'Commissioning',
    description: 'Sudah tiba dan sedang instalasi/uji jalan. Dikecualikan dari Availability produksi, Jadwal PM rutin, dan tarikan Excel PM hingga status diubah menjadi Aktif.',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-800',
    includeInAvailabilityDefault: false,
    eligibleForPm: false,
    allowOperatorSpk: true,
  },
  ACTIVE: {
    value: 'ACTIVE',
    label: 'Aktif Beroperasi',
    shortLabel: 'Aktif',
    description: 'Beroperasi normal (running/standby). Masuk penuh ke perhitungan Availability 24 jam, Downtime Breakdown, dan PM rutin.',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    includeInAvailabilityDefault: true,
    eligibleForPm: true,
    allowOperatorSpk: true,
  },
  INACTIVE: {
    value: 'INACTIVE',
    label: 'Nonaktif / Decommissioned',
    shortLabel: 'Nonaktif',
    description: 'Dihentikan permanen atau ditarik dari lini. Dikecualikan dari Availability, PM baru, dan Form SPK Operator.',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-700',
    includeInAvailabilityDefault: false,
    eligibleForPm: false,
    allowOperatorSpk: false,
  },
};

export function isValidAssetStatus(raw: unknown): raw is AssetLifecycleStatus {
  const norm = String(raw ?? '').trim().toUpperCase();
  return (ASSET_LIFECYCLE_STATUSES as readonly string[]).includes(norm);
}

export function normalizeAssetStatus(raw: unknown): AssetLifecycleStatus {
  const norm = String(raw ?? '').trim().toUpperCase();
  if (norm === 'ON_ORDER' || norm === 'PROCUREMENT' || norm === 'IN_PROCUREMENT') return 'ON_ORDER';
  if (norm === 'COMMISSIONING' || norm === 'INSTALLATION' || norm === 'TRIAL') return 'COMMISSIONING';
  if (norm === 'INACTIVE' || norm === 'DECOMMISSIONED' || norm === 'RETIRED') return 'INACTIVE';
  return 'ACTIVE';
}

export function getAssetStatusMeta(raw: unknown): AssetStatusMeta {
  return ASSET_STATUS_META[normalizeAssetStatus(raw)];
}

export function isIncludedInAvailability(
  status: unknown,
  includeCommissioning = false
): boolean {
  const norm = normalizeAssetStatus(status);
  if (norm === 'ACTIVE') return true;
  if (includeCommissioning && norm === 'COMMISSIONING') return true;
  return false;
}

export function isEligibleForPm(status: unknown): boolean {
  return ASSET_STATUS_META[normalizeAssetStatus(status)].eligibleForPm;
}

export function getTodayWibYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
