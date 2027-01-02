'use client';
import { usePmDialog } from '@/components/usePmDialog';
import SpkAssignModal from '@/components/SpkAssignModal';
import type { QrResolvePayload } from '@/app/api/qr/resolve/route';
import { fetchMasterCached, invalidateMasterCache } from '@/lib/clientCache';
import dynamic from 'next/dynamic';
import { type UserRole, isCmmsAdmin, canViewAllCmms, normalizeRole, canManageUsers, canExecuteMaintenance, canDeleteSpk, canEditMasterPart, canRegisterMasterPart, canAccessSparepartSubTab } from '@/lib/roles';

import { wibInput, labelWib, downtimeMinutes, spanMinutes, spkTimeWarnings } from '@/lib/spk-time';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import AppShell, { type AnalisisSubTab, type NavSectionKey, type AppNotificationItem, type MesinSubTab } from '@/components/AppShell';
import { useNotificationCenter } from '@/hooks/useNotificationCenter';
import NotificationCenterDrawer from '@/components/notifications/NotificationCenterDrawer';
import AssignPicSheet, { type AssignPicTargetSpk } from '@/components/notifications/AssignPicSheet';
import type { NotificationItemDto } from '@/lib/notificationCenter';
import { type SparepartSubTab } from '@/components/SparepartModule';
import AdminUsersPanel from '@/components/AdminUsersPanel';
import SpkSparepartPicker from '@/components/SpkSparepartPicker';
import { AnalisisPmTab, AnalisisSpkTab } from '@/components/AnalisisSpkPm';
import BerandaView from '@/components/BerandaView';
import NativePushBridge, { clearSpkDevice, type SpkBadge } from '@/components/NativePushBridge';
import PmNumericInput from '@/components/PmNumericInput';
import { evaluatePdmValue, formatEvalLabel, type PmMeasurementDraft, type PmMeasurementPoint, type PmMeasurementRecord } from '@/lib/pdm';
import LiveClock from '@/components/LiveClock';
import { getMachineConditionVisual, getPmDayInfo, getTodayWib } from '@/lib/pmStatus';
import PmExcelImporter from '@/components/PmExcelImporter';

const DynamicModuleLoader = () => (
  <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500 shadow-sm">
    Memuat modul...
  </div>
);
const SparepartModule = dynamic(() => import('@/components/SparepartModule'), { loading: DynamicModuleLoader });
const AnalisisMaintenance = dynamic(() => import('@/components/AnalisisMaintenance'), { loading: DynamicModuleLoader });
const DataMesinView = dynamic(() => import('@/components/DataMesinView'), { loading: DynamicModuleLoader });
const EquipmentDetailTabs = dynamic(() => import('@/components/EquipmentDetailTabs'), { loading: DynamicModuleLoader });
const QrLabelManagerView = dynamic(() => import('@/components/QrLabelManagerView'), { loading: DynamicModuleLoader });
const UniversalQrScannerModal = dynamic(() => import('@/components/UniversalQrScannerModal'), { ssr: false });
const MasterDataView = dynamic(() => import('@/components/MasterDataView'), { loading: DynamicModuleLoader });
const ShiftScheduleView = dynamic(() => import('@/components/ShiftScheduleView'), { loading: DynamicModuleLoader });
const SpkWorkspaceView = dynamic(() => import('@/components/SpkWorkspaceView'), { loading: DynamicModuleLoader });
const PmWorkspaceView = dynamic(() => import('@/components/PmWorkspaceView'), { loading: DynamicModuleLoader }) as unknown as typeof import('@/components/PmWorkspaceView').default;
const LaporanView = dynamic(() => import('@/components/LaporanView'), { loading: DynamicModuleLoader });
const PengaturanView = dynamic(() => import('@/components/PengaturanView'), { loading: DynamicModuleLoader });
const PmTrendModal = dynamic(() => import('@/components/PmTrendModal'), { loading: () => null });

interface SessionUser {
  id_teknisi: number;
  username: string;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: UserRole;
  is_system_admin?: boolean;
  avatar_url?: string | null;
}

interface UnregisteredPerson {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
}

interface PendingRegRow {
  id_reg: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  username: string;
  created_at: string;
}

interface AdminUserRow {
  id_teknisi: number;
  nama_karyawan: string;
  nama_panggilan: string;
  jabatan_role: string;
  seksi_line: string;
  aktif: boolean;
  username: string | null;
  role_akses: UserRole;
  status_akun: string;
}

interface EquipRow {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
  kode_sub_equipment: string;
  sub_equipment: string;
}

interface DashboardBadge extends SpkBadge {
  unassignedOpen?: number;
  mineOpen?: number;
  breakdownUnassignedOpen?: number;
  allOpen?: number;
  shift?: {
    waitingMgr: number;
    waitingPm: number;
    approvedPm: number;
    revision: number;
    firstWeek: Partial<Record<'waitingMgr' | 'waitingPm' | 'approvedPm' | 'revision', string>>;
  };
  procurement?: {
    prWaitingMgr: number;
    prWaitingPm: number;
    prRejected: number;
    poReady: number;
    opnameDraft: number;
  };
}

interface SpkItem {
  version: string;
  timestamp_input: string;
  start_perbaikan?: string | null;
  selesai_perbaikan?: string | null;
  stop_at?: string | null;
  ready_at?: string | null;
  id_spk: number;
  no_spk: number;
  departemen: string;
  shift: string;
  tanggal: string;
  jam_kejadian: string;
  requester: string;
  equipment: string;
  sub_equipment: string;
  kondisi_mesin_saat_lapor: string;
  masalah: string;
  teknisi: string | null;
  action: string | null;
  failure_category?: string | null;
  root_cause?: string | null;
  closed_at?: string | null;
  sparepart_dipakai: string | null;
  status: string;
  jenis_spk?: string;
  total_downtime_menit?: number;
}

interface PmItem {
  id_jadwal: number;
  week_no: string;
  date: string;
  kode_equipment: string;
  equipment: string;
  sub_equipment: string;
  kode_task: string;
  maintenance_task: string;
  frequency: string;
  durasi_menit: number;
  responsible_party: string;
  comment: string | null;
  status: string;
  metode_pemeriksaan: string | null;
  kriteria_standar: string | null;
  is_predictive?: boolean;
  measurement_points?: PmMeasurementPoint[];
  measurement_config_failed?: boolean;
  measurement_config_error?: string | null;
  measurements?: PmMeasurementRecord[];
  parameter_ukur?: string | null;
  satuan_ukur?: string | null;
  batas_min?: number | string | null;
  batas_warning?: number | string | null;
  batas_max?: number | string | null;
  aturan_eval?: string | null;
  nilai_aktual?: number | string | null;
  satuan_aktual?: string | null;
  kondisi_mesin?: string | null;
  hasil_eval?: string | null;
}

