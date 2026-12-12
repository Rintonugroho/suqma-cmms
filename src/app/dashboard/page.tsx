'use client';
import { type UserRole, isCmmsAdmin, normalizeRole, canManageUsers, canExecuteMaintenance, canDeleteSpk, canEditMasterPart, canRegisterMasterPart } from '@/lib/roles';

import { wibInput, labelWib, downtimeMinutes, spanMinutes, spkTimeWarnings } from '@/lib/spk-time';
import { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import AppShell, { type AnalisisSubTab, type NavSectionKey, type AppNotificationItem } from '@/components/AppShell';
import SparepartModule, { type SparepartSubTab } from '@/components/SparepartModule';
import AdminUsersPanel from '@/components/AdminUsersPanel';
import SpkSparepartPicker from '@/components/SpkSparepartPicker';
import AnalisisMaintenance from '@/components/AnalisisMaintenance';
import { AnalisisPmTab, AnalisisSpkTab } from '@/components/AnalisisSpkPm';
import BerandaView from '@/components/BerandaView';
import DataMesinView from '@/components/DataMesinView';
import MasterDataView from '@/components/MasterDataView';
import ShiftScheduleView from '@/components/ShiftScheduleView';
import LaporanView from '@/components/LaporanView';
import PengaturanView from '@/components/PengaturanView';
import NativePushBridge, { clearSpkDevice, type SpkBadge } from '@/components/NativePushBridge';
import PmNumericInput from '@/components/PmNumericInput';
import PmTrendModal from '@/components/PmTrendModal';
import { evaluatePdmValue } from '@/lib/pdm';
import LiveClock from '@/components/LiveClock';
import { getMachineConditionVisual, getPmDayInfo, getTodayWib } from '@/lib/pmStatus';
import PmExcelImporter from '@/components/PmExcelImporter';

interface SessionUser {
  id_teknisi: number;
  username: string;
  nama_karyawan: string;
  nama_panggilan: string;
  role_akses: UserRole;
  is_system_admin?: boolean;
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
}

interface DashboardBadge extends SpkBadge {
  unassignedOpen?: number;
  mineOpen?: number;
  breakdownUnassignedOpen?: number;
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
  const [trendKodeTask, setTrendKodeTask] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [unregisteredList, setUnregisteredList] = useState<UnregisteredPerson[]>([]);
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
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
  const [activeSection, setActiveSection] = useState<NavSectionKey>('analisis');
  const [analisisSubTab, setAnalisisSubTab] = useState<AnalisisSubTab>('AVAILABILITY');
  const [sparepartSubTab, setSparepartSubTab] = useState<SparepartSubTab>('KATALOG');

  useEffect(() => {
    if (!currentUser) return;
    if (normalizeRole(currentUser.role_akses) === 'PURCHASING') {
      setActiveSection('sparepart');
      setSparepartSubTab('PO');
    }
  }, [currentUser?.id_teknisi]);
  const [tab, setTab] = useState<'SPK' | 'PM' | 'USERS' | 'AVAILABILITY'>('AVAILABILITY');
  const [pmNearestDate, setPmNearestDate] = useState<string | null>(null);
  const [showPmFilter, setShowPmFilter] = useState(false);
  const [teknisiList, setTeknisiList] = useState<{ nama_panggilan: string }[]>([]);
  const [equipRows, setEquipRows] = useState<EquipRow[]>([]);
  const [spkList, setSpkList] = useState<SpkItem[]>([]);
  const [badge, setBadge] = useState<DashboardBadge | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [spkScope, setSpkScope] = useState<'ALL' | 'MINE' | 'UNASSIGNED'>('MINE');
  const [spkFromDate, setSpkFromDate] = useState('');
  const [spkToDate, setSpkToDate] = useState('');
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
  const [formPart, setFormPart] = useState('');
  const [stopWib,setStopWib]=useState('');
  const [readyWib,setReadyWib]=useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');
  const [correctTimes, setCorrectTimes] = useState(false);
  const [eventWib, setEventWib] = useState('');
  const [reason, setReason] = useState('');
  const [spkNow, setSpkNow] = useState(0);
  useEffect(() => {
    setSpkNow(Date.now());
    const timer = window.setInterval(() => setSpkNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // PM state
  const [pmDate, setPmDate] = useState('');

  useEffect(() => {
    setPmDate(getTodayWib());
  }, []);
  const [pmDays, setPmDays] = useState<number>(3);
  const [pmPic, setPmPic] = useState('ALL');
  const [pmFreq, setPmFreq] = useState('SMART_UPCOMING');
  const [pmList, setPmList] = useState<PmItem[]>([]);
  const [reassignEquip, setReassignEquip] = useState('');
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

  const unlinkedMasterList = useMemo(
    () => adminUsers.filter((u) => !u.username || u.status_akun === 'BELUM_DAFTAR'),
    [adminUsers]
  );

  const resetSpkFilters = useCallback((role: string) => {
    setSpkScope(role === 'ADMIN' ? 'ALL' : 'UNASSIGNED');
    setStatusFilter(role === 'ADMIN' ? 'ALL' : 'OPEN');
    setSpkFromDate('');
    setSpkToDate('');
  }, []);

  function openSpkMenu() {
    setActiveSection('spk');
    if (currentUser && !isCmmsAdmin(currentUser.role_akses)) resetSpkFilters(currentUser.role_akses);
    setTab('SPK');
  }

  const checkAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/me');
      const d = await res.json();
      setCurrentUser(d.user || null);
      setHasAdmin(Boolean(d.hasAdmin));
      setUnregisteredList(d.unregisteredList || []);
      if (d.user) {
        resetSpkFilters(d.user.role_akses);
        setPmPic(isCmmsAdmin(d.user.role_akses) ? 'ALL' : d.user.nama_panggilan);
      } else if (!d.hasAdmin) {
        setAuthMode('REGISTER');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [resetSpkFilters]);

  const loadMaster = useCallback(async () => {
    const res = await fetch('/api/master');
    const d = await res.json();
    setTeknisiList(d.teknisi || []);
    setEquipRows(d.equipmentSub || []);
  }, []);

  const loadSpk = useCallback(async () => {
    setLoadingData(true);
    const params = new URLSearchParams({
      status: statusFilter,
      scope: spkScope,
    });
    if (spkFromDate) params.set('from', spkFromDate);
    if (spkToDate) params.set('to', spkToDate);

    const res = await fetch(`/api/spk?${params.toString()}`);
    const d = await res.json();
    setSpkList(d.data || []);
    setLoadingData(false);
  }, [statusFilter, spkScope, spkFromDate, spkToDate]);

  useEffect(() => {
    if (!currentUser) return;
    const abort = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const res = await fetch('/api/spk/badge', { cache: 'no-store', signal: abort.signal });
        if (!res.ok) return;
        const { badge: next } = await res.json() as { badge: SpkBadge | null };
        if (!abort.signal.aborted && next && next.userId === currentUser?.id_teknisi) {
          setBadge(prev => prev?.userId === next.userId && Number(prev.revision) >= Number(next.revision) ? prev : next);
        }
      } catch (error) {
        if (!abort.signal.aborted) console.error('Gagal memuat jumlah SPK', error);
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      abort.abort();
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [currentUser, spkList]);

  const loadPm = useCallback(async () => {
    if (!pmDate) return;
    setLoadingData(true);
    const res = await fetch(
      `/api/pm?date=${pmDate}&days=${pmDays}&pic=${encodeURIComponent(pmPic)}&freq=${pmFreq}`
    );
    const d = await res.json();
    setPmList(d.data || []);
      setPmNearestDate(typeof d.nearestDate === 'string' ? d.nearestDate : null);
    setLoadingData(false);
  }, [pmDate, pmDays, pmPic, pmFreq]);

  const loadAdminUsers = useCallback(async () => {
    const res = await fetch('/api/admin/users');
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
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (currentUser) {
      loadMaster();
      loadSpk();
      if (isCmmsAdmin(currentUser.role_akses)) {
        loadAdminUsers();
      }
    }
  }, [currentUser, loadMaster, loadSpk, loadAdminUsers]);

  useEffect(() => {
    if (currentUser && tab === 'PM') {
      loadPm();
    }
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
      setPmPic(isCmmsAdmin(d.user.role_akses) ? 'ALL' : d.user.nama_panggilan);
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

    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_teknisi: !hasAdmin ? (regPersonId === 'NEW' ? 'NEW' : Number(regPersonId)) : undefined,
        nama_karyawan: regNamaLengkap,
        nama_panggilan: regNamaPanggilan,
        jabatan_role: regSeksi === 'Maintenance' ? 'Engineer / Staff' : `Teknisi ${regSeksi}`,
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

  function handleSelectSection(section: NavSectionKey, subTab?: AnalisisSubTab) {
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
      if (currentUser?.role_akses === 'ADMIN') {
        setTab('USERS');
        void loadAdminUsers();
      }
    }
  }

  async function handleOpenSpkByNo(ticketNo: string, machineName: string) {
    const num = Number(ticketNo);
    const localMatch = spkList.find((s) => Number(s.no_spk) === num);
    if (localMatch) {
      setActiveSection('spk');
      setTab('SPK');
      openEditSpk(localMatch);
      return;
    }
    try {
      const scopes = currentUser?.role_akses === 'ADMIN' ? ['ALL'] : ['UNASSIGNED', 'MINE'];
      for (const sc of scopes) {
        const res = await fetch(`/api/spk?status=ALL&scope=${sc}`, { cache: 'no-store' });
        if (!res.ok) continue;
        const json = await res.json();
        const found = (json.data || []).find((s: SpkItem) => Number(s.no_spk) === num);
        if (found) {
          setActiveSection('spk');
          setTab('SPK');
          openEditSpk(found);
          return;
        }
      }
    } catch {
      // lanjut buka menu SPK
    }
    setActiveSection('spk');
    setTab('SPK');
    setBanner(`SPK #${ticketNo} (${machineName}) dibuka di Manajemen SPK sesuai cakupan akses akun Anda.`);
  }

  async function handleLogout() {
    await clearSpkDevice();
    setBadge(null);
    await fetch('/api/auth/logout', { method: 'POST' });
    setCurrentUser(null);
    setTab('SPK');
    setAuthMode('LOGIN');
    setAuthMsg(null);
    checkAuth();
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

  async function handlePmCheck(item: PmItem, hasil: 'OK' | 'NG') {
    const dayInfo = getPmDayInfo(item.date, pmDate);
    if (dayInfo.isUpcoming) {
      const lanjutAwal = confirm(
        `Task ${item.kode_task} dijadwalkan untuk ${dayInfo.dayLabel} (${dayInfo.formattedDate}). Yakin ingin dikerjakan sekarang?`
      );
      if (!lanjutAwal) return;
    }
    let finalHasil: 'OK' | 'NG' = hasil;
    let numericVal: number | undefined = undefined;

    if (item.is_predictive) {
      const rawVal = (pmNumericValues[String(item.id_jadwal)] ?? '').trim();
      const parsed = rawVal !== '' ? Number(rawVal) : NaN;
      if (!Number.isFinite(parsed)) {
        alert(
          'Isi dulu Nilai Ukur Aktual (' + (item.parameter_ukur || 'Angka') + (item.satuan_ukur ? ' dalam ' + item.satuan_ukur : '') + ') pada kotak input sebelum menyimpan.'
        );
        return;
      }
      numericVal = parsed;
      const autoEval = evaluatePdmValue(parsed, item);
      if (autoEval === 'NG' && hasil === 'OK') {
        const lanjutNg = confirm(
          'Nilai ' + parsed + (item.satuan_ukur ? ' ' + item.satuan_ukur : '') + ' melewati ambang batas standar (Status Otomatis: NG).\nSimpan sebagai temuan NG?'
        );
        if (!lanjutNg) return;
        finalHasil = 'NG';
      }
    }

    const catatan =
      finalHasil === 'NG'
        ? prompt('Temuan NG pada ' + item.equipment + ' (' + item.kode_task + '):', 'Abnormal / perlu perbaikan')
        : 'Normal / OK';
    if (finalHasil === 'NG' && !catatan) return;

    const buatSpk =
      finalHasil === 'NG'
        ? confirm('Terbitkan SPK Corrective tindak lanjut otomatis dari temuan NG ini?')
        : false;

    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_jadwal: item.id_jadwal,
        hasil: finalHasil,
        comment: catatan,
        create_spk_ng: buatSpk,
        ...(numericVal !== undefined ? { nilai_aktual: numericVal } : {}),
      }),
    });
    const d = await res.json();
    if (res.ok && d.success) {
      setPmNumericValues((prev) => {
        const next = { ...prev };
        delete next[String(item.id_jadwal)];
        return next;
      });
      const evalInfo = d.evalStatus ? ' [' + d.evalStatus + ']' : '';
      setBanner(
        d.escalatedNoSpk
          ? 'PM ' + item.kode_task + ' ditandai NG' + evalInfo + ' & SPK #' + d.escalatedNoSpk + ' otomatis terbit!'
          : 'Checklist ' + item.kode_task + ' disimpan (' + finalHasil + evalInfo + ').'
      );
      loadPm();
      if (d.escalatedNoSpk) loadSpk();
    } else {
      alert(d.error || 'Gagal menyimpan checklist PM');
    }
  }

  async function handleReassignSinglePm(item: PmItem) {
    const listNama = teknisiList.map((t) => t.nama_panggilan).join(', ');
    const targetPic = prompt(
      `Ganti PIC untuk ${item.equipment} (${item.kode_task}).\nPilihan teknisi: ${listNama}`,
      item.responsible_party
    );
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
      alert(d.error || 'Gagal mengubah PIC');
    }
  }

  async function handleReassignEquipmentPm(e: React.FormEvent) {
    e.preventDefault();
    if (!reassignEquip || !reassignPic) return;
    if (
      !confirm(
        `Ubah PIC seluruh tugas PM Open untuk mesin ${reassignEquip} (Master Task List & Jadwal PM) ke ${reassignPic}?`
      )
    ) {
      return;
    }

    setReassignBusy(true);
    const res = await fetch('/api/pm', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'REASSIGN_EQUIPMENT',
        kode_equipment: reassignEquip,
        new_pic: reassignPic,
      }),
    });
    const d = await res.json();
    setReassignBusy(false);

    if (res.ok && d.success) {
      setBanner(d.message);
      loadPm();
    } else {
      alert(d.error || 'Gagal memperbarui PIC mesin');
    }
  }

  async function triggerGeneratePmH3() {
    const res = await fetch(`/api/cron/generate-pm-spk?date=${pmDate}`);
    const d = await res.json();
    if (res.ok && d.success) {
      setBanner(`Generator PM H-3 selesai: ${d.spk_pm_terbit} paket SPK PM diterbitkan untuk jadwal ${pmDate}.`);
      loadSpk();
    } else {
      alert(d.error || 'Gagal generate SPK PM');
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

  if (!currentUser) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 p-4 text-white">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-800 p-6 shadow-xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            PT Summa Makmur Persada
          </p>
          <h1 className="mt-1 text-xl font-bold">PORTAL SUQMA CMMS</h1>

          {!hasAdmin ? (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <b>Aktivasi Admin Pertama:</b> Belum ada akun Admin terdaftar. Buat akun Admin pertama di bawah ini
              menggunakan kode verifikasi pabrik (<code>2027</code>).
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
                {authBusy ? 'MEMPROSES...' : 'MASUK DASHBOARD'}
              </button>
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
                    placeholder="Masukkan PIN pabrik (2027)"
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
  const spkActionBadge = activeBadge?.open ?? 0;
  const spkPendingInfo = activeBadge?.pending ?? 0;
  const proc = activeBadge?.procurement;

  const notificationItems: AppNotificationItem[] = [];
  if (userRoleNorm === 'STAFF_SUPERVISOR' || userRoleNorm === 'MGR_MAINTENANCE' || userRoleNorm === 'ADMIN') {
    if ((activeBadge?.unassignedOpen ?? 0) > 0) {
      notificationItems.push({
        id: 'spk-unassigned',
        title: 'SPK OPEN belum ada teknisi',
        subtitle: 'Perlu segera ditugaskan ke teknisi pelaksana',
        count: activeBadge!.unassignedOpen!,
        tone: 'danger',
        onClick: () => {
          setSpkScope('UNASSIGNED');
          setStatusFilter('OPEN');
          handleSelectSection('spk');
        },
      });
    }
    if ((activeBadge?.mineOpen ?? 0) > 0) {
      notificationItems.push({
        id: 'spk-mine',
        title: 'SPK OPEN tugas Anda',
        subtitle: 'Tiket yang ditugaskan atas nama Anda',
        count: activeBadge!.mineOpen!,
        tone: 'danger',
        onClick: () => {
          setSpkScope('MINE');
          setStatusFilter('OPEN');
          handleSelectSection('spk');
        },
      });
    }
    if (spkPendingInfo > 0) {
      notificationItems.push({
        id: 'spk-pending-info',
        title: 'SPK PENDING PART (info menunggu barang)',
        subtitle: 'Tidak masuk hitungan alarm merah',
        count: spkPendingInfo,
        tone: 'warn',
        onClick: () => {
          setSpkScope('ALL');
          setStatusFilter('PENDING PART');
          handleSelectSection('spk');
        },
      });
    }
  } else if (userRoleNorm === 'TEKNISI') {
    if ((activeBadge?.mineOpen ?? 0) > 0) {
      notificationItems.push({
        id: 'tech-mine',
        title: 'SPK OPEN tugas Anda',
        subtitle: 'Tiket yang ditugaskan oleh Supervisor / Manager',
        count: activeBadge!.mineOpen!,
        tone: 'danger',
        onClick: () => {
          setSpkScope('MINE');
          setStatusFilter('OPEN');
          handleSelectSection('spk');
        },
      });
    }
    if ((activeBadge?.breakdownUnassignedOpen ?? 0) > 0) {
      notificationItems.push({
        id: 'tech-breakdown',
        title: 'URGENT Breakdown belum ada teknisi',
        subtitle: 'Mesin stop total — perlu respon darurat',
        count: activeBadge!.breakdownUnassignedOpen!,
        tone: 'danger',
        onClick: () => {
          setSpkScope('UNASSIGNED');
          setStatusFilter('OPEN');
          handleSelectSection('spk');
        },
      });
    }
    if (spkPendingInfo > 0) {
      notificationItems.push({
        id: 'tech-pending-info',
        title: 'SPK PENDING PART tugas Anda (info)',
        subtitle: 'Menunggu kedatangan sparepart',
        count: spkPendingInfo,
        tone: 'warn',
        onClick: () => {
          setSpkScope('MINE');
          setStatusFilter('PENDING PART');
          handleSelectSection('spk');
        },
      });
    }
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
      <NativePushBridge
        userId={currentUser.id_teknisi}
        badge={nativeBadge}
        onPushOpened={openSpkMenu}
        onPushReceived={(title) => {
          setBanner(title);
          loadSpk();
        }}
      />
      <AppShell
        activeSection={activeSection}
        analisisSubTab={analisisSubTab}
        sparepartSubTab={sparepartSubTab}
        onSelectSparepartSubTab={(sub) => setSparepartSubTab(sub)}
        onSelectSection={handleSelectSection}
        userName={currentUser.nama_panggilan}
        userRole={currentUser.role_akses}
        badgeCount={spkActionBadge}
        sparepartBadgeCount={sparepartActionBadge}
        notifications={notificationItems}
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
            userRole={currentUser.role_akses}
            onNavigate={handleSelectSection}
            onJumpPmDate={(d) => {
              setPmDate(d);
              handleSelectSection('pm');
            }}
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
          <ShiftScheduleView currentUser={currentUser} />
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
          <DataMesinView onOpenSpk={handleOpenSpkByNo} canEditLifecycle={canAssignSpk} />
        )}

        {activeSection === 'master' && (
          <MasterDataView
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            canEditPartCategories={canEditMasterPart(currentUser.role_akses, currentUser.is_system_admin)}
            canAddPartSubCategories={canRegisterMasterPart(currentUser.role_akses, currentUser.is_system_admin)}
            canAddPersonnel={canManageUsers(currentUser.role_akses, currentUser.is_system_admin)}
            onPersonnelAdded={() => {
              loadMaster();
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
          />
        )}
        {activeSection === 'spk' && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-white p-3.5 shadow-sm">
              <div className="flex flex-wrap gap-2">
                {isCmmsAdmin(currentUser.role_akses) ? (
                  <>
                    <button
                      onClick={() => setSpkScope('ALL')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        spkScope === 'ALL' ? 'bg-sky-700 text-white' : 'border bg-white text-slate-700'
                      }`}
                    >
                      Semua SPK
                    </button>
                    <button
                      onClick={() => setSpkScope('UNASSIGNED')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        spkScope === 'UNASSIGNED' ? 'bg-sky-700 text-white' : 'border bg-white text-slate-700'
                      }`}
                    >
                      Belum Ada Teknisi
                    </button>
                    <button
                      onClick={() => setSpkScope('MINE')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        spkScope === 'MINE' ? 'bg-sky-700 text-white' : 'border bg-white text-slate-700'
                      }`}
                    >
                      Tugas Saya ({currentUser.nama_panggilan})
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setSpkScope('MINE')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        spkScope === 'MINE' ? 'bg-sky-700 text-white' : 'border bg-white text-slate-700'
                      }`}
                    >
                      Tugas Saya ({currentUser.nama_panggilan})
                    </button>
                    <button
                      onClick={() => setSpkScope('UNASSIGNED')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                        spkScope === 'UNASSIGNED' ? 'bg-sky-700 text-white' : 'border bg-white text-slate-700'
                      }`}
                    >
                      SPK Baru (Belum Ada Teknisi)
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">Dari Tanggal</label>
                  <input
                    type="date"
                    title="Hari produksi mulai 08.00 WIB"
                    value={spkFromDate}
                    onChange={(e) => setSpkFromDate(e.target.value)}
                    className="mt-0.5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">Sampai Tanggal</label>
                  <input
                    type="date"
                    title="Akhir hari produksi pukul 08.00 WIB keesokan hari"
                    value={spkToDate}
                    onChange={(e) => setSpkToDate(e.target.value)}
                    className="mt-0.5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                </div>
                {(spkFromDate || spkToDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSpkFromDate('');
                      setSpkToDate('');
                    }}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportSpkExcel}
                  disabled={exportingSpk}
                  className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:bg-slate-400"
                >
                  {exportingSpk ? 'Menyiapkan Excel...' : 'Export Excel (.xlsx)'}
                </button>
              </div>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border-l-4 border-red-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">SPK OPEN</p>
                <p className="text-2xl font-bold text-red-600">{openCount}</p>
              </div>
              <div className="rounded-xl border-l-4 border-amber-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">IN PROGRESS</p>
                <p className="text-2xl font-bold text-amber-600">{progCount}</p>
              </div>
              <div className="rounded-xl border-l-4 border-indigo-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">PENDING PART</p>
                <p className="text-2xl font-bold text-indigo-600">{pendingPartCount}</p>
              </div>
              <div className="rounded-xl border-l-4 border-emerald-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">CLOSED</p>
                <p className="text-2xl font-bold text-emerald-600">{closedCount}</p>
              </div>
            </div>

            <div className="mb-4 flex flex-wrap gap-2">
              {['ALL', 'OPEN', 'IN PROGRESS', 'PENDING PART', 'CLOSED'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    statusFilter === st ? 'bg-slate-800 text-white' : 'border bg-white text-slate-700'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            {loadingData ? (
              <p className="p-6 text-center text-sm text-slate-500">Memuat daftar SPK...</p>
            ) : spkList.length === 0 ? (
              <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                Tidak ada tiket SPK pada tampilan ini.
              </div>
            ) : (
              <div className="space-y-3">
                {spkList.map((s) => (
                  <div key={s.id_spk} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                            SPK #{s.no_spk}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-bold ${
                              s.status === 'OPEN'
                                ? 'bg-red-100 text-red-700'
                                : s.status === 'CLOSED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {s.status}
                          </span>
                          {s.jenis_spk === 'PREVENTIVE' && (
                            <span className="rounded bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-700">
                              AUTO-PM
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-slate-900">
                          {s.equipment} <span className="font-normal text-slate-500">&rarr; {s.sub_equipment}</span>
                        </h3>
                        <p className="text-xs text-slate-500">
                          Pelapor: {s.requester} ({s.departemen} • Shift {s.shift}) | Kejadian: {String(s.tanggal).slice(0, 10)}{' '}
                          {s.jam_kejadian} WIB · Laporan diterima: {labelWib(s.timestamp_input)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {canAssignSpk && s.status !== 'CLOSED' && (
                          <button
                            type="button"
                            onClick={() => openAssignSpk(s)}
                            className={
                              s.teknisi && s.teknisi.trim()
                                ? 'rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100'
                                : 'rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700'
                            }
                          >
                            {s.teknisi && s.teknisi.trim() ? 'Ubah Teknisi' : 'Tugaskan Teknisi'}
                          </button>
                        )}
                        {canExecSpk && (
                          <button
                            type="button"
                            onClick={() => openEditSpk(s)}
                            className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800"
                          >
                            Update / Eksekusi
                          </button>
                        )}
                        {allowDeleteSpk && (
                          <button
                            type="button"
                            onClick={() => setDeletingSpk(s)}
                            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">
                      {s.masalah}
                    </p>
                    <div className="mt-2 border-t pt-2 text-xs text-slate-600">
                      <p><b>Teknisi:</b> {s.teknisi || '—'} · <b>Tindakan:</b> {s.action || '—'}</p>
                      <p>Mulai perbaikan: {labelWib(s.start_perbaikan)} · Selesai: {labelWib(s.selesai_perbaikan)} · Durasi perbaikan: {spanMinutes(s.start_perbaikan, s.selesai_perbaikan) ?? '—'} mnt</p>
                      {spkNow > 0 && spkTimeWarnings(s, spkNow) && <p className="text-amber-800">Cocokkan dengan log shift: {spkTimeWarnings(s, spkNow)}.</p>}
                      <p>Mesin stop: {labelWib(s.stop_at)} · Siap produksi: {labelWib(s.ready_at)} · Downtime: {downtimeMinutes(s, spkNow) ?? '—'} mnt {s.stop_at && !s.ready_at ? '(berjalan)' : ''}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeSection === 'pm' && (
          <>
            {pmList.length === 0 && !loadingData && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-950">
                <span>
                  Belum ada jadwal pada periode ini.
                  {pmNearestDate ? ` Jadwal terdekat tersedia pada ${pmNearestDate}.` : ''}
                </span>
                {pmNearestDate && (
                  <button
                    type="button"
                    onClick={() => setPmDate(pmNearestDate)}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700"
                  >
                    Menuju Periode Terdekat (${pmNearestDate})
                  </button>
                )}
              </div>
            )}
            {isCmmsAdmin(currentUser.role_akses) && (
              <form
                onSubmit={handleReassignEquipmentPm}
                className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-sm"
              >
                <p className="text-xs font-bold text-indigo-900">
                  Update Alokasi PIC PM per Mesin (Khusus Admin — Berlaku ke Master Task List &amp; Jadwal Open)
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[200px] flex-1">
                    <label className="block text-[11px] font-semibold text-slate-600">Pilih Mesin</label>
                    <select
                      required
                      value={reassignEquip}
                      onChange={(e) => setReassignEquip(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                    >
                      <option value="">-- Pilih Equipment --</option>
                      {uniqueEquipments.map((eq) => (
                        <option key={eq.kode_equipment} value={eq.kode_equipment}>
                          [{eq.kode_equipment}] {eq.equipment}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-[160px]">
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
                  <button
                    type="submit"
                    disabled={reassignBusy}
                    className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:bg-slate-400"
                  >
                    {reassignBusy ? 'Memproses...' : 'Update PIC Mesin'}
                  </button>
                </div>
              </form>
            )}

            {isCmmsAdmin(currentUser.role_akses) && (
              <PmExcelImporter
                onImported={(firstDate) => {
                  if (firstDate) setPmDate(firstDate);
                  loadPm();
                }}
                onBanner={(msg) => setBanner(msg)}
              />
            )}

            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Tanggal Jadwal PM</label>
                  <input
                    type="date"
                    value={pmDate}
                    onChange={(e) => setPmDate(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Teknisi PIC</label>
                  {isCmmsAdmin(currentUser.role_akses) ? (
                    <select
                      value={pmPic}
                      onChange={(e) => setPmPic(e.target.value)}
                      className="mt-1 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                    >
                      <option value="ALL">Semua Teknisi</option>
                      {teknisiList.map((t) => (
                        <option key={t.nama_panggilan} value={t.nama_panggilan}>
                          {t.nama_panggilan}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="mt-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900">
                      {currentUser.nama_panggilan} (Tugas Anda)
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">Filter Siklus</label>
                  <select
                    value={pmFreq}
                    onChange={(e) => setPmFreq(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                  >
                    <option value="NON_HARIAN">Non-Harian (Mingguan–2 Tahunan)</option>
                    <option value="HARIAN">Harian Saja</option>
                    <option value="ALL">Semua Frekuensi</option>
                  </select>
                </div>
              </div>

              {isCmmsAdmin(currentUser.role_akses) && (
                <button
                  onClick={triggerGeneratePmH3}
                  className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800"
                >
                  Terbitkan SPK PM Tanggal Ini
                </button>
              )}
            </div>

            {loadingData ? (
              <p className="p-6 text-center text-sm text-slate-500">Memuat jadwal PM...</p>
            ) : pmList.length === 0 ? (
              <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                Tidak ada jadwal PM pada tanggal dan filter tersebut.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pmList
                  .map((pm) => ({
                    pm,
                    cond: getMachineConditionVisual(pm.kondisi_mesin),
                    dayInfo: getPmDayInfo(pm.date, pmDate),
                  }))
                  .map(({ pm, cond, dayInfo }) => (
                  <div key={pm.id_jadwal} className={`rounded-xl border p-4 shadow-sm ${cond.cardClass}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                          <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${dayInfo.badgeClass}`}>
                            {dayInfo.dayLabel} • {dayInfo.formattedDate}
                          </span>
                          <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${cond.badgeClass}`}>
                            {cond.label}
                          </span>
                          <span className="rounded bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                            {pm.frequency}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-slate-600">
                          {pm.kode_task} • PIC: <b>{pm.responsible_party}</b>
                        </span>
                        <h4 className="mt-1 text-sm font-bold">
                          {pm.equipment} &rarr; {pm.sub_equipment}
                        </h4>
                        <p className="mt-1 text-xs text-slate-800">{pm.maintenance_task}</p>
                        {pm.kriteria_standar && (
                          <p className="mt-1 text-xs text-slate-500">
                            <b>Standar:</b> {pm.kriteria_standar}
                          </p>
                        )}
                {pm.is_predictive && (
                  <div className="mt-2 space-y-2">
                    {String(pm.status || '').toLowerCase() === 'open' ? (
                      <PmNumericInput
                        task={pm}
                        value={pmNumericValues[String(pm.id_jadwal)] ?? ''}
                        onChange={(val) =>
                          setPmNumericValues((prev) => ({ ...prev, [String(pm.id_jadwal)]: val }))
                        }
                      />
                    ) : (
                      pm.nilai_aktual !== null &&
                      pm.nilai_aktual !== undefined && (
                        <div className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          <span>
                            Aktual: {pm.nilai_aktual} {pm.satuan_aktual || pm.satuan_ukur || ''}
                          </span>
                          {pm.hasil_eval && (
                            <span
                              className={
                                pm.hasil_eval === 'NG'
                                  ? 'text-red-600'
                                  : pm.hasil_eval === 'WARNING'
                                    ? 'text-amber-600'
                                    : 'text-emerald-600'
                              }
                            >
                              ({pm.hasil_eval})
                            </span>
                          )}
                        </div>
                      )
                    )}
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
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isCmmsAdmin(currentUser.role_akses) && pm.status === 'Open' && (
                          <button
                            onClick={() => handleReassignSinglePm(pm)}
                            className="rounded-lg border border-indigo-300 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
                          >
                            Ganti PIC
                          </button>
                        )}
                        {pm.status === 'Closed' ? (
                          <span className="rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800">
                            OK (Selesai)
                          </span>
                        ) : pm.status.startsWith('NG') ? (
                          <span className="rounded-lg bg-red-100 px-3 py-1.5 text-xs font-bold text-red-800">
                            {pm.status}
                          </span>
                        ) : (
                          <>
                            <button
                              onClick={() => handlePmCheck(pm, 'OK')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              &#10003; OK
                            </button>
                            <button
                              onClick={() => handlePmCheck(pm, 'NG')}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                            >
                              &#10005; NG
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeSection === 'pengaturan' && (
          <PengaturanView
            isAdmin={isCmmsAdmin(currentUser.role_akses)}
            userName={currentUser.nama_karyawan || currentUser.nama_panggilan}
            userRole={currentUser.role_akses}
            adminUsersSlot={
              canManageUsers(currentUser.role_akses, currentUser.is_system_admin) ? (
                <AdminUsersPanel
                  currentUserId={currentUser.id_teknisi}
                  onChanged={() => {
                    void loadMaster();
                  }}
                />
              ) : null
            }
          />
        )}
      </AppShell>

      {assigningSpk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={saveAssignSpk}
            className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {assigningSpk.teknisi ? 'Ubah Teknisi' : 'Tugaskan Teknisi'} — SPK #{assigningSpk.no_spk}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {assigningSpk.equipment} → {assigningSpk.sub_equipment}
              </p>
            </div>

            <p className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
              {assigningSpk.masalah}
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-800">
                Pilih Teknisi Pelaksana{' '}
                <span className="font-normal text-slate-500">
                  ({assignTeknisiList.length} dipilih — bisa lebih dari satu)
                </span>
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                {teknisiList.map((t) => {
                  const selected = assignTeknisiList.includes(t.nama_panggilan);
                  return (
                    <button
                      key={`asg-${t.nama_panggilan}`}
                      type="button"
                      onClick={() => toggleAssignTeknisi(t.nama_panggilan)}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        selected
                          ? 'border-indigo-700 bg-indigo-600 text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {selected ? '✓ ' : '+ '}
                      {t.nama_panggilan}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Status SPK tetap <strong>{assigningSpk.status}</strong> &amp; jam mulai perbaikan belum dicatat hingga teknisi mengeksekusi. Notifikasi HP langsung dikirim ke teknisi terpilih.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={assignBusy}
                onClick={() => setAssigningSpk(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={assignBusy}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {assignBusy ? 'Menyimpan...' : 'Simpan Penugasan'}
              </button>
            </div>
          </form>
        </div>
      )}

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

            {currentUser?.role_akses === 'ADMIN' && <label className="block text-xs"><input type="checkbox" checked={correctTimes} onChange={e => setCorrectTimes(e.target.checked)} /> Koreksi waktu berdasarkan log shift</label>}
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
                onPartIssued={(txt) => { setFormPart((prev) => (prev?.trim() ? `${prev}; ${txt}` : txt)); void loadSpk(); }}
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
