'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Availability from '@/components/Availability';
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
  role_akses: 'ADMIN' | 'TEKNISI';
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
  role_akses: 'ADMIN' | 'TEKNISI';
  status_akun: string;
}

interface EquipRow {
  kode_equipment: string;
  equipment: string;
  grup_equipment: string;
}

interface SpkItem {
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
  const [tab, setTab] = useState<'SPK' | 'PM' | 'USERS' | 'AVAILABILITY'>('PM');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showPmFilter, setShowPmFilter] = useState(false);
  const [teknisiList, setTeknisiList] = useState<{ nama_panggilan: string }[]>([]);
  const [equipRows, setEquipRows] = useState<EquipRow[]>([]);
  const [spkList, setSpkList] = useState<SpkItem[]>([]);
  const [badge, setBadge] = useState<SpkBadge | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [spkScope, setSpkScope] = useState<'ALL' | 'MINE' | 'UNASSIGNED'>('MINE');
  const [spkFromDate, setSpkFromDate] = useState('');
  const [spkToDate, setSpkToDate] = useState('');
  const [exportingSpk, setExportingSpk] = useState(false);
  const [editingSpk, setEditingSpk] = useState<SpkItem | null>(null);

  // Modal Update SPK
  const [formTeknisiList, setFormTeknisiList] = useState<string[]>([]);
  const [formStatus, setFormStatus] = useState('IN PROGRESS');
  const [formAction, setFormAction] = useState('');
  const [formPart, setFormPart] = useState('');
  const [stopWib,setStopWib]=useState('');
  const [readyWib,setReadyWib]=useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');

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
    if (currentUser && currentUser.role_akses !== 'ADMIN') resetSpkFilters(currentUser.role_akses);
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
        setPmPic(d.user.role_akses === 'ADMIN' ? 'ALL' : d.user.nama_panggilan);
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
      if (currentUser.role_akses === 'ADMIN') {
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
      setPmPic(d.user.role_akses === 'ADMIN' ? 'ALL' : d.user.nama_panggilan);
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

  function openEditSpk(item: SpkItem) {
    const wibInput = (value?: string | null) => value ? new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0,16) : '';
    setStopWib(wibInput(item.stop_at));
    setReadyWib(wibInput(item.ready_at));
    const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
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
    setFormStatus(item.status === 'OPEN' ? 'IN PROGRESS' : item.status);
    setFormAction(item.action || '');
    setFormPart(item.sparepart_dipakai || '');
    setFormStart(nowLocal);
    setFormEnd(nowLocal);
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
        stop_at: editingSpk.stop_at || (stopWib ? stopWib + ':00+07:00' : null),
        ready_at: editingSpk.ready_at || (readyWib ? readyWib + ':00+07:00' : null),
        start_perbaikan: formStart,
        selesai_perbaikan: formStatus === 'CLOSED' ? formEnd : null,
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

  async function handleApproveReg(reg: PendingRegRow, role: 'TEKNISI' | 'ADMIN') {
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
    role?: 'ADMIN' | 'TEKNISI'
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
          <h1 className="mt-1 text-xl font-bold">PORTAL MAINTENANCE</h1>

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
                      <label className="block text-xs font-semibold text-slate-300">Seksi / Line *</label>
                      <select
                        value={regSeksi}
                        onChange={(e) => setRegSeksi(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-2.5 text-sm text-white"
                      >
                        <option value="Mekanik">Mekanik</option>
                        <option value="Elektrik">Elektrik</option>
                        <option value="Utility & Power">Utility &amp; Power</option>
                        <option value="Maintenance">Maintenance (Staff)</option>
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

  const badgeTotal = badge?.userId === currentUser.id_teknisi ? badge.open + badge.pending : 0;
  const openCount = spkList.filter((s) => s.status === 'OPEN').length;
  const progCount = spkList.filter((s) => s.status === 'IN PROGRESS').length;
  const closedCount = spkList.filter((s) => s.status === 'CLOSED').length;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <PmTrendModal kodeTask={trendKodeTask} onClose={() => setTrendKodeTask(null)} />
      <NativePushBridge
        userId={currentUser.id_teknisi}
        badge={badge}
        onPushOpened={openSpkMenu}
        onPushReceived={(title) => {
          setBanner(title);
          loadSpk();
        }}
      />
      <header className="sticky top-0 z-30 bg-slate-900 px-3 py-2.5 text-white shadow">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Buka atau tutup menu navigasi"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-lg font-bold text-white hover:bg-slate-700 lg:hidden"
            >
              {sidebarOpen ? "✕" : "☰"}
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold sm:text-base">
                SUQMA CMMS <span className="hidden sm:inline">— MAINTENANCE CONTROL</span>
              </h1>
              <p className="truncate text-[11px] text-slate-300">
                <b>{currentUser.nama_panggilan}</b> • {currentUser.role_akses}
                {badgeTotal > 0 && (
                  <button
                    type="button"
                    onClick={openSpkMenu}
                    className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white"
                  >
                    OPEN + PENDING PART: {badgeTotal}
                  </button>
                )}
              </p>
            </div>
          </div>

          <div className="hidden lg:flex items-center gap-2">
                <button type="button" aria-pressed={tab === 'AVAILABILITY'} onClick={() => {setTab('AVAILABILITY');setSidebarOpen(false);}} className={`rounded-lg px-3 py-2 text-xs font-bold text-left ${tab==='AVAILABILITY'?'bg-sky-600 text-white':'bg-slate-800 text-slate-200'}`}>Analisis Maintenance</button>
            <button
              type="button"
              onClick={() => setTab("PM")}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === "PM" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {currentUser.role_akses === "ADMIN" ? "JADWAL PM" : "PM TUGAS SAYA"}
            </button>
            <button
              type="button"
              onClick={openSpkMenu}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                tab === "SPK" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {currentUser.role_akses === "ADMIN" ? "WORK ORDER (SPK)" : "DAFTAR SPK"}
            </button>
            {currentUser.role_akses === "ADMIN" && (
              <button
                type="button"
                onClick={() => {
                  setTab("USERS");
                  loadAdminUsers();
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  tab === "USERS" ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                KELOLA AKUN
                {pendingRegs.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] text-white">
                    {pendingRegs.length}
                  </span>
                )}
              </button>
            )}
            <Link
              href="/spk?from=dashboard"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              + Buat SPK
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
            >
              Keluar
            </button>
          </div>

          <div className="shrink-0">
            <LiveClock />
          </div>
        </div>
      </header>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[82vw] flex-col justify-between bg-slate-900 p-4 text-white shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-bold">SUQMA CMMS</h2>
                  <p className="text-[11px] text-slate-400">Maintenance Control</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-300"
                >
                  ✕
                </button>
              </div>

              <div className="rounded-lg bg-slate-800/80 p-3 text-xs">
                <p className="font-bold text-white">{currentUser.nama_panggilan}</p>
                <p className="text-slate-400">{currentUser.username}</p>
                <span
                  className={`mt-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    currentUser.role_akses === "ADMIN"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-sky-500/20 text-sky-300"
                  }`}
                >
                  {currentUser.role_akses}
                </span>
              </div>

              <nav className="space-y-2">
                <button type="button" aria-pressed={tab === 'AVAILABILITY'} onClick={() => {setTab('AVAILABILITY');setSidebarOpen(false);}} className={`rounded-lg px-3 py-2 text-xs font-bold text-left ${tab==='AVAILABILITY'?'bg-sky-600 text-white':'bg-slate-800 text-slate-200'}`}>Analisis Maintenance</button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("PM");
                    setSidebarOpen(false);
                  }}
                  className={`w-full rounded-lg px-3 py-2.5 text-left text-xs font-bold ${
                    tab === "PM" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"
                  }`}
                >
                  {currentUser.role_akses === "ADMIN" ? "JADWAL PM" : "PM TUGAS SAYA"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openSpkMenu();
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-bold ${
                    tab === "SPK" ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"
                  }`}
                >
                  <span>{currentUser.role_akses === "ADMIN" ? "WORK ORDER (SPK)" : "DAFTAR SPK"}</span>
                  {badgeTotal > 0 && (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] text-white">
                      {badgeTotal}
                    </span>
                  )}
                </button>
                {currentUser.role_akses === "ADMIN" && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab("USERS");
                      loadAdminUsers();
                      setSidebarOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-bold ${
                      tab === "USERS" ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    <span>KELOLA AKUN</span>
                    {pendingRegs.length > 0 && (
                      <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] text-white">
                        {pendingRegs.length}
                      </span>
                    )}
                  </button>
                )}
              </nav>
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <Link
                href="/spk?from=dashboard"
                onClick={() => setSidebarOpen(false)}
                className="block w-full rounded-lg bg-emerald-600 px-3 py-2.5 text-center text-xs font-bold text-white"
              >
                + Buat SPK Baru
              </Link>
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  handleLogout();
                }}
                className="w-full rounded-lg border border-slate-600 px-3 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
              >
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-6xl p-4">
        {banner && (
          <div className="mb-4 flex items-center justify-between rounded-lg bg-emerald-100 px-4 py-2.5 text-sm font-medium text-emerald-900">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="text-xs font-bold">
              Tutup
            </button>
          </div>
        )}

        {tab === 'AVAILABILITY' && <Availability />}
        {tab === 'SPK' && (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-xl bg-white p-3.5 shadow-sm">
              <div className="flex flex-wrap gap-2">
                {currentUser.role_akses === 'ADMIN' ? (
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
                    value={spkFromDate}
                    onChange={(e) => setSpkFromDate(e.target.value)}
                    className="mt-0.5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">Sampai Tanggal</label>
                  <input
                    type="date"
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

            <div className="mb-4 grid grid-cols-3 gap-3">
              <div className="rounded-xl border-l-4 border-red-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">SPK OPEN</p>
                <p className="text-2xl font-bold text-red-600">{openCount}</p>
              </div>
              <div className="rounded-xl border-l-4 border-amber-500 bg-white p-4 shadow-sm">
                <p className="text-xs text-slate-500">IN PROGRESS</p>
                <p className="text-2xl font-bold text-amber-600">{progCount}</p>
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
                          Pelapor: {s.requester} ({s.departemen} • Shift {s.shift}) | {String(s.tanggal).slice(0, 10)}{' '}
                          {s.jam_kejadian}
                        </p>
                      </div>
                      <button
                        onClick={() => openEditSpk(s)}
                        className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-bold text-white hover:bg-sky-800"
                      >
                        Update / Eksekusi
                      </button>
                    </div>

                    <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2.5 text-xs text-slate-800">
                      {s.masalah}
                    </p>

                    {(s.teknisi || s.action) && (
                      <div className="mt-2 border-t pt-2 text-xs text-slate-600">
                        <b>Teknisi:</b> {s.teknisi || '-'} | <b>Tindakan:</b> {s.action || '-'}{' '}
                        {s.total_downtime_menit ? `| Downtime: ${s.total_downtime_menit} mnt` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'PM' && (
          <>
            {currentUser.role_akses === 'ADMIN' && (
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

            {currentUser.role_akses === 'ADMIN' && (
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
                  {currentUser.role_akses === 'ADMIN' ? (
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

              {currentUser.role_akses === 'ADMIN' && (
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
                        {currentUser.role_akses === 'ADMIN' && pm.status === 'Open' && (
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

        {tab === 'USERS' && currentUser.role_akses === 'ADMIN' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900">
                Pengajuan Akun Baru (Menunggu Persetujuan: {pendingRegs.length})
              </h2>
              {pendingRegs.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">Tidak ada pengajuan registrasi baru saat ini.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {pendingRegs.map((reg) => (
                    <div
                      key={reg.id_reg}
                      className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {reg.nama_panggilan}{' '}
                            <span className="font-normal text-slate-600">({reg.nama_karyawan})</span>
                          </p>
                          <p className="text-xs text-slate-600">
                            ID Login: <b>{reg.username}</b> • {reg.jabatan_role} ({reg.seksi_line})
                          </p>
                        </div>
                        <button
                          onClick={() => handleRejectReg(reg)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                        >
                          Tolak
                        </button>
                      </div>

                      <div className="flex flex-wrap items-end gap-2 border-t border-amber-200/80 pt-2.5">
                        <div className="min-w-[240px] flex-1">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Hubungkan Akun Ini Ke Master Teknisi:
                          </label>
                          <select
                            value={linkChoices[reg.id_reg] || 'NEW'}
                            onChange={(e) =>
                              setLinkChoices((prev) => ({ ...prev, [reg.id_reg]: e.target.value }))
                            }
                            className="mt-1 w-full rounded-lg border border-amber-300 bg-white p-2 text-xs"
                          >
                            <option value="NEW">
                              + Daftarkan sebagai Teknisi Baru ({reg.nama_panggilan}) ke master_teknisi
                            </option>
                            {unlinkedMasterList.map((m) => (
                              <option key={m.id_teknisi} value={String(m.id_teknisi)}>
                                Hubungkan ke: {m.nama_panggilan} — {m.nama_karyawan} ({m.jabatan_role})
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          onClick={() => handleApproveReg(reg, 'TEKNISI')}
                          className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Setujui (Teknisi)
                        </button>
                        <button
                          onClick={() => handleApproveReg(reg, 'ADMIN')}
                          className="rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-800"
                        >
                          Setujui (Admin)
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900">Daftar Seluruh Personel di master_teknisi</h2>
              <div className="mt-3 space-y-2">
                {adminUsers.map((u) => (
                  <div
                    key={u.id_teknisi}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{u.nama_panggilan}</span>
                        <span className="text-xs text-slate-500">({u.nama_karyawan})</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            u.status_akun === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : u.status_akun === 'NONAKTIF'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {u.status_akun || 'BELUM_DAFTAR'}
                        </span>
                        {u.status_akun === 'ACTIVE' && (
                          <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            {u.role_akses}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        ID Login: <b>{u.username || 'Belum terhubung'}</b> • {u.jabatan_role} ({u.seksi_line})
                      </p>
                    </div>

                    {u.username && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => handleUserAction(u, 'RESET_PASSWORD')}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Reset Password
                        </button>
                        {u.id_teknisi !== currentUser.id_teknisi && u.status_akun === 'ACTIVE' && (
                          <>
                            <button
                              onClick={() =>
                                handleUserAction(
                                  u,
                                  'TOGGLE_ROLE',
                                  u.role_akses === 'ADMIN' ? 'TEKNISI' : 'ADMIN'
                                )
                              }
                              className="rounded-lg border border-sky-300 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-50"
                            >
                              Jadikan {u.role_akses === 'ADMIN' ? 'Teknisi' : 'Admin'}
                            </button>
                            <button
                              onClick={() => handleUserAction(u, 'DEACTIVATE')}
                              className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              Nonaktifkan
                            </button>
                          </>
                        )}
                        {u.status_akun === 'NONAKTIF' && (
                          <button
                            onClick={() => handleUserAction(u, 'ACTIVATE')}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white"
                          >
                            Aktifkan Lagi
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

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

            <div className="grid grid-cols-2 gap-3">
              <div>
                {editingSpk.kondisi_mesin_saat_lapor === 'BREAKDOWN / STOP TOTAL' && <div className="mb-3 space-y-2">
                    <label className="block text-xs font-semibold">Mesin stop sejak (WIB)<input type="datetime-local" className="mt-1 w-full rounded border p-2" value={stopWib} required disabled={!!editingSpk.stop_at} onChange={e=>setStopWib(e.target.value)} /></label>
                    <label className="block text-xs font-semibold">Siap produksi kembali (WIB)<input type="datetime-local" className="mt-1 w-full rounded border p-2" value={readyWib} min={stopWib} required={formStatus==='CLOSED'} disabled={!!editingSpk.ready_at} onChange={e=>setReadyWib(e.target.value)} /></label>
                  </div>}
                  <label className="block text-xs font-semibold">Mulai Perbaikan</label>
                <input
                  type="datetime-local"
                  value={formStart}
                  onChange={(e) => setFormStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold">Selesai Perbaikan</label>
                <input
                  type="datetime-local"
                  value={formEnd}
                  onChange={(e) => setFormEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-2 text-xs"
                />
              </div>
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