export default function DashboardPage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [pmNumericValues, setPmNumericValues] = useState<Record<string, string>>({});
  const [pmMeasurementDrafts, setPmMeasurementDrafts] = useState<Record<string, Record<string, PmMeasurementDraft>>>({});
  const [trendKodeTask, setTrendKodeTask] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [unregisteredList, setUnregisteredList] = useState<UnregisteredPerson[]>([]);
  const { lang, toggleLang, tr } = useAppPreferences();
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER' | 'RESET'>('LOGIN');
  const [resetUser, setResetUser] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [authMsg, setAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Login
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');

  // Registrasi (Tanpa NIK)
  const [regPersonId, setRegPersonId] = useState('');
  const [regNamaLengkap, setRegNamaLengkap] = useState('');
  const [regNamaPanggilan, setRegNamaPanggilan] = useState('');
  const [regSeksi, setRegSeksi] = useState('Mekanik');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regSetupPin, setRegSetupPin] = useState('');

  // Dashboard state
  const [activeSection, setActiveSection] = useState<NavSectionKey>('beranda');
  const [analisisSubTab, setAnalisisSubTab] = useState<AnalisisSubTab>('AVAILABILITY');
  const [sparepartSubTab, setSparepartSubTab] = useState<SparepartSubTab>('KATALOG');
  const [mesinSubTab, setMesinSubTab] = useState<MesinSubTab>('ASSETS');
  const [selectedEquipmentKode, setSelectedEquipmentKode] = useState<string>('');
  const [selectedEquipmentTab, setSelectedEquipmentTab] = useState<'OVERVIEW' | 'DOCS'>('OVERVIEW');
  const [selectedEquipmentTabNonce, setSelectedEquipmentTabNonce] = useState(0);
  const [globalQrOpen, setGlobalQrOpen] = useState(false);
  const [notifCenterOpen, setNotifCenterOpen] = useState(false);
  const [assignPicTarget, setAssignPicTarget] = useState<AssignPicTargetSpk | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const notifCenter = useNotificationCenter(Boolean(currentUser));

  const currentUserId = currentUser?.id_teknisi ?? null;
  const currentUserRole = currentUser?.role_akses ?? null;
  useEffect(() => {
    if (!currentUserId || !currentUserRole) return;
    if (normalizeRole(currentUserRole) === 'PURCHASING') {
      const timer = window.setTimeout(() => {
        setActiveSection('sparepart');
        setSparepartSubTab('PO');
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [currentUserId, currentUserRole]);
  const [tab, setTab] = useState<'SPK' | 'PM' | 'USERS' | 'AVAILABILITY'>('AVAILABILITY');
  const [pmNearestDate, setPmNearestDate] = useState<string | null>(null);
  const [showPmFilter, setShowPmFilter] = useState(false);
  const [teknisiList, setTeknisiList] = useState<{ nama_panggilan: string }[]>([]);
  const [equipRows, setEquipRows] = useState<EquipRow[]>([]);
  const [spkList, setSpkList] = useState<SpkItem[]>([]);
  const [badge, setBadge] = useState<DashboardBadge | null>(null);
  const [badgeStale, setBadgeStale] = useState(false);
  const [badgeRetrying, setBadgeRetrying] = useState(false);
  const [shiftRequest, setShiftRequest] = useState<{ week: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [spkScope, setSpkScope] = useState<'ALL' | 'MINE' | 'UNASSIGNED'>('MINE');
  const [spkFromDate, setSpkFromDate] = useState('');
  const [spkToDate, setSpkToDate] = useState('');
  const [spkSearch, setSpkSearch] = useState('');
  const [debouncedSpkSearch, setDebouncedSpkSearch] = useState('');
  const [spkPage, setSpkPage] = useState(1);
  const [spkPageSize, setSpkPageSize] = useState(50);
  const [spkTotal, setSpkTotal] = useState(0);
  const [spkTotalPages, setSpkTotalPages] = useState(1);
  const spkLoadSeqRef = useRef(0);
  const [exportingSpk, setExportingSpk] = useState(false);
  const [editingSpk, setEditingSpk] = useState<SpkItem | null>(null);

  // Modal Update SPK
  const [formTeknisiList, setFormTeknisiList] = useState<string[]>([]);
  const [formStatus, setFormStatus] = useState('IN PROGRESS');
  const [assigningSpk, setAssigningSpk] = useState<SpkItem | null>(null);
  const [assignTeknisiList, setAssignTeknisiList] = useState<string[]>([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const [deletingSpk, setDeletingSpk] = useState<SpkItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [formAction, setFormAction] = useState('');
  const [formFailureCategory, setFormFailureCategory] = useState('');
  const [formRootCause, setFormRootCause] = useState('');
  const [formPart, setFormPart] = useState('');
  const [stopWib,setStopWib]=useState('');
  const [readyWib,setReadyWib]=useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');
  const [correctTimes, setCorrectTimes] = useState(false);
  const [eventWib, setEventWib] = useState('');
  const [reason, setReason] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSpkSearch(spkSearch.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [spkSearch]);

  const [spkNow, setSpkNow] = useState(0);
  useEffect(() => {
    const init = window.setTimeout(() => setSpkNow(Date.now()), 0);
    const timer = window.setInterval(() => setSpkNow(Date.now()), 30000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(timer);
    };
  }, []);

  // PM state
  const [pmDate, setPmDate] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setPmDate(getTodayWib()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const [pmDays, setPmDays] = useState<number>(3);
  const [pmPic, setPmPic] = useState('ALL');
  const [pmFreq, setPmFreq] = useState('SMART_UPCOMING');
  const [pmList, setPmList] = useState<PmItem[]>([]);
  const [pmPage, setPmPage] = useState(1);
  const [pmPageSize, setPmPageSize] = useState(100);
  const [pmTotal, setPmTotal] = useState(0);
  const [pmTotalPages, setPmTotalPages] = useState(1);
  const [pmSearch, setPmSearch] = useState('');
  const [debouncedPmSearch, setDebouncedPmSearch] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedPmSearch(pmSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [pmSearch]);
  const [reassignEquip, setReassignEquip] = useState('');
  const [reassignSubEquip, setReassignSubEquip] = useState('ALL');
  const [reassignFreq, setReassignFreq] = useState('ALL');
  const [reassignPic, setReassignPic] = useState('');
  const [reassignBusy, setReassignBusy] = useState(false);

  // Admin users & pending registrations
  const [pendingRegs, setPendingRegs] = useState<PendingRegRow[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [linkChoices, setLinkChoices] = useState<Record<number, string>>({});

  const [loadingData, setLoadingData] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const uniqueEquipments = useMemo(() => {
    const map = new Map<string, EquipRow>();
    equipRows.forEach((r) => {
      if (!map.has(r.kode_equipment)) {
        map.set(r.kode_equipment, r);
      }
    });
    return Array.from(map.values());
  }, [equipRows]);

  const reassignSubEquipOptions = useMemo(() => {
    if (!reassignEquip || reassignEquip === 'ALL') return [];
    const map = new Map<string, EquipRow>();
    equipRows.forEach((r) => {
      if (r.kode_equipment === reassignEquip && r.kode_sub_equipment && !map.has(r.kode_sub_equipment)) {
        map.set(r.kode_sub_equipment, r);
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      String(a.sub_equipment || '').localeCompare(String(b.sub_equipment || ''))
    );
  }, [equipRows, reassignEquip]);

  const unlinkedMasterList = useMemo(
    () => adminUsers.filter((u) => !u.username || u.status_akun === 'BELUM_DAFTAR'),
    [adminUsers]
  );

  const resetSpkFilters = useCallback((role: string) => {
    setSpkScope('ALL');
    setStatusFilter('ALL');
    setSpkFromDate('');
    setSpkToDate('');
  }, []);

  function openSpkMenu() {
    setActiveSection('spk');
    if (currentUser && !isCmmsAdmin(currentUser.role_akses)) {
      resetSpkFilters(currentUser.role_akses);
    } else {
      setSpkFromDate('');
      setSpkToDate('');
    }
    setTab('SPK');
  }

  const checkAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const d = await res.json();
      setCurrentUser(d.user || null);
      setHasAdmin(Boolean(d.hasAdmin));
      setUnregisteredList(d.unregisteredList || []);
      if (d.user) {
        resetSpkFilters(d.user.role_akses);
        setPmPic(canViewAllCmms(d.user.role_akses) ? 'ALL' : d.user.nama_panggilan);
      } else if (!d.hasAdmin) {
        setAuthMode('REGISTER');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [resetSpkFilters]);

  const loadMaster = useCallback(async (force?: boolean) => {
    const d = await fetchMasterCached<{ teknisi?: { nama_panggilan: string }[]; equipmentSub?: EquipRow[] }>(force === true);
    setTeknisiList(d.teknisi || []);
    setEquipRows(d.equipmentSub || []);
  }, []);

  const loadSpk = useCallback(async () => {
    const seq = ++spkLoadSeqRef.current;
    setLoadingData(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        scope: spkScope,
        page: String(spkPage),
        limit: String(spkPageSize),
      });
      if (spkFromDate) params.set('from', spkFromDate);
      if (spkToDate) params.set('to', spkToDate);
      if (debouncedSpkSearch) params.set('q', debouncedSpkSearch);

      const res = await fetch(`/api/spk?${params.toString()}`, { cache: 'no-store' });
      const d = await res.json();
      if (seq !== spkLoadSeqRef.current) return;
      if (res.ok) {
        const rows = Array.isArray(d.data) ? d.data : [];
        setSpkList(rows);
        setSpkTotal(Number(d.pagination?.total ?? rows.length));
        setSpkTotalPages(Math.max(1, Number(d.pagination?.totalPages ?? 1)));
      }
    } finally {
      if (seq === spkLoadSeqRef.current) setLoadingData(false);
    }
  }, [statusFilter, spkScope, spkFromDate, spkToDate, debouncedSpkSearch, spkPage, spkPageSize]);

  useEffect(() => {
    if (!currentUser) return;
    const abort = new AbortController();
    let retryTimer: number | null = null;
    let lastAutoBadgeAt = 0;
    async function refresh(manual = false) {
      if (!manual) {
        if (document.hidden) return;
        const now = Date.now();
        if (now - lastAutoBadgeAt < 12000) return;
        lastAutoBadgeAt = now;
      }
      if (manual) setBadgeRetrying(true);
      try {
        const res = await fetch('/api/spk/badge', { cache: 'no-store', signal: abort.signal });
        if (!res.ok) {
          if (!abort.signal.aborted) {
            setBadgeStale(true);
            if (retryTimer !== null) window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(() => { void refresh(false); }, 15000);
          }
          return;
        }
        const { badge: next } = (await res.json()) as { badge: DashboardBadge | null };
        if (!abort.signal.aborted) {
          setBadgeStale(false);
          if (next && next.userId === currentUser?.id_teknisi) {
            setBadge(prev => prev?.userId === next.userId && Number(prev.revision) >= Number(next.revision) ? prev : next);
          }
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          setBadgeStale(true);
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => { void refresh(false); }, 15000);
          console.error('Gagal memuat jumlah SPK', error);
        }
      } finally {
        if (manual && !abort.signal.aborted) setBadgeRetrying(false);
      }
    }
    const onManualRefresh = () => { void refresh(true); };
    const onAutoRefresh = () => { void refresh(false); };
    const initTimer = window.setTimeout(onAutoRefresh, 0);
    const interval = window.setInterval(onAutoRefresh, 60000);
    window.addEventListener('suqma:refresh-badge', onManualRefresh);
    window.addEventListener('focus', onAutoRefresh);
    document.addEventListener('visibilitychange', onAutoRefresh);
    return () => {
      abort.abort();
      window.clearTimeout(initTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      clearInterval(interval);
      window.removeEventListener('suqma:refresh-badge', onManualRefresh);
      window.removeEventListener('focus', onAutoRefresh);
      document.removeEventListener('visibilitychange', onAutoRefresh);
    };
  }, [currentUser]);

  const { ask: askPm, modal: pmModal } = usePmDialog();
  const pmLoad = useRef<AbortController | null>(null);
  const pmBusy = useRef(false);
  const [pmSaving, setPmSaving] = useState(false);
  const [pmError, setPmError] = useState('');
  const loadPm = useCallback(async () => {
    pmLoad.current?.abort();
    if (!pmDate) return;
    const controller = new AbortController();
    pmLoad.current = controller;
    setPmError('');
    setLoadingData(true);
    try {
      const params = new URLSearchParams({
        date: pmDate,
        days: String(pmDays),
        pic: pmPic,
        freq: pmFreq,
        page: String(pmPage),
        limit: String(pmPageSize),
      });
      if (debouncedPmSearch) params.set('q', debouncedPmSearch);
      const res = await fetch('/api/pm?' + params, { signal: controller.signal, cache: 'no-store' });
      const d = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || !Array.isArray(d.data)) throw new Error(d.error || 'Gagal memuat jadwal PM.');
      setPmList(d.data);
      setPmTotal(Number(d.pagination?.total ?? d.data.length));
      setPmTotalPages(Math.max(1, Number(d.pagination?.totalPages ?? 1)));
      setPmNearestDate(typeof d.nearestDate === 'string' ? d.nearestDate : null);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPmList([]);
      setPmNearestDate(null);
      setPmError(error instanceof Error ? error.message : 'Gagal memuat jadwal PM.');
    } finally {
      if (!controller.signal.aborted) setLoadingData(false);
    }
  }, [pmDate, pmDays, pmPic, pmFreq, pmPage, pmPageSize, debouncedPmSearch]);

  const latestLoadPm = useRef(loadPm);
  useEffect(() => {
    latestLoadPm.current = loadPm;
    return () => pmLoad.current?.abort();
  }, [loadPm]);

  const loadAdminUsers = useCallback(async () => {
    const res = await fetch('/api/admin/users', { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      const regs: PendingRegRow[] = d.pendingRegistrations || [];
      const users: AdminUserRow[] = d.users || [];
      setPendingRegs(regs);
      setAdminUsers(users);

      const available = users.filter((u) => !u.username || u.status_akun === 'BELUM_DAFTAR');
      setLinkChoices((prev) => {
        const next = { ...prev };
        regs.forEach((r) => {
          if (!next[r.id_reg]) {
            const match = available.find(
              (u) =>
                u.nama_panggilan.toLowerCase() === r.nama_panggilan.toLowerCase() ||
                u.nama_karyawan.toLowerCase() === r.nama_karyawan.toLowerCase()
            );
            next[r.id_reg] = match ? String(match.id_teknisi) : 'NEW';
          }
        });
        return next;
      });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkAuth();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [checkAuth]);

  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setTimeout(() => {
      void loadMaster();
      if (canManageUsers(currentUser.role_akses, currentUser.is_system_admin)) {
        void loadAdminUsers();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, loadMaster, loadAdminUsers]);

  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setTimeout(() => {
      void loadSpk();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, loadSpk]);

  useEffect(() => {
    if (!currentUser || tab !== 'PM') return;
    const timer = window.setTimeout(() => {
      void loadPm();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, tab, loadPm]);

  async function handleExportSpkExcel() {
    setExportingSpk(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        scope: spkScope,
      });
      if (spkFromDate) params.set('from', spkFromDate);
      if (spkToDate) params.set('to', spkToDate);

      const res = await fetch(`/api/spk/export?${params.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Gagal mengunduh file Excel.');
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `SUQMA_Work_Order_SPK.xlsx`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setBanner(`File Excel "${filename}" berhasil diunduh.`);
    } finally {
      setExportingSpk(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthMsg(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: loginUser, password: loginPass }),
    });
    const d = await res.json();
    setAuthBusy(false);

    if (res.ok && d.success) {
      setCurrentUser(d.user);
      resetSpkFilters(d.user.role_akses);
      setPmPic(canViewAllCmms(d.user.role_akses) ? 'ALL' : d.user.nama_panggilan);
      setLoginPass('');
    } else {
      setAuthMsg({ type: 'err', text: d.error || 'Gagal login.' });
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (regPassword !== regConfirm) {
      setAuthMsg({ type: 'err', text: 'Konfirmasi password tidak cocok.' });
      return;
    }

    setAuthBusy(true);
    setAuthMsg(null);

    const mappedJabatan =
      regSeksi === 'Maintenance'
        ? 'Engineer / Staff'
        : ['Manager Maintenance', 'Plant Manager', 'Purchasing', 'Audit / Viewer'].includes(regSeksi)
        ? regSeksi
        : regSeksi === 'Lainnya'
        ? 'Staff'
        : `Teknisi ${regSeksi}`;

    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_teknisi: !hasAdmin ? (regPersonId === 'NEW' ? 'NEW' : Number(regPersonId)) : undefined,
        nama_karyawan: regNamaLengkap,
        nama_panggilan: regNamaPanggilan,
        jabatan_role: mappedJabatan,
        seksi_line: regSeksi,
        username: regUsername,
        password: regPassword,
        setup_pin: regSetupPin,
      }),
    });
    const d = await res.json();
    setAuthBusy(false);

    if (res.ok && d.success) {
      if (d.autoLogin && d.user) {
        setCurrentUser(d.user);
        setHasAdmin(true);
        setSpkScope('ALL');
        setPmPic('ALL');
      } else {
        setAuthMsg({ type: 'ok', text: d.message });
        setRegNamaLengkap('');
        setRegNamaPanggilan('');
        setRegUsername('');
        setRegPassword('');
        setRegConfirm('');
      }
    } else {
      setAuthMsg({ type: 'err', text: d.error || 'Gagal mendaftar.' });
    }
  }

  function handleUniversalQrAction(payload: QrResolvePayload, actionId: string) {
    const d = payload.data || {};
    const emitSparepartDeepLink = (subTab: SparepartSubTab) => {
      const detail = {
        subTab,
        actionId,
        item_id: d.item_id ? String(d.item_id) : undefined,
        location: d.location ? String(d.location) : undefined,
        pp_no: d.pp_no ? String(d.pp_no) : undefined,
        po_no: d.po_no ? String(d.po_no) : undefined,
        kode_equipment: d.kode_equipment ? String(d.kode_equipment) : undefined,
        search: String(
          d.item_id || d.po_no || d.pp_no || d.location || d.kode_equipment || payload.parsed.code || ''
        ),
      };
      setSparepartSubTab(subTab);
      handleSelectSection('sparepart');
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('suqma:sparepart-deeplink', { detail }));
      }, 120);
    };

    if (actionId === 'OPEN_EQUIPMENT' || actionId === 'OPEN_DOCS_EQ') {
      const kode = String(d.kode_equipment || payload.parsed.code || '');
      if (kode) setSelectedEquipmentKode(kode);
      setSelectedEquipmentTab(actionId === 'OPEN_DOCS_EQ' ? 'DOCS' : 'OVERVIEW');
      setSelectedEquipmentTabNonce((n) => n + 1);
      setMesinSubTab('HISTORY');
      handleSelectSection('mesin');
      return;
    }
    if (actionId === 'CREATE_SPK_EQ') {
      const kode = String(d.kode_equipment || payload.parsed.code || '');
      window.location.href = kode ? `/spk?eq=${encodeURIComponent(kode)}` : '/spk';
      return;
    }
    if (actionId === 'OPEN_SPK') {
      const noSpk = String(d.no_spk || payload.parsed.code || '');
      const eq = String(d.equipment || '');
      if (noSpk) void handleOpenSpkByNo(noSpk, eq);
      else handleSelectSection('spk');
      return;
    }
    if (actionId === 'OPEN_PM_EQ' || actionId === 'OPEN_PM_POINT') {
      const query = String(d.kode_task || d.kode_equipment || d.equipment || payload.parsed.code || '').trim();
      if (query) {
        setPmSearch(query);
        setPmPage(1);
      }
      handleSelectSection('pm');
      return;
    }
    if (actionId === 'PART_ISSUE' || actionId === 'PART_RECEIVE') {
      emitSparepartDeepLink('TRANSAKSI');
      return;
    }
    if (actionId === 'PART_OPNAME' || actionId === 'OPEN_OPNAME') {
      if (canAccessSparepartSubTab('OPNAME', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        emitSparepartDeepLink('OPNAME');
      }
      return;
    }
    if (actionId === 'PART_CREATE_PP' || actionId === 'OPEN_PR_DOC') {
      if (canAccessSparepartSubTab('PR', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        emitSparepartDeepLink('PR');
      }
      return;
    }
    if (actionId === 'OPEN_PO_MONITORING') {
      if (canAccessSparepartSubTab('PO', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        emitSparepartDeepLink('PO');
      }
      return;
    }
    if (actionId === 'OPEN_PO_DOC') {
      if (canAccessSparepartSubTab('PO_DOC', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        emitSparepartDeepLink('PO_DOC');
      }
      return;
    }
    emitSparepartDeepLink('KATALOG');
  }
  async function handleOpenNotificationItem(item: NotificationItemDto) {
    setNotifCenterOpen(false);
    // Validasi ketersediaan data di backend untuk mencegah membuka data yang sudah hilang/diproses
    try {
      const qs = new URLSearchParams({ type: item.reference_type, id: item.reference_id });
      const res = await fetch('/api/notifications/resolve-check?' + qs.toString(), { cache: 'no-store' });
      if (res.ok) {
        const chk = await res.json();
        if (chk && chk.exists === false) {
          setBanner(chk.message || 'Data notifikasi sudah tidak tersedia atau telah diproses pengguna lain.');
          notifCenter.refresh();
          return;
        }
      }
    } catch {
      // Lanjutkan navigasi bila check offline
    }

    if (item.reference_type === 'SPK') {
      const noSpk = item.metadata?.no_spk;
      const eq = item.metadata?.equipment || item.equipment || '';
      if (noSpk) {
        void handleOpenSpkByNo(String(noSpk), eq);
        return;
      }
      handleSelectSection('spk');
      return;
    }

    if (item.reference_type === 'PM') {
      if (item.metadata?.pm_date) {
        setPmDate(item.metadata.pm_date);
        setPmPage(1);
      }
      handleSelectSection('pm');
      return;
    }

    if (item.reference_type === 'SHIFT') {
      if (item.metadata?.shift_week) {
        setShiftRequest({ week: item.metadata.shift_week });
      }
      handleSelectSection('shift');
      return;
    }

    if (item.reference_type === 'PP') {
      const targetTab: SparepartSubTab = item.event_type === 'PP_APPROVED' && normalizeRole(currentUser?.role_akses) === 'PURCHASING' ? 'PO' : 'PR';
      if (canAccessSparepartSubTab(targetTab, currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        setSparepartSubTab(targetTab);
        handleSelectSection('sparepart');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('suqma:sparepart-deeplink', { detail: { tab: targetTab, query: item.metadata?.pp_no || item.reference_id } }));
        }, 120);
      }
      return;
    }

    if (item.reference_type === 'PO') {
      if (canAccessSparepartSubTab('PO', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        setSparepartSubTab('PO');
        handleSelectSection('sparepart');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('suqma:sparepart-deeplink', { detail: { tab: 'PO', query: item.metadata?.po_no || item.metadata?.pp_no || '' } }));
        }, 120);
      }
      return;
    }

    if (item.reference_type === 'OPNAME') {
      if (canAccessSparepartSubTab('OPNAME', currentUser?.role_akses, Boolean(currentUser?.is_system_admin))) {
        setSparepartSubTab('OPNAME');
        handleSelectSection('sparepart');
      }
      return;
    }

    if (item.reference_type === 'PART') {
      setSparepartSubTab('KATALOG');
      handleSelectSection('sparepart');
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('suqma:sparepart-deeplink', { detail: { tab: 'KATALOG', query: item.metadata?.item_id || item.reference_id } }));
      }, 120);
    }
  }

  function handleOpenAssignPicFromNotif(item: NotificationItemDto) {
    const idSpk = item.metadata?.id_spk ?? Number(item.reference_id);
    const noSpk = item.metadata?.no_spk ?? 0;
    if (!Number.isSafeInteger(idSpk) || idSpk <= 0) {
      void handleOpenNotificationItem(item);
      return;
    }
    setAssignPicTarget({
      id_spk: idSpk,
      no_spk: noSpk,
      equipment: item.metadata?.equipment || item.equipment || 'Mesin',
      sub_equipment: item.metadata?.sub_equipment,
      masalah: item.metadata?.masalah || item.body,
      kondisi: item.metadata?.kondisi || item.status_badge || undefined,
      version: item.metadata?.spk_version,
      teknisi: item.metadata?.teknisi ?? null,
    });
  }
  function handleSelectSection(section: NavSectionKey, subTab?: AnalisisSubTab) {
    if (section !== 'shift') setShiftRequest(null);
    setActiveSection(section);
    if (section === 'analisis') {
      if (subTab) setAnalisisSubTab(subTab);
      setTab('AVAILABILITY');
    } else if (section === 'spk') {
      setTab('SPK');
      void loadSpk();
    } else if (section === 'pm') {
      setTab('PM');
      void loadPm();
    } else if (section === 'pengaturan') {
      if (canManageUsers(currentUser?.role_akses, currentUser?.is_system_admin)) {
        setTab('USERS');
        void loadAdminUsers();
      }
    }
  }

  async function handleOpenSpkByNo(ticketNo: string, machineName: string) {
    const cleanNo = String(ticketNo || '').trim().replace(/^#?(?:SPK-)?/i, '');
    const num = Number(cleanNo);
    if (!cleanNo || !Number.isSafeInteger(num) || num <= 0) {
      setBanner(`Nomor SPK "${ticketNo}" tidak valid.`);
      return;
    }
    const localMatch = spkList.find((s) => Number(s.no_spk) === num);
    if (localMatch) {
      setActiveSection('spk');
      setTab('SPK');
      openEditSpk(localMatch);
      return;
    }
    try {
      const lookupScope = canViewAllCmms(currentUser?.role_akses) ? 'ALL' : 'ACCESSIBLE';
      const res = await fetch(`/api/spk?no_spk=${encodeURIComponent(String(num))}&scope=${lookupScope}`, { cache: 'no-store' });
      if (!res.ok) {
        setBanner(`Gagal memuat SPK #${num}. Silakan coba kembali.`);
        return;
      }
      const json = (await res.json()) as { data?: SpkItem[]; lookup?: { status?: string } };
      const found = (json.data || []).find((s: SpkItem) => Number(s.no_spk) === num);
      if (found) {
        setActiveSection('spk');
        setTab('SPK');
        openEditSpk(found);
        return;
      }
      if (json.lookup?.status === 'RESTRICTED') {
        setActiveSection('spk');
        setTab('SPK');
        setBanner(`Akses terbatas: SPK #${num}${machineName ? ` (${machineName})` : ''} berada di luar cakupan akses akun Anda.`);
        return;
      }
      setBanner(`SPK #${num}${machineName ? ` (${machineName})` : ''} tidak ditemukan di sistem.`);
    } catch {
      setBanner(`Koneksi bermasalah saat mencari SPK #${num}. Silakan coba kembali.`);
    }
  }

  async function handleLogout() {
    try {
      await clearSpkDevice();
    } catch {
      // Abaikan error bridge perangkat saat logout
    }
    setBadge(null);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      invalidateMasterCache();
      setCurrentUser(null);
      setTab('SPK');
      setAuthMode('LOGIN');
      setAuthMsg(null);
      checkAuth();
    }
  }

  function openAssignSpk(item: SpkItem) {
    const existing = item.teknisi
      ? item.teknisi
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
      : [];
    setAssigningSpk(item);
    setAssignTeknisiList(existing);
  }

  function toggleAssignTeknisi(nama: string) {
    setAssignTeknisiList((prev) =>
      prev.includes(nama) ? prev.filter((item) => item !== nama) : [...prev, nama]
    );
  }

  async function saveAssignSpk(e: React.FormEvent) {
    e.preventDefault();
    if (!assigningSpk) return;
    setAssignBusy(true);
    try {
      const res = await fetch(`/api/spk/${assigningSpk.id_spk}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action_mode: 'ASSIGN',
          teknisi_list: assignTeknisiList,
          version: assigningSpk.version,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        alert(d.error || 'Gagal menyimpan penugasan teknisi.');
        if (res.status === 409) {
          setAssigningSpk(null);
          loadSpk();
        }
        return;
      }
      setBanner(d.message || `Penugasan SPK #${assigningSpk.no_spk} diperbarui.`);
      setAssigningSpk(null);
      loadSpk();
      fetch('/api/spk/badge', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((bd) => {
          if (bd && 'badge' in bd) setBadge(bd.badge || null);
        })
        .catch(() => {});
    } finally {
      setAssignBusy(false);
    }
  }

  async function confirmDeleteSpk() {
    if (!deletingSpk) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/spk/${deletingSpk.id_spk}`, {
        method: 'DELETE',
      });
      const d = await res.json();
      if (!res.ok) {
        alert(d.error || 'Gagal menghapus SPK.');
        return;
      }
      setBanner(d.message || `SPK #${deletingSpk.no_spk} berhasil dihapus.`);
      setDeletingSpk(null);
      loadSpk();
      window.dispatchEvent(new Event('suqma:refresh-badge'));
    } finally {
      setDeleteBusy(false);
    }
  }

  function openEditSpk(item: SpkItem) {
    setStopWib(item.stop_at ? wibInput(item.stop_at) : '');
    setReadyWib(item.ready_at ? wibInput(item.ready_at) : '');
    setCorrectTimes(false);
    setReason('');
    setEventWib(String(item.tanggal).slice(0,10) + 'T' + String(item.jam_kejadian || '').slice(0,5));
    const existingTeknisi = item.teknisi
      ? item.teknisi
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
      : currentUser
      ? [currentUser.nama_panggilan]
      : [];
    setEditingSpk(item);
    setFormTeknisiList(existingTeknisi);
    setFormStatus(item.status);
    setFormAction(item.action || '');
    setFormFailureCategory(item.failure_category || '');
    setFormRootCause(item.root_cause || '');
    setFormPart(item.sparepart_dipakai || '');
    setFormStart(item.start_perbaikan ? wibInput(item.start_perbaikan) : '');
    setFormEnd(item.selesai_perbaikan ? wibInput(item.selesai_perbaikan) : '');
  }

  function toggleTeknisi(nama: string) {
    setFormTeknisiList((prev) =>
      prev.includes(nama) ? prev.filter((item) => item !== nama) : [...prev, nama]
    );
  }

  async function saveSpkUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSpk) return;
    if (formTeknisiList.length === 0) {
      alert('Pilih minimal 1 teknisi pelaksana.');
      return;
    }

    const res = await fetch(`/api/spk/${editingSpk.id_spk}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teknisi: formTeknisiList.join(', '),
        status: formStatus,
        action: formAction,
        failure_category: formFailureCategory.trim() || null,
        root_cause: formRootCause.trim() || null,
        sparepart_dipakai: formPart,
        version: editingSpk.version,
        alasan_koreksi: correctTimes ? reason : undefined,
        koreksi: correctTimes,
        kejadian_wib: correctTimes && eventWib !== String(editingSpk.tanggal).slice(0,10) + 'T' + String(editingSpk.jam_kejadian).slice(0,5) ? eventWib : undefined,
        ...Object.fromEntries(([
          ['stop_at', stopWib], ['ready_at', readyWib], ['start_perbaikan', formStart], ['selesai_perbaikan', formEnd],
        ] as const).filter(([key, value]) => value !== (editingSpk[key] ? wibInput(editingSpk[key]!) : '') && (correctTimes || !editingSpk[key]))),
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(`SPK #${editingSpk.no_spk} berhasil diperbarui (${formStatus}).`);
      setEditingSpk(null);
      loadSpk();
    } else {
      alert(d.error || 'Gagal update SPK');
    }
  }

  async function runPmAction(action: () => Promise<void>) {
    if (pmBusy.current) return;
    pmBusy.current = true;
    setPmSaving(true);
    try {
      await action();
    } catch {
      setBanner('Koneksi terputus. Periksa hasil dan daftar SPK sebelum mencoba kembali.');
    } finally {
      setReassignBusy(false);
      setPmSaving(false);
      pmBusy.current = false;
    }
  }

  async function handlePmCheck(item: PmItem, hasil: 'OK' | 'NG') {
    if (item.measurement_config_failed) {
      setBanner(
        item.measurement_config_error ||
          'Konfigurasi titik pengukuran wajib gagal dimuat. Muat ulang jadwal PM sebelum menyimpan.'
      );
      return;
    }
    const dayInfo = getPmDayInfo(item.date, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date()));
    if (dayInfo.isUpcoming) {
      const lanjutAwal = await askPm({
        title: 'Kerjakan lebih awal?', action: 'Lanjutkan',
        description: item.kode_task + ' dijadwalkan ' + dayInfo.formattedDate + '. Hasil akan dicatat sekarang.',
      });
      if (!lanjutAwal) return;
    }
    let finalHasil: 'OK' | 'NG' = hasil;
    let numericVal: number | undefined = undefined;
    let measurementsPayload: Array<{ point_key: string; nilai_aktual: number | null; is_na: boolean; na_reason: string | null }> | undefined = undefined;
    const pointDefs = Array.isArray(item.measurement_points) ? item.measurement_points : [];

    if (pointDefs.length > 0) {
      const taskDrafts = pmMeasurementDrafts[String(item.id_jadwal)] || {};
      const list: Array<{ point_key: string; nilai_aktual: number | null; is_na: boolean; na_reason: string | null }> = [];
      for (const pt of pointDefs) {
        const d = taskDrafts[pt.point_key] || { value: '', is_na: false, na_reason: '' };
        if (d.is_na) {
          if (!pt.allow_na) {
            setBanner('Titik ukur "' + pt.point_label + '" wajib diisi angka (tidak boleh N/A).');
            return;
          }
          if (!d.na_reason.trim()) {
            setBanner('Isi alasan N/A untuk titik ukur "' + pt.point_label + '" sebelum menyimpan.');
            return;
          }
          list.push({ point_key: pt.point_key, nilai_aktual: null, is_na: true, na_reason: d.na_reason.trim() });
          continue;
        }
        const rawVal = d.value.trim();
        if (rawVal === '') {
          if (pt.is_required) {
            setBanner('Isi dulu angka untuk "' + pt.point_label + '" (' + pt.unit + ') atau tandai N/A beserta alasannya.');
            return;
          }
          continue;
        }
        const parsed = Number(rawVal.replace(',', '.'));
        if (!Number.isFinite(parsed)) {
          setBanner('Nilai untuk "' + pt.point_label + '" harus berupa angka valid.');
          return;
        }
        const ptEval = evaluatePdmValue(parsed, {
          aturan_eval: pt.aturan_eval,
          batas_min: pt.batas_min,
          batas_warning: pt.batas_warning,
          batas_max: pt.batas_max,
          satuan_ukur: pt.unit,
        });
        if (ptEval === 'NG' && hasil === 'OK') {
          finalHasil = 'NG';
        }
        list.push({ point_key: pt.point_key, nilai_aktual: parsed, is_na: false, na_reason: null });
      }
      measurementsPayload = list;
    } else if (item.is_predictive) {
      const rawVal = (pmNumericValues[String(item.id_jadwal)] ?? '').trim();
      const parsed = rawVal !== '' ? Number(rawVal.replace(',', '.')) : NaN;
      if (!Number.isFinite(parsed)) {
        setBanner(
          'Isi dulu Nilai Ukur Aktual (' + (item.parameter_ukur || 'Angka') + (item.satuan_ukur ? ' dalam ' + item.satuan_ukur : '') + ') pada kotak input sebelum menyimpan.'
        );
        return;
      }
      numericVal = parsed;
      const autoEval = evaluatePdmValue(parsed, item);
      if (autoEval === 'NG' && hasil === 'OK') {
        // The finding form below confirms escalation before submitting.
        finalHasil = 'NG';
      }
    }

    const finding = finalHasil === 'NG' ? await askPm({
      title: 'Temuan NG · ' + item.equipment,
      description: item.kode_task + (hasil === 'OK' ? ' · Nilai di luar batas. Hasil akan disimpan sebagai NG.' : ''),
      action: 'Simpan NG', kind: 'finding',
    }) : null;
    if (finalHasil === 'NG' && !finding) return;
    const catatan = finding?.comment ?? 'Normal / OK';
    const buatSpk = finding?.escalate ?? false;

    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_jadwal: item.id_jadwal,
        hasil: finalHasil,
        comment: catatan,
        create_spk_ng: buatSpk,
        ...(numericVal !== undefined ? { nilai_aktual: numericVal } : {}),
        ...(measurementsPayload !== undefined ? { measurements: measurementsPayload } : {}),
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setPmNumericValues((prev) => {
        const next = { ...prev };
        delete next[String(item.id_jadwal)];
        return next;
      });
      setPmMeasurementDrafts((prev) => {
        const next = { ...prev };
        delete next[String(item.id_jadwal)];
        return next;
      });
      const evalInfo = d.evalStatus ? ' [' + formatEvalLabel(d.evalStatus) + ']' : '';
      setBanner(
        d.escalatedNoSpk
          ? 'PM ' + item.kode_task + ' ditandai NG - Escalated' + evalInfo + ' & SPK #' + d.escalatedNoSpk + ' otomatis terbit!'
          : finalHasil === 'NG'
            ? 'PM ' + item.kode_task + ' ditandai NG - Pending (Menunggu Tindak Lanjut)' + evalInfo + '.'
            : 'Checklist ' + item.kode_task + ' disimpan (' + finalHasil + evalInfo + ').'
      );
      await latestLoadPm.current();
      if (d.escalatedNoSpk) loadSpk();
    } else {
      setBanner(d.error || 'Gagal menyimpan checklist PM');
    }
  }

  async function handleReassignSinglePm(item: PmItem) {
    const answer = await askPm({
      title: 'Ganti PIC', description: item.equipment + ' · ' + item.kode_task, action: 'Simpan',
      kind: 'pic', current: item.responsible_party || '',
      people: teknisiList.map(t => t.nama_panggilan),
    });
    const targetPic = answer?.comment;
    if (!targetPic || targetPic === item.responsible_party) return;

    const valid = teknisiList.find((t) => t.nama_panggilan.toLowerCase() === targetPic.trim().toLowerCase());
    if (!valid) {
      alert('Nama teknisi tidak cocok dengan daftar master_teknisi.');
      return;
    }

    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'REASSIGN_SINGLE',
        id_jadwal: item.id_jadwal,
        new_pic: valid.nama_panggilan,
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(d.message);
      loadPm();
    } else {
      setBanner(d.error || 'Gagal mengubah PIC');
    }
  }

  async function handleReassignEquipmentPm(e: React.FormEvent) {
    e.preventDefault();
    if (!reassignEquip || !reassignPic) return;
    if (reassignEquip === 'ALL' && reassignFreq === 'ALL') {
      setBanner('Pilih minimal Equipment tertentu atau Frekuensi spesifik agar tidak mengubah seluruh jadwal pabrik sekaligus.');
      return;
    }

    const eqObj = uniqueEquipments.find((eq) => eq.kode_equipment === reassignEquip);
    const subObj = reassignSubEquipOptions.find((s) => s.kode_sub_equipment === reassignSubEquip);
    const eqLabel = reassignEquip === 'ALL' ? 'Semua Equipment' : eqObj ? `[${eqObj.kode_equipment}] ${eqObj.equipment}` : reassignEquip;
    const subLabel = reassignSubEquip === 'ALL' ? 'Semua Sub-Equipment' : subObj ? subObj.sub_equipment : reassignSubEquip;
    const freqLabel =
      reassignFreq === 'ALL'
        ? 'Semua Frekuensi'
        : reassignFreq === 'NON_HARIAN'
          ? 'Non-Harian (Mingguan s/d 2 Tahunan)'
          : reassignFreq;

    if (!(await askPm({
      title: 'Ubah alokasi PIC PM?',
      action: 'Ubah PIC',
      description:
        'Master Task List & seluruh jadwal Open untuk ' +
        eqLabel + ' · ' + subLabel + ' · ' + freqLabel +
        ' akan dialihkan ke ' + reassignPic + '.',
    }))) return;

    setReassignBusy(true);
    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'REASSIGN_EQUIPMENT',
        kode_equipment: reassignEquip,
        kode_sub_equipment: reassignEquip === 'ALL' ? 'ALL' : reassignSubEquip,
        frequency: reassignFreq,
        new_pic: reassignPic,
      }),
    });
    const d = await res.json();
    setReassignBusy(false);

    if (res.ok && d.success) {
      setBanner(d.message);
      loadPm();
    } else {
      setBanner(d.error || 'Gagal memperbarui PIC PM');
    }
  }

  async function triggerGeneratePmH3() {
    const res = await fetch(`/api/cron/generate-pm-spk?date=${pmDate}`);
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(`Generator PM H-3 selesai: ${d.spk_pm_terbit} paket SPK PM diterbitkan untuk jadwal ${pmDate}.`);
      loadSpk();
    } else {
      setBanner(d.error || d.message || 'Gagal generate SPK PM');
    }
  }

  async function handleApproveReg(reg: PendingRegRow, role: UserRole) {
    const linkTarget = linkChoices[reg.id_reg] || 'NEW';
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'APPROVE_REG',
        id_reg: reg.id_reg,
        link_teknisi_id: linkTarget,
        role_akses: role,
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(d.message);
      loadAdminUsers();
      loadMaster();
    } else {
      alert(d.error || 'Gagal menyetujui akun.');
    }
  }

  async function handleRejectReg(reg: PendingRegRow) {
    if (!confirm(`Tolak dan hapus pengajuan akun "${reg.username}" (${reg.nama_karyawan})?`)) return;
    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REJECT_REG', id_reg: reg.id_reg }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(d.message);
      loadAdminUsers();
    } else {
      alert(d.error || 'Gagal menolak pengajuan.');
    }
  }

  async function handleUserAction(
    u: AdminUserRow,
    action: 'DEACTIVATE' | 'ACTIVATE' | 'TOGGLE_ROLE' | 'RESET_PASSWORD',
    role?: UserRole
  ) {
    let newPassword = '';
    if (action === 'RESET_PASSWORD') {
      const input = prompt(`Masukkan password baru untuk ${u.nama_panggilan} (min. 6 karakter):`);
      if (!input) return;
      newPassword = input;
    }

    const res = await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_teknisi: u.id_teknisi,
        action,
        role_akses: role,
        new_password: newPassword,
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(d.message || 'Perubahan akun tersimpan.');
      loadAdminUsers();
      loadMaster();
    } else {
      alert(d.error || 'Gagal memproses akun.');
    }
  }

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 text-sm text-slate-300">
        Memeriksa sesi login...
      </main>
    );
  }

  async function handleRequestPasswordReset(e: React.FormEvent) {
    e.preventDefault();
    setAuthMsg(null);
    if (resetNewPass.length < 6) {
      setAuthMsg({ type: 'err', text: tr('Password baru minimal 6 karakter.', 'New password must be at least 6 characters.') });
      return;
    }
    if (resetNewPass !== resetConfirmPass) {
      setAuthMsg({ type: 'err', text: tr('Konfirmasi password baru tidak sama.', 'New password confirmation does not match.') });
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: resetUser.trim(),
          new_password: resetNewPass,
          confirm_password: resetConfirmPass,
          reason: resetReason.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) {
        setAuthMsg({ type: 'err', text: d.error || tr('Gagal mengirim permintaan reset password.', 'Failed to submit password reset request.') });
      } else {
        setAuthMsg({
          type: 'ok',
          text: tr(
            'Permintaan reset password terkirim! Password baru Anda akan aktif setelah disetujui (Approve) oleh Admin Sistem.',
            'Password reset request submitted! Your new password will activate once approved by System Admin.'
          ),
        });
        setResetNewPass('');
        setResetConfirmPass('');
        setResetReason('');
        setAuthMode('LOGIN');
      }
    } catch {
      setAuthMsg({ type: 'err', text: tr('Gagal terhubung ke server.', 'Failed to connect to server.') });
    } finally {
      setAuthBusy(false);
    }
  }

  if (!currentUser) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 p-4 text-white">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-800 p-6 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-xs ring-1 ring-white/20">
                  <img src="/logo-suqma.png" alt="SUQMA CMMS" className="h-full w-full object-contain" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                    PT Summa Makmur Persada
                  </p>
                  <h1 className="mt-0.5 text-xl font-bold">PORTAL SUQMA CMMS</h1>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-1 text-[11px] font-extrabold text-sky-300 hover:border-sky-400"
            >
              {lang.toUpperCase()}
            </button>
          </div>

          {!hasAdmin ? (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <b>Aktivasi Admin Pertama:</b> Belum ada akun Admin terdaftar. Buat akun Admin pertama di bawah ini
              menggunakan kode verifikasi pabrik.
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('LOGIN');
                  setAuthMsg(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold ${
                  authMode === 'LOGIN' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                MASUK (LOGIN)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('REGISTER');
                  setAuthMsg(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold ${
                  authMode === 'REGISTER' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                DAFTAR AKUN BARU
              </button>
            </div>
          )}

          {authMsg && (
            <div
              className={`mt-4 rounded-lg p-3 text-xs font-medium ${
                authMsg.type === 'ok'
                  ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border border-red-500/40 bg-red-500/15 text-red-200'
              }`}
            >
              {authMsg.text}
            </div>
          )}

          {authMode === 'LOGIN' && hasAdmin ? (
            <form onSubmit={handleLogin} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300">ID Login (Username)</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="Contoh: adhi / hardiyanto"
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-lg bg-sky-600 py-2.5 text-sm font-bold hover:bg-sky-500 disabled:bg-slate-600"
              >
                {authBusy ? tr('MEMPROSES...', 'PROCESSING...') : tr('MASUK DASHBOARD', 'SIGN IN')}
              </button>
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('RESET');
                    setResetUser(loginUser);
                    setAuthMsg(null);
                  }}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300 hover:underline"
                >
                  {tr('Lupa password? Ajukan reset password mandiri', 'Forgot password? Request self-service reset')}
                </button>
              </div>
            </form>
          ) : authMode === 'RESET' && hasAdmin ? (
            <form onSubmit={handleRequestPasswordReset} className="mt-4 space-y-3">
              <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-[11px] text-sky-200">
                {tr(
                  'Buat password baru Anda sendiri di bawah ini. Password dienkripsi otomatis dan akan aktif setelah disetujui (Approve) oleh Admin Sistem.',
                  'Set your own new password below. It is encrypted immediately and activates once approved by a System Admin.'
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  {tr('ID Login (Username) *', 'Login ID (Username) *')}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  placeholder={tr('Masukkan username akun Anda', 'Enter your account username')}
                  value={resetUser}
                  onChange={(e) => setResetUser(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">
                    {tr('Password Baru *', 'New Password *')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder={tr('Min. 6 karakter', 'Min. 6 chars')}
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300">
                    {tr('Konfirmasi Password *', 'Confirm Password *')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder={tr('Ulangi password baru', 'Repeat new password')}
                    value={resetConfirmPass}
                    onChange={(e) => setResetConfirmPass(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  {tr('Catatan untuk Admin (Opsional)', 'Note for Admin (Optional)')}
                </label>
                <input
                  type="text"
                  placeholder={tr('Contoh: Lupa password setelah ganti HP', 'Example: Forgot password after changing phone')}
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-lg bg-sky-600 py-2.5 text-sm font-bold hover:bg-sky-500 disabled:bg-slate-600"
              >
                {authBusy
                  ? tr('MENGIRIM...', 'SUBMITTING...')
                  : tr('KIRIM PERMINTAAN RESET', 'SUBMIT RESET REQUEST')}
              </button>
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('LOGIN');
                    setAuthMsg(null);
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-white"
                >
                  ← {tr('Kembali ke Masuk (Login)', 'Back to Sign In')}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="mt-4 space-y-3">
              {!hasAdmin ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">Pilih Nama Admin *</label>
                    <select
                      required
                      value={regPersonId}
                      onChange={(e) => setRegPersonId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                    >
                      <option value="">-- Pilih Nama Anda --</option>
                      {unregisteredList.map((p) => (
                        <option key={p.id_teknisi} value={String(p.id_teknisi)}>
                          {p.nama_panggilan} — {p.nama_karyawan} ({p.jabatan_role})
                        </option>
                      ))}
                      <option value="NEW">+ Input Nama Admin Baru</option>
                    </select>
                  </div>
                  {regPersonId === 'NEW' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300">Nama Lengkap *</label>
                        <input
                          type="text"
                          required
                          value={regNamaLengkap}
                          onChange={(e) => setRegNamaLengkap(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-300">Nama Panggilan *</label>
                        <input
                          type="text"
                          required
                          value={regNamaPanggilan}
                          onChange={(e) => setRegNamaPanggilan(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2 text-xs text-white"
                        />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">Nama Lengkap *</label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Muhamad Adhiwidoyo"
                      value={regNamaLengkap}
                      onChange={(e) => setRegNamaLengkap(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300">Nama Panggilan *</label>
                      <input
                        type="text"
                        required
                        placeholder="Contoh: Adhi"
                        value={regNamaPanggilan}
                        onChange={(e) => setRegNamaPanggilan(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300">Bagian / Departemen *</label>
                      <select
                        value={regSeksi}
                        onChange={(e) => setRegSeksi(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                      >
                        <optgroup label="Maintenance">
                          <option value="Mekanik">Mekanik</option>
                          <option value="Elektrik">Elektrik</option>
                          <option value="Utility & Power">Utility &amp; Power</option>
                          <option value="Maintenance">Maintenance (Staff / Supervisor)</option>
                          <option value="Manager Maintenance">Manager Maintenance</option>
                        </optgroup>
                        <optgroup label="Purchasing &amp; Manajemen">
                          <option value="Purchasing">Purchasing</option>
                          <option value="Plant Manager">Plant Manager</option>
                          <option value="Audit / Viewer">Auditor / Viewer</option>
                          <option value="Lainnya">Departemen Lainnya</option>
                        </optgroup>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Buat ID Login (Username tanpa spasi) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: adhi / budi01"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Min. 6 karakter"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300">Ulangi Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Ketik ulang"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
              </div>

              {!hasAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-amber-300">
                    Kode Verifikasi Admin Awal *
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="Masukkan PIN verifikasi pabrik"
                    value={regSetupPin}
                    onChange={(e) => setRegSetupPin(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-amber-500/60 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-bold hover:bg-emerald-500 disabled:bg-slate-600"
              >
                {authBusy
                  ? 'MENYIMPAN...'
                  : !hasAdmin
                  ? 'AKTIFKAN AKUN ADMIN PERTAMA'
                  : 'AJUKAN REGISTRASI (PERLU APPROVAL ADMIN)'}
              </button>
            </form>
          )}
        </div>
      </main>
    );
  }

  const userRoleNorm = normalizeRole(currentUser.role_akses);
  const canAssignSpk = isCmmsAdmin(currentUser.role_akses);
  const allowDeleteSpk = canDeleteSpk(currentUser.role_akses, currentUser.is_system_admin);
  const canExecSpk = canExecuteMaintenance(currentUser.role_akses);
  const activeBadge = badge?.userId === currentUser.id_teknisi ? badge : null;
  const spkOpenCount = activeBadge?.open ?? 0;
  const spkPendingCount = activeBadge?.pending ?? 0;
  const spkActionBadge = spkOpenCount + spkPendingCount;
  const spkPendingInfo = spkPendingCount;
  const proc = activeBadge?.procurement;

  const notificationItems: AppNotificationItem[] = [];
  if (spkActionBadge > 0) {
    notificationItems.push({
      id: 'spk-all-open-pending',
      title: 'SPK OPEN & PENDING PART',
      subtitle: `Gabungan ${spkOpenCount} OPEN + ${spkPendingCount} PENDING PART (berlaku untuk semua)`,
      count: spkActionBadge,
      tone: 'danger',
      onClick: () => {
        setSpkFromDate('');
        setSpkToDate('');
        setSpkScope('ALL');
        setStatusFilter('ALL');
        handleSelectSection('spk');
      },
    });
  }

  let sparepartActionBadge = 0;
  if (proc) {
    if (userRoleNorm === 'MGR_MAINTENANCE' || userRoleNorm === 'ADMIN') {
      if (proc.prWaitingMgr > 0) {
        sparepartActionBadge += proc.prWaitingMgr;
        notificationItems.push({
          id: 'pr-wait-mgr',
          title: 'PP menunggu Check Manager',
          subtitle: 'Perlu pemeriksaan sebelum ke Plant Manager',
          count: proc.prWaitingMgr,
          tone: 'info',
          onClick: () => {
            setSparepartSubTab('PR');
            handleSelectSection('sparepart');
          },
        });
      }
      if (proc.opnameDraft > 0) {
        sparepartActionBadge += proc.opnameDraft;
        notificationItems.push({
          id: 'opname-draft-mgr',
          title: 'Draf Stock Opname menunggu posting',
          subtitle: 'Review selisih fisik sebelum penyesuaian stok',
          count: proc.opnameDraft,
          tone: 'warn',
          onClick: () => {
            setSparepartSubTab('OPNAME');
            handleSelectSection('sparepart');
          },
        });
      }
    } else if (userRoleNorm === 'PLANT_MANAGER') {
      if (proc.prWaitingPm > 0) {
        sparepartActionBadge += proc.prWaitingPm;
        notificationItems.push({
          id: 'pr-wait-pm',
          title: 'PP menunggu Approve Plant Manager',
          subtitle: 'Setelah disetujui otomatis masuk antrean Purchasing',
          count: proc.prWaitingPm,
          tone: 'info',
          onClick: () => {
            setSparepartSubTab('PR');
            handleSelectSection('sparepart');
          },
        });
      }
      if (proc.opnameDraft > 0) {
        sparepartActionBadge += proc.opnameDraft;
        notificationItems.push({
          id: 'opname-draft-pm',
          title: 'Draf Stock Opname menunggu posting',
          subtitle: 'Otorisasi penyesuaian saldo stok',
          count: proc.opnameDraft,
          tone: 'warn',
          onClick: () => {
            setSparepartSubTab('OPNAME');
            handleSelectSection('sparepart');
          },
        });
      }
    } else if (userRoleNorm === 'PURCHASING') {
      if (proc.poReady > 0) {
        sparepartActionBadge += proc.poReady;
        notificationItems.push({
          id: 'po-ready',
          title: 'Item PO Siap Dibuat',
          subtitle: 'PP telah disetujui Plant Manager',
          count: proc.poReady,
          tone: 'info',
          onClick: () => {
            setSparepartSubTab('PO');
            handleSelectSection('sparepart');
          },
        });
      }
    } else if (userRoleNorm === 'STAFF_SUPERVISOR' && proc.prRejected > 0) {
      sparepartActionBadge += proc.prRejected;
      notificationItems.push({
        id: 'pr-rejected',
        title: 'PP ditolak / perlu revisi',
        subtitle: 'Cek catatan penolakan pada tab Purchase Request',
        count: proc.prRejected,
        tone: 'warn',
        onClick: () => {
          setSparepartSubTab('PR');
          handleSelectSection('sparepart');
        },
      });
    }
  }

  const sparepartSubBadges: Partial<Record<'KATALOG' | 'TRANSAKSI' | 'PR' | 'PO' | 'PO_DOC' | 'OPNAME', number>> = {};
  if (proc) {
    if (userRoleNorm === 'MGR_MAINTENANCE' || userRoleNorm === 'ADMIN') {
      if (proc.prWaitingMgr > 0) sparepartSubBadges.PR = proc.prWaitingMgr;
      if (proc.opnameDraft > 0) sparepartSubBadges.OPNAME = proc.opnameDraft;
    } else if (userRoleNorm === 'PLANT_MANAGER') {
      if (proc.prWaitingPm > 0) sparepartSubBadges.PR = proc.prWaitingPm;
      if (proc.opnameDraft > 0) sparepartSubBadges.OPNAME = proc.opnameDraft;
    } else if (userRoleNorm === 'PURCHASING') {
      if (proc.poReady > 0) sparepartSubBadges.PO = proc.poReady;
    } else if (userRoleNorm === 'STAFF_SUPERVISOR') {
      if (proc.prRejected > 0) sparepartSubBadges.PR = proc.prRejected;
    }
  }
  const shiftMetrics = activeBadge?.shift;
  function openShiftNotification(week?: string) {
    if (week) setShiftRequest({ week });
    handleSelectSection('shift');
  }
  let shiftActionBadge = 0;
  if (shiftMetrics && userRoleNorm !== 'TEKNISI' && userRoleNorm !== 'PURCHASING' && userRoleNorm !== 'VIEWER') {
    if ((userRoleNorm === 'MGR_MAINTENANCE' || userRoleNorm === 'ADMIN') && shiftMetrics.waitingMgr > 0) {
      shiftActionBadge += shiftMetrics.waitingMgr;
      notificationItems.push({
        id: 'shift-check-mgr',
        title: 'Jadwal shift menunggu pemeriksaan Manager',
        subtitle: 'Perlu diperiksa sebelum diteruskan ke Plant Manager',
        count: shiftMetrics.waitingMgr,
        tone: 'danger',
        onClick: () => openShiftNotification(shiftMetrics.firstWeek.waitingMgr),
      });
    }
    if (userRoleNorm === 'PLANT_MANAGER' && shiftMetrics.waitingPm > 0) {
      shiftActionBadge += shiftMetrics.waitingPm;
      notificationItems.push({
        id: 'shift-approve-pm',
        title: 'Jadwal shift menunggu persetujuan Plant Manager',
        subtitle: 'Perlu persetujuan akhir jadwal mingguan',
        count: shiftMetrics.waitingPm,
        tone: 'danger',
        onClick: () => openShiftNotification(shiftMetrics.firstWeek.waitingPm),
      });
    }
    if (userRoleNorm === 'STAFF_SUPERVISOR') {
      if (shiftMetrics.revision > 0) {
        shiftActionBadge += shiftMetrics.revision;
        notificationItems.push({
          id: 'shift-revision',
          title: 'Jadwal Shift perlu revisi',
          subtitle: 'Periksa perubahan dan ajukan kembali jadwal',
          count: shiftMetrics.revision,
          tone: 'warn',
          onClick: () => openShiftNotification(shiftMetrics.firstWeek.revision),
        });
      }
      if (shiftMetrics.approvedPm > 0) {
        shiftActionBadge += shiftMetrics.approvedPm;
        notificationItems.push({
          id: 'shift-ready-hrd',
          title: 'Jadwal Shift siap diserahkan ke HRD',
          subtitle: 'Sudah disetujui Plant Manager',
          count: shiftMetrics.approvedPm,
          tone: 'info',
          onClick: () => openShiftNotification(shiftMetrics.firstWeek.approvedPm),
        });
      }
    }
  }
  const nativeBadge: SpkBadge | null = activeBadge
    ? {
        userId: activeBadge.userId,
        open: activeBadge.open,
        pending: activeBadge.pending,
        revision: activeBadge.revision,
      }
    : null;
  const openCount = spkList.filter((s) => s.status === 'OPEN').length;
  const progCount = spkList.filter((s) => s.status === 'IN PROGRESS').length;
  const pendingPartCount = spkList.filter((s) => s.status === 'PENDING PART').length;
  const closedCount = spkList.filter((s) => s.status === 'CLOSED').length;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <PmTrendModal kodeTask={trendKodeTask} onClose={() => setTrendKodeTask(null)} />
      <UniversalQrScannerModal
        open={globalQrOpen}
        onClose={() => setGlobalQrOpen(false)}
        onResolvedAction={handleUniversalQrAction}
      />
      <NativePushBridge
        userId={currentUser.id_teknisi}
        badge={nativeBadge}
        onPushOpened={openSpkMenu}
        onPushReceived={(title) => {
          setBanner(title);
          loadSpk();
          window.dispatchEvent(new Event('suqma:refresh-notifications'));
        }}
      />
      <AppShell
        isSystemAdmin={Boolean(currentUser.is_system_admin)}
        notifStale={badgeStale}
        notifRetrying={badgeRetrying}
        onRetryNotifications={() => window.dispatchEvent(new Event('suqma:refresh-badge'))}
        activeSection={activeSection}
        analisisSubTab={analisisSubTab}
        sparepartSubTab={sparepartSubTab}
        mesinSubTab={mesinSubTab}
        onSelectMesinSubTab={(sub) => setMesinSubTab(sub)}
        onOpenQrScanner={() => setGlobalQrOpen(true)}
        onQrAction={handleUniversalQrAction}
        onSelectSparepartSubTab={(sub) => { if (canAccessSparepartSubTab(sub, currentUser.role_akses, Boolean(currentUser.is_system_admin))) setSparepartSubTab(sub); }}
        onSelectSection={handleSelectSection}
        userName={currentUser.nama_panggilan}
        userFullName={currentUser.nama_karyawan || currentUser.nama_panggilan}
        userRole={currentUser.role_akses}
        userAvatarUrl={currentUser.avatar_url}
        badgeCount={spkActionBadge}
        sparepartBadgeCount={sparepartActionBadge}
        shiftBadgeCount={shiftActionBadge}
        sparepartSubBadges={sparepartSubBadges}
        notifications={notificationItems}
        bellUnreadCount={notifCenter.unreadCount}
        notificationCenterOpen={notifCenterOpen}
        onToggleNotificationCenter={(next) => setNotifCenterOpen((prev) => (typeof next === "boolean" ? next : !prev))}
        bellButtonRef={bellButtonRef}
        notificationCenterSlot={
          <>
            <NotificationCenterDrawer
              open={notifCenterOpen}
              onClose={() => setNotifCenterOpen(false)}
              data={notifCenter.data}
              loading={notifCenter.loading}
              refreshing={notifCenter.refreshing}
              error={notifCenter.error}
              stale={notifCenter.stale}
              activeTab={notifCenter.activeTab}
              activeModule={notifCenter.activeModule}
              onChangeTab={notifCenter.setActiveTab}
              onChangeModule={notifCenter.setActiveModule}
              onRefresh={notifCenter.refresh}
              onLoadMore={notifCenter.loadMore}
              onShowAllHistory={notifCenter.showAllHistory}
              onMarkRead={notifCenter.markRead}
              onMarkAllRead={notifCenter.markAllRead}
              onOpenItem={handleOpenNotificationItem}
              onAssignPic={handleOpenAssignPicFromNotif}
              bellReturnFocusRef={bellButtonRef}
            />
            <AssignPicSheet
              open={Boolean(assignPicTarget)}
              spk={assignPicTarget}
              fallbackTechnicians={teknisiList}
              onClose={() => setAssignPicTarget(null)}
              onAssigned={(res) => {
                setAssignPicTarget(null);
                setBanner(res.message);
                void loadSpk();
                notifCenter.refresh();
                window.dispatchEvent(new Event('suqma:refresh-badge'));
              }}
            />
          </>
        }
        notifToast={null}
        onClearNotifToast={() => setBanner(null)}
        onOpenNotifications={openSpkMenu}
        onLogout={handleLogout}
        rightHeaderSlot={
          <div className="hidden md:block">
            <LiveClock />
          </div>
        }
      >
        {banner && (
          <div className="mb-4 flex items-center justify-between rounded-lg bg-emerald-100 px-4 py-2.5 text-sm font-medium text-emerald-900">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="text-xs font-bold">
              Tutup
            </button>
          </div>
        )}

        {activeSection === 'beranda' && (
          <BerandaView
            userName={currentUser.nama_karyawan || currentUser.nama_panggilan}
            userNickname={currentUser.nama_panggilan}
            userRole={currentUser.role_akses}
            isSystemAdmin={Boolean(currentUser.is_system_admin)}
            onNavigate={handleSelectSection}
            onJumpPmDate={(d) => {
              setPmDate(d);
              handleSelectSection('pm');
            }}
            onNavigateSparepart={(sub) => {
              if (canAccessSparepartSubTab(sub, currentUser.role_akses, Boolean(currentUser.is_system_admin))) {
                setSparepartSubTab(sub);
                handleSelectSection('sparepart');
              }
            }}
            onOpenSpkFilter={(opts) => {
              if (opts.scope) setSpkScope(opts.scope);
              if (opts.status) setStatusFilter(opts.status);
              handleSelectSection('spk');
            }}
            onOpenSpk={handleOpenSpkByNo}
            onOpenQrScanner={() => setGlobalQrOpen(true)}
            procurementCounts={proc || null}
            shiftCounts={shiftMetrics || null}
          />
        )}

        {activeSection === 'analisis' && (
          <AnalisisMaintenance
            subTab={analisisSubTab}
            onChangeSubTab={(sub) => {
              setAnalisisSubTab(sub);
              setActiveSection('analisis');
            }}
            onOpenSpkDetail={handleOpenSpkByNo}
            spkSlot={<AnalisisSpkTab onOpenSpk={handleOpenSpkByNo} />}
            pmSlot={
              <AnalisisPmTab
                isAdmin={isCmmsAdmin(currentUser.role_akses)}
                teknisiList={teknisiList}
                onOpenTrend={(kodeTask) => setTrendKodeTask(kodeTask)}
              />
            }
          />
        )}

        {activeSection === 'shift' && (
          <ShiftScheduleView currentUser={currentUser} notificationRequest={shiftRequest} />
        )}

        {activeSection === 'sparepart' && (
          <SparepartModule
              isSystemAdmin={Boolean(currentUser.is_system_admin)}
            activeTab={sparepartSubTab}
            onChangeTab={(sub) => setSparepartSubTab(sub)}
            userRole={currentUser.role_akses}
            userName={currentUser.nama_karyawan || currentUser.nama_panggilan}
          />
        )}

        {activeSection === 'mesin' && (
          mesinSubTab === 'QR_LABELS' ? (
            <QrLabelManagerView
              userRole={currentUser.role_akses}
              isSystemAdmin={Boolean(currentUser.is_system_admin)}
            />
          ) : mesinSubTab === 'HISTORY' ? (
            <EquipmentDetailTabs
              initialKode={selectedEquipmentKode}
              initialTab={selectedEquipmentTab}
              initialTabNonce={selectedEquipmentTabNonce}
              userRole={currentUser.role_akses}
              isSystemAdmin={Boolean(currentUser.is_system_admin)}
              currentUserNames={[currentUser.nama_panggilan, currentUser.nama_karyawan].filter(Boolean)}
              onOpenSpk={handleOpenSpkByNo}
              onOpenTrend={(kodeTask) => setTrendKodeTask(kodeTask)}
              onOpenQrLabel={() => setMesinSubTab('QR_LABELS')}
              onOpenQrScanner={() => setGlobalQrOpen(true)}
            />
          ) : (
            <DataMesinView onOpenSpk={handleOpenSpkByNo} canEditLifecycle={canAssignSpk} />
          )
        )}

        {activeSection === 'master' && (
          <MasterDataView
            isSystemAdmin={canManageUsers(currentUser.role_akses, currentUser.is_system_admin)}
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            canEditPartCategories={canEditMasterPart(currentUser.role_akses, currentUser.is_system_admin)}
            canAddPartSubCategories={canRegisterMasterPart(currentUser.role_akses, currentUser.is_system_admin)}
            canAddPersonnel={canManageUsers(currentUser.role_akses, currentUser.is_system_admin)}
            onPersonnelAdded={() => {
              invalidateMasterCache();
              loadMaster(true);
              loadAdminUsers();
            }}
            onOpenSettings={() => handleSelectSection('pengaturan')}
          />
        )}

        {activeSection === 'laporan' && (
          <LaporanView
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            teknisiList={teknisiList}
            onOpenSpk={handleOpenSpkByNo}
            onOpenTrend={(kodeTask) => setTrendKodeTask(kodeTask)}
            currentUserName={currentUser.nama_karyawan || currentUser.nama_panggilan}
          />
        )}
        {activeSection === 'spk' && (
          <SpkWorkspaceView
            spkList={spkList}
            loading={loadingData}
            spkScope={spkScope}
            onChangeScope={(sc) => {
              setSpkScope(sc);
              setSpkPage(1);
            }}
            statusFilter={statusFilter}
            onChangeStatusFilter={(st) => {
              setStatusFilter(st);
              setSpkPage(1);
            }}
            fromDate={spkFromDate}
            toDate={spkToDate}
            onChangeFromDate={(d) => {
              setSpkFromDate(d);
              setSpkPage(1);
            }}
            onChangeToDate={(d) => {
              setSpkToDate(d);
              setSpkPage(1);
            }}
            serverSearch={spkSearch}
            onChangeServerSearch={(q) => {
              setSpkSearch(q);
              setSpkPage(1);
            }}
            serverPage={spkPage}
            serverTotalPages={spkTotalPages}
            serverTotalRows={spkTotal}
            serverPageSize={spkPageSize}
            onChangeServerPage={setSpkPage}
            onChangeServerPageSize={(sz) => {
              setSpkPageSize(sz);
              setSpkPage(1);
            }}
            exporting={exportingSpk}
            onExportExcel={handleExportSpkExcel}
            userNickname={currentUser.nama_panggilan}
            canAssignSpk={canAssignSpk}
            canExecSpk={canExecSpk}
            allowDeleteSpk={allowDeleteSpk}
            onAssignSpk={openAssignSpk}
            onEditSpk={openEditSpk}
            onDeleteSpk={(s) => setDeletingSpk(s)}
            onOpenPurchasingTab={(sub) => {
              setSparepartSubTab(sub);
              handleSelectSection('sparepart');
            }}
            spkNow={spkNow}
            formatWib={labelWib}
            getSpanMinutes={spanMinutes}
            getTimeWarnings={spkTimeWarnings}
            getDowntimeMinutes={downtimeMinutes}
            totalCounts={{
              open: openCount,
              inProgress: progCount,
              pendingPart: pendingPartCount,
              closed: closedCount,
            }}
          />
        )}
        {activeSection === 'pm' && (
          <>
          {pmModal}
          {pmError && <div role="alert" className="p-3 text-red-600">{pmError} <button type="button" onClick={() => void loadPm()}>Coba lagi</button></div>}
          <PmWorkspaceView
            saving={pmSaving}
            pmDate={pmDate}
            onChangeDate={(d) => { setPmDate(d); setPmPage(1); }}
            pmPic={pmPic}
            onChangePic={(p) => { setPmPic(p); setPmPage(1); }}
            pmFreq={pmFreq}
            onChangeFreq={(f) => { setPmFreq(f); setPmPage(1); }}
            pmList={pmList}
            pmPage={pmPage}
            pmTotalPages={pmTotalPages}
            pmTotal={pmTotal}
            pmPageSize={pmPageSize}
            onChangePage={setPmPage}
            onChangePageSize={(sz) => { setPmPageSize(sz); setPmPage(1); }}
            serverSearch={pmSearch}
            onChangeServerSearch={(q) => { setPmSearch(q); setPmPage(1); }}
            nearestDate={pmNearestDate}
            loading={loadingData}
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            canExecute={canExecSpk}
            userNickname={currentUser.nama_panggilan}
            teknisiList={teknisiList}
            onCheckPm={(item, hasil) => runPmAction(() => handlePmCheck(item, hasil))}
            onReassignSingle={item => runPmAction(() => handleReassignSinglePm(item))}
            onGeneratePmH3={() => runPmAction(async () => {
              if (await askPm({title:'Generate PM H-3?',description:'Terbitkan paket SPK PM untuk tanggal ' + pmDate + '?',action:'Terbitkan'})) await triggerGeneratePmH3();
            })}
            getConditionVisual={getMachineConditionVisual}
            getDayInfo={getPmDayInfo}
            renderPredictive={(pm) => (
              <div className="mt-1.5 space-y-2">
                <PmNumericInput
                  task={pm}
                  readOnly={String(pm.status || '').toLowerCase() !== 'open'}
                  value={pmNumericValues[String(pm.id_jadwal)] ?? ''}
                  onChange={(val) =>
                    setPmNumericValues((prev) => ({ ...prev, [String(pm.id_jadwal)]: val }))
                  }
                  drafts={pmMeasurementDrafts[String(pm.id_jadwal)]}
                  onChangeDrafts={(nextDrafts) =>
                    setPmMeasurementDrafts((prev) => ({ ...prev, [String(pm.id_jadwal)]: nextDrafts }))
                  }
                />
                <div>
                  <button
                    type="button"
                    onClick={() => setTrendKodeTask(pm.kode_task)}
                    className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                  >
                    Lihat Tren
                  </button>
                </div>
              </div>
            )}
            adminToolsSlot={
              isCmmsAdmin(currentUser.role_akses) ? (
                <>
                  <form
                    onSubmit={e => { e.preventDefault(); void runPmAction(() => handleReassignEquipmentPm(e)); }}
                    className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5"
                  >
                    <p className="text-xs font-bold text-indigo-900">
                      Update Alokasi PIC PM (Equipment, Sub-Equipment &amp; Frekuensi — Berlaku ke Master Task List &amp; Jadwal Open)
                    </p>
                    <div className="mt-2 grid grid-cols-1 items-end gap-2 sm:grid-cols-2 lg:grid-cols-12">
                      <div className="lg:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600">Equipment (Mesin)</label>
                        <select
                          required
                          value={reassignEquip}
                          onChange={(e) => {
                            setReassignEquip(e.target.value);
                            setReassignSubEquip('ALL');
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                        >
                          <option value="">-- Pilih Equipment --</option>
                          <option value="ALL">Semua Equipment (Filter Frekuensi)</option>
                          {uniqueEquipments.map((eq) => (
                            <option key={eq.kode_equipment} value={eq.kode_equipment}>
                              [{eq.kode_equipment}] {eq.equipment}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="lg:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600">Sub-Equipment</label>
                        <select
                          disabled={!reassignEquip || reassignEquip === 'ALL'}
                          value={reassignSubEquip}
                          onChange={(e) => setReassignSubEquip(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                        >
                          <option value="ALL">
                            {!reassignEquip || reassignEquip === 'ALL' ? 'Semua Sub-Equipment' : `Semua Sub-Equipment (${reassignSubEquipOptions.length})`}
                          </option>
                          {reassignSubEquipOptions.map((sub) => (
                            <option key={sub.kode_sub_equipment} value={sub.kode_sub_equipment}>
                              {sub.sub_equipment}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600">Frekuensi</label>
                        <select
                          value={reassignFreq}
                          onChange={(e) => setReassignFreq(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                        >
                          <option value="ALL">Semua Frekuensi</option>
                          <option value="Harian">Harian</option>
                          <option value="NON_HARIAN">Non-Harian</option>
                          <option value="Mingguan">Mingguan</option>
                          <option value="Bulanan">Bulanan</option>
                          <option value="3 Bulanan">3 Bulanan</option>
                          <option value="Semester">Semester</option>
                          <option value="Tahunan">Tahunan</option>
                          <option value="2 Tahunan">2 Tahunan</option>
                        </select>
                      </div>
                      <div className="lg:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600">Teknisi PIC Baru</label>
                        <select
                          required
                          value={reassignPic}
                          onChange={(e) => setReassignPic(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                        >
                          <option value="">-- Pilih Teknisi --</option>
                          {teknisiList.map((t) => (
                            <option key={t.nama_panggilan} value={t.nama_panggilan}>
                              {t.nama_panggilan}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="lg:col-span-2">
                        <button
                          type="submit"
                          disabled={reassignBusy}
                          className="w-full rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:bg-slate-400"
                        >
                          {reassignBusy ? 'Memproses...' : 'Update PIC PM'}
                        </button>
                      </div>
                    </div>
                  </form>

                  <PmExcelImporter
                    onImported={(firstDate) => {
                      if (firstDate && firstDate !== pmDate) setPmDate(firstDate);
                      else void loadPm();
                    }}
                    onBanner={(msg) => setBanner(msg)}
                  />
                </>
              ) : undefined
            }
          />
          </>
        )}

        {activeSection === 'pengaturan' && (
          <PengaturanView
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            userName={currentUser.nama_karyawan || currentUser.nama_panggilan}
            userRole={currentUser.role_akses}
            userAvatarUrl={currentUser.avatar_url}
            onAvatarUpdated={(nextUrl) =>
              setCurrentUser((prev) => (prev ? { ...prev, avatar_url: nextUrl } : prev))
            }
            adminUsersSlot={
              canManageUsers(currentUser.role_akses, currentUser.is_system_admin) ? (
                <AdminUsersPanel
                  currentUserId={currentUser.id_teknisi}
                  onChanged={() => {
                    invalidateMasterCache();
                    void loadMaster(true);
                  }}
                />
              ) : null
            }
          />
        )}
      </AppShell>

      <SpkAssignModal
        open={Boolean(assigningSpk)}
        spk={assigningSpk}
        fallbackTeknisiList={teknisiList}
        selectedNames={assignTeknisiList}
        busy={assignBusy}
        onToggleName={toggleAssignTeknisi}
        onClose={() => setAssigningSpk(null)}
        onSubmit={saveAssignSpk}
      />

      {deletingSpk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6M14 11v6" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Hapus SPK #{deletingSpk.no_spk}?
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Data SPK akan dihapus permanen. Gunakan untuk menghapus laporan duplikat atau salah kirim.
                </p>
              </div>
            </div>

            <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <p className="font-bold text-slate-900">
                {deletingSpk.equipment} → {deletingSpk.sub_equipment}
              </p>
              <p>
                Pelapor: <strong>{deletingSpk.requester}</strong> ({deletingSpk.departemen} • Shift {deletingSpk.shift})
              </p>
              <p>
                Kejadian: {String(deletingSpk.tanggal).slice(0, 10)} {deletingSpk.jam_kejadian} · Status:{' '}
                <strong>{deletingSpk.status}</strong>
              </p>
              <p className="mt-1 rounded bg-white p-2 text-slate-800">{deletingSpk.masalah}</p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeletingSpk(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void confirmDeleteSpk()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleteBusy ? 'Menghapus...' : 'Ya, Hapus SPK'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editingSpk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveSpkUpdate}
            className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
          >
            <h2 className="text-base font-bold">
              Update SPK #{editingSpk.no_spk} — {editingSpk.equipment}
            </h2>

            <div>
              <label className="block text-xs font-semibold">
                Teknisi Pelaksana *{' '}
                <span className="font-normal text-slate-500">
                  ({formTeknisiList.length} dipilih — bisa lebih dari satu)
                </span>
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                {teknisiList.map((t) => {
                  const selected = formTeknisiList.includes(t.nama_panggilan);
                  return (
                    <button
                      key={t.nama_panggilan}
                      type="button"
                      onClick={() => toggleTeknisi(t.nama_panggilan)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        selected
                          ? 'border-sky-700 bg-sky-700 text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {t.nama_panggilan}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold">Status SPK</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value)}
                className="mt-1 w-full rounded-lg border bg-white p-2 text-xs"
              >
                <option value="OPEN">OPEN</option>
                <option value="IN PROGRESS">IN PROGRESS</option>
                <option value="PENDING PART">PENDING PART</option>
                <option value="CLOSED">CLOSED (SELESAI)</option>
              </select>
            </div>

            {isCmmsAdmin(currentUser?.role_akses) && <label className="block text-xs"><input type="checkbox" checked={correctTimes} onChange={e => setCorrectTimes(e.target.checked)} /> Koreksi waktu berdasarkan log shift</label>}
            {correctTimes && <div className="space-y-2"><label className="block text-xs">Kejadian (WIB)<input type="datetime-local" value={eventWib} onChange={e=>setEventWib(e.target.value)} className="block w-full rounded border p-2" /></label><label className="block text-xs">Alasan koreksi dan referensi log shift<input required value={reason} onChange={e=>setReason(e.target.value)} className="block w-full rounded border p-2" /></label></div>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div><label className="block text-xs font-semibold">Mesin stop sejak (WIB)<input type="datetime-local" value={stopWib} disabled={!!editingSpk.stop_at && !correctTimes} onChange={e=>setStopWib(e.target.value)} className="block w-full rounded border p-2" /></label>
                {!editingSpk.stop_at && <button type="button" className="text-xs text-sky-700" onClick={()=>setStopWib(wibInput())}>Isi waktu sekarang</button>}</div>
              <div><label className="block text-xs font-semibold">Mulai perbaikan (WIB)<input type="datetime-local" value={formStart} disabled={!!editingSpk.start_perbaikan && !correctTimes} onChange={e=>setFormStart(e.target.value)} className="block w-full rounded border p-2" /></label>
                {!editingSpk.start_perbaikan && <button type="button" className="text-xs text-sky-700" onClick={()=>setFormStart(wibInput())}>Isi waktu sekarang</button>}</div>
              <div><label className="block text-xs font-semibold">Selesai perbaikan (WIB)<input type="datetime-local" value={formEnd} disabled={!!editingSpk.selesai_perbaikan && !correctTimes} onChange={e=>setFormEnd(e.target.value)} className="block w-full rounded border p-2" /></label>
                {!editingSpk.selesai_perbaikan && <button type="button" className="text-xs text-sky-700" onClick={()=>setFormEnd(wibInput())}>Isi waktu sekarang</button>}</div>
              <div><label className="block text-xs font-semibold">Siap produksi kembali (WIB)<input type="datetime-local" value={readyWib} disabled={!!editingSpk.ready_at && !correctTimes} onChange={e=>setReadyWib(e.target.value)} className="block w-full rounded border p-2" /></label>
                {!editingSpk.ready_at && <button type="button" className="text-xs text-sky-700" onClick={()=>setReadyWib(wibInput())}>Isi waktu sekarang</button>}</div>
            </div>
            <div>
              <label className="block text-xs font-semibold">Tindakan Perbaikan &amp; Akar Masalah *</label>
              <textarea
                required
                rows={3}
                value={formAction}
                onChange={(e) => setFormAction(e.target.value)}
                className="mt-1 w-full rounded-lg border p-2 text-xs"
              />
            </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold">Kategori Kegagalan (Opsional)</label>
                  <select
                    value={formFailureCategory}
                    onChange={(e) => setFormFailureCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border bg-white p-2 text-xs"
                  >
                    <option value="">-- Pilih Kategori (Opsional) --</option>
                    <option value="Mechanical / Bearing / Wear">Mechanical / Bearing / Wear</option>
                    <option value="Electrical / Panel / Sensor">Electrical / Panel / Sensor</option>
                    <option value="Control / PLC / HMI / Drive">Control / PLC / HMI / Drive</option>
                    <option value="Pneumatic / Hydraulic">Pneumatic / Hydraulic</option>
                    <option value="Heating / Cooling / Temperature">Heating / Cooling / Temperature</option>
                    <option value="Lubrication / Leakage">Lubrication / Leakage</option>
                    <option value="Alignment / Calibration / Tension">Alignment / Calibration / Tension</option>
                    <option value="Utility / Power Supply">Utility / Power Supply</option>
                    <option value="Operator / Process Setup">Operator / Process Setup</option>
                    <option value="Lainnya">Lainnya</option>
                    {formFailureCategory &&
                      ![
                        'Mechanical / Bearing / Wear',
                        'Electrical / Panel / Sensor',
                        'Control / PLC / HMI / Drive',
                        'Pneumatic / Hydraulic',
                        'Heating / Cooling / Temperature',
                        'Lubrication / Leakage',
                        'Alignment / Calibration / Tension',
                        'Utility / Power Supply',
                        'Operator / Process Setup',
                        'Lainnya',
                      ].includes(formFailureCategory) && (
                        <option value={formFailureCategory}>{formFailureCategory}</option>
                      )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold">Root Cause Terstruktur (Opsional)</label>
                  <input
                    type="text"
                    value={formRootCause}
                    onChange={(e) => setFormRootCause(e.target.value)}
                    placeholder="Contoh: Bearing aus karena pelumasan kurang"
                    className="mt-1 w-full rounded-lg border p-2 text-xs"
                  />
                </div>
              </div>

            <div>
              <label className="block text-xs font-semibold">Sparepart Diganti (Opsional)</label>
              <input
                type="text"
                value={formPart}
                onChange={(e) => setFormPart(e.target.value)}
                placeholder="Contoh: Bearing 6205 ZZ (2 pcs)"
                className="mt-1 w-full rounded-lg border p-2 text-xs"
              />
            </div>

              <SpkSparepartPicker
                noSpk={editingSpk.no_spk}
                equipment={editingSpk.equipment}
                userName={currentUser.nama_karyawan || currentUser.nama_panggilan}
                userRole={currentUser.role_akses}
                onPartIssued={(txt, nextVersion) => {
                  setFormPart((prev) => (prev?.trim() ? `${prev}; ${txt}` : txt));
                  if (nextVersion) {
                    setEditingSpk((prev) =>
                      prev
                        ? {
                            ...prev,
                            version: nextVersion,
                            sparepart_dipakai: prev.sparepart_dipakai?.trim()
                              ? `${prev.sparepart_dipakai}; ${txt}`
                              : txt,
                          }
                        : prev
                    );
                  }
                  void loadSpk();
                }}
                onPrCreated={(ppNo) => setBanner(`PP ${ppNo} berhasil diajukan dari SPK #${editingSpk.no_spk} dan menunggu Check Manager Maintenance.`)}
              />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSpk(null)}
                className="rounded-lg border px-4 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white hover:bg-sky-800"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
