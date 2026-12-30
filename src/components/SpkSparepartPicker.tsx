'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { canCreatePp, canExecuteMaintenance, type UserRole, canAccessPurchaseRequest } from '@/lib/roles';
import { fetchMasterCached } from '@/lib/clientCache';

interface PartSuggestion {
  item_id: string;
  descriptions: string;
  unit: string;
  current_stock: number;
  kode_equipment: string | null;
  equipment: string | null;
}

interface LinkedTx {
  id_tx: number;
  tx_type: string;
  tx_date: string;
  item_id: string;
  descriptions: string;
  qty: number;
  unit: string;
}

interface LinkedPr {
  id_pp: number;
  pp_no: string;
  item_id: string;
  description: string;
  qty: number;
  unit: string;
  approval_status: string;
  po_no: string | null;
  po_status: string | null;
}

interface SpkSparepartPickerProps {
  noSpk: number;
  equipment: string;
  kodeEquipment?: string | null;
  userName: string;
  userRole: UserRole;
  onPartIssued?: (entryText: string, spkVersion?: string | null) => void;
  onPrCreated?: (ppNo: string) => void;
}

function shortPrStatus(st: string): string {
  switch (st) {
    case 'MENUNGGU_CHECK_MGR':
      return 'Menunggu Check Mgr';
    case 'MENUNGGU_APPROVE_PM':
      return 'Menunggu Plant Mgr';
    case 'APPROVED_PLANT_MGR':
      return 'Approved (Ke Purchasing)';
    case 'REJECTED':
      return 'Ditolak';
    default:
      return st;
  }
}

export default function SpkSparepartPicker({
  noSpk,
  equipment,
  kodeEquipment,
  userName,
  userRole,
  onPartIssued,
  onPrCreated,
}: SpkSparepartPickerProps) {
  const allowOut = canExecuteMaintenance(userRole);
  const allowPr = canCreatePp(userRole);
  const allowViewPr = canAccessPurchaseRequest(userRole);

  const [resolvedKodeEquipment, setResolvedKodeEquipment] = useState<string>('');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PartSuggestion[]>([]);
  const [selected, setSelected] = useState<PartSuggestion | null>(null);
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const issueReqIdRef = useRef<string | null>(null);
  const issueDraftKeyRef = useRef<string>('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [linkedTx, setLinkedTx] = useState<LinkedTx[]>([]);
  const [linkedPr, setLinkedPr] = useState<LinkedPr[]>([]);

  useEffect(() => {
    const direct = String(kodeEquipment || '').trim();
    if (direct || !equipment.trim()) return;
    let active = true;
    const eqTarget = equipment.trim().toUpperCase();
    fetchMasterCached<{ equipmentSub?: Array<{ equipment?: string; kode_equipment?: string }> }>()
      .then((d) => {
        if (!active) return;
        const match = (d.equipmentSub || []).find(
          (row) => String(row.equipment || '').trim().toUpperCase() === eqTarget
        );
        setResolvedKodeEquipment(match?.kode_equipment ? String(match.kode_equipment).trim() : '');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [equipment, kodeEquipment]);

  const loadLinked = useCallback(async () => {
    if (!noSpk) return;
    try {
      const txPromise = fetch(`/api/sparepart/transactions?no_spk=${noSpk}&limit=20`, { cache: 'no-store' });
      const prPromise = allowViewPr
        ? fetch(`/api/sparepart/pr?no_spk=${noSpk}&limit=20`, { cache: 'no-store' })
        : Promise.resolve(null);
      const [txRes, prRes] = await Promise.all([txPromise, prPromise]);
      if (txRes.ok) {
        const td = await txRes.json();
        setLinkedTx(td.data || []);
      }
      if (prRes && prRes.ok) {
        const pd = await prRes.json();
        setLinkedPr(pd.data || []);
      } else if (!allowViewPr) {
        setLinkedPr([]);
      }
    } catch {
      // abaikan error jaringan sementara
    }
  }, [noSpk, allowViewPr]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLinked();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadLinked]);

  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      if (searchTimerRef.current !== null) window.clearTimeout(searchTimerRef.current);
    };
  }, []);

  function handleSearch(val: string) {
    setQuery(val);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchAbortRef.current?.abort();
    const seq = ++searchSeqRef.current;
    const trimmed = val.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }
    searchTimerRef.current = window.setTimeout(async () => {
      const controller = new AbortController();
      searchAbortRef.current = controller;
      try {
        const res = await fetch(`/api/sparepart/parts?mode=picker&limit=8&q=${encodeURIComponent(trimmed)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== searchSeqRef.current) return;
        if (res.ok) {
          const d = await res.json();
          if (controller.signal.aborted || seq !== searchSeqRef.current) return;
          setSuggestions(d.data || []);
        }
      } catch {
        // Abaikan error abort saat pengguna masih mengetik
      }
    }, 220);
  }

  async function handleIssuePart() {
    if (!selected || submittingRef.current) return;

    const draftKey = JSON.stringify({
      no_spk: noSpk,
      item_id: selected.item_id,
      qty: String(qty).trim(),
      equipment,
    });
    if (!issueReqIdRef.current || issueDraftKeyRef.current !== draftKey) {
      issueReqIdRef.current = `SPK-${noSpk}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      issueDraftKeyRef.current = draftKey;
    }
    const reqId = issueReqIdRef.current;

    submittingRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/sparepart/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tx_type: 'OUT',
          item_id: selected.item_id,
          qty,
          no_spk: noSpk,
          equipment,
          technician_name: userName,
          purpose: 'Breakdown',
          remark: `Pengambilan part untuk SPK #${noSpk}`,
          request_id: reqId,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (res.status >= 400 && res.status < 500) {
          issueReqIdRef.current = null;
          issueDraftKeyRef.current = '';
        }
        setMsg({ type: 'err', text: d.error || 'Gagal mencatat pengambilan part.' });
        return;
      }
      issueReqIdRef.current = null;
      issueDraftKeyRef.current = '';
      const entryText = `${selected.item_id} ${selected.descriptions} (${qty} ${selected.unit})`;
      if (!d.duplicate) {
        onPartIssued?.(entryText, d.spk_version ? String(d.spk_version) : null);
      } else if (d.spk_version) {
        onPartIssued?.(entryText, String(d.spk_version));
      }
      setMsg({ type: 'ok', text: d.message || 'Stok berhasil dipotong & dicatat ke SPK.' });
      setSelected(null);
      setQty('1');
      await loadLinked();
    } catch {
      setMsg({
        type: 'err',
        text: 'Koneksi terganggu. Klik sekali lagi untuk memastikan transaksi tanpa pemotongan ganda.',
      });
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  async function handleCreatePrFromSpk() {
    if (!selected || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setMsg(null);
    const spkKodeEquipment =
      String(kodeEquipment || '').trim() ||
      resolvedKodeEquipment ||
      (selected.equipment &&
      selected.equipment.trim().toUpperCase() === equipment.trim().toUpperCase() &&
      selected.kode_equipment
        ? selected.kode_equipment.trim()
        : '');
    try {
      const res = await fetch('/api/sparepart/pr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          no_spk: noSpk,
          equipment,
          kode_equipment: spkKodeEquipment,
          purpose: 'Breakdown',
          urgency: 'Urgent',
          remark: `Pengajuan otomatis dari SPK #${noSpk} (${equipment})`,
          items: [
            {
              item_id: selected.item_id,
              qty,
              equipment,
              kode_equipment: spkKodeEquipment,
            },
          ],
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: d.error || 'Gagal membuat Purchase Request.' });
        return;
      }
      onPrCreated?.(d.pp_no || '');
      setMsg({
        type: 'ok',
        text: d.message || `PP ${d.pp_no} diajukan ke Manager Maintenance.`,
      });
      setSelected(null);
      setQty('1');
      await loadLinked();
    } catch {
      setMsg({
        type: 'err',
        text: 'Koneksi terganggu saat mengajukan PP. Silakan cek daftar PP sebelum mencoba lagi.',
      });
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/50 p-3">
      <div>
        <p className="text-xs font-bold text-sky-950">
          {allowViewPr ? `Integrasi Gudang Sparepart & Pengajuan PP (SPK #${noSpk})` : `Integrasi Gudang Sparepart (SPK #${noSpk})`}
        </p>
        <p className="text-[11px] text-slate-600">
          {allowViewPr ? 'Pilih part dari katalog untuk memotong stok otomatis (OUT) atau ajukan PP jika stok habis/Pending Part.' : 'Pilih part dari katalog untuk memotong stok otomatis (OUT).'}
        </p>
      </div>

      {(allowOut || allowPr) && (
        <div className="space-y-2">
          <input
            type="text"
            value={query}
            onChange={(e) => void handleSearch(e.target.value)}
            placeholder="Cari katalog part (ketik Item ID / nama barang)..."
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-sky-500 focus:outline-none"
          />

          {suggestions.length > 0 && (
            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-sm">
              {suggestions.map((s) => (
                <button
                  key={s.item_id}
                  type="button"
                  onClick={() => {
                    setSelected(s);
                    setQuery('');
                    setSuggestions([]);
                    setMsg(null);
                  }}
                  className="flex w-full items-center justify-between border-b border-slate-100 px-2.5 py-1.5 text-left text-xs hover:bg-sky-50"
                >
                  <span className="truncate">
                    <strong>{s.item_id}</strong> — {s.descriptions}
                  </span>
                  <span
                    className={`ml-2 shrink-0 font-bold ${
                      s.current_stock > 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    Stok: {s.current_stock} {s.unit}
                  </span>
                </button>
              ))}
            </div>
          )}

          {selected && (
            <div className="space-y-2 rounded-lg border border-sky-300 bg-white p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs">
                  <p className="font-bold text-slate-900">
                    {selected.item_id} — {selected.descriptions}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Stok tersedia:{' '}
                    <strong className={selected.current_stock > 0 ? 'text-emerald-700' : 'text-rose-600'}>
                      {selected.current_stock} {selected.unit}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded px-1.5 py-0.5 text-xs font-bold text-slate-500 hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-700">Qty:</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
                {allowOut && (
                  <button
                    type="button"
                    disabled={busy || selected.current_stock <= 0}
                    onClick={() => void handleIssuePart()}
                    className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-40"
                  >
                    {busy ? 'Memproses...' : 'Ambil dari Stok (OUT)'}
                  </button>
                )}
                {allowPr && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreatePrFromSpk()}
                    className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700 disabled:opacity-40"
                  >
                    {busy ? 'Memproses...' : 'Ajukan PP (Pending Part)'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {msg && (
        <p
          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
            msg.type === 'ok'
              ? 'bg-emerald-100 text-emerald-900'
              : 'bg-rose-100 text-rose-900'
          }`}
        >
          {msg.text}
        </p>
      )}

      {/* Daftar Part Terambil & PP Terkait SPK Ini */}
      {linkedTx.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            Part Diambil dari Gudang ({linkedTx.length})
          </p>
          {linkedTx.map((t) => (
            <div
              key={t.id_tx}
              className="flex items-center justify-between rounded bg-white px-2 py-1 text-[11px] text-slate-700"
            >
              <span className="truncate">
                <strong>{t.item_id}</strong> {t.descriptions}
              </span>
              <span className="ml-2 shrink-0 font-bold text-rose-700">
                -{t.qty} {t.unit}
              </span>
            </div>
          ))}
        </div>
      )}

      {allowViewPr && linkedPr.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            PP Diajukan dari SPK Ini ({linkedPr.length})
          </p>
          {linkedPr.map((p) => (
            <div
              key={p.id_pp}
              className="flex flex-wrap items-center justify-between gap-1 rounded bg-white px-2 py-1 text-[11px] text-slate-700"
            >
              <span className="truncate">
                <strong>{p.pp_no}</strong> • {p.item_id} ({p.qty} {p.unit})
              </span>
              <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                {p.po_status ? `PO: ${p.po_no || p.po_status}` : shortPrStatus(p.approval_status)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
