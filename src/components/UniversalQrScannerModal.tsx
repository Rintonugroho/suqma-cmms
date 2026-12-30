'use client';
import { armMediaPlayAbortGuard } from '@/lib/suppressMediaAbort';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import { StatusBadge } from '@/components/ui';
import { resolveOperationalTone } from '@/lib/designSystem';
import type { QrResolvePayload } from '@/app/api/qr/resolve/route';

export interface UniversalQrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onResolvedAction?: (payload: QrResolvePayload, actionId: string) => void;
  onRawDetected?: (rawCode: string) => void;
  titleId?: string;
  titleEn?: string;
  hintId?: string;
  hintEn?: string;
}

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

let scannerQueue: Promise<void> = Promise.resolve();
function enqueueScanner(task: () => Promise<void>) {
  scannerQueue = scannerQueue.then(task).catch(() => {});
}

export default function UniversalQrScannerModal(props: UniversalQrScannerModalProps) {
  if (!props.open) return null;
  return <UniversalQrSession {...props} />;
}

function UniversalQrSession({
  onClose,
  onResolvedAction,
  onRawDetected,
  titleId = 'Universal QR & Barcode Scanner',
  titleEn = 'Universal QR & Barcode Scanner',
  hintId = 'Arahkan kamera ke QR Mesin, Sparepart, Lokasi Rak, SPK, PP, PO, atau Titik Inspeksi.',
  hintEn = 'Point camera at Equipment, Sparepart, Rack Location, SPK, PR, PO, or Inspection QR.',
}: UniversalQrScannerModalProps) {
  const { tr } = useAppPreferences();
  const rawId = useId();
  const regionId = `suqma-uqr-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'denied' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<QrResolvePayload | null>(null);

  const scannerRef = useRef<import('html5-qrcode').Html5Qrcode | null>(null);
  const resolvingRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const mountedRef = useRef(true);
  const skipHistoryBackRef = useRef(false);

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
    } catch {
      // Abaikan error saat menghentikan stream yang sudah mati
    }
    try {
      inst.clear();
    } catch {
      // Abaikan error clear
    }
  }, []);

  const handleCloseSafe = useCallback(() => {
    enqueueScanner(async () => {
      await stopCamera();
    });
    onClose();
  }, [onClose, stopCamera]);

  // Android Back Button & Escape key: tutup scanner terlebih dahulu
  useEffect(() => {
    const stateTag = { suqmaQrModal: true };
    let pushed = false;
    try {
      window.history.pushState(stateTag, '');
      pushed = true;
    } catch {
      pushed = false;
    }

    const onPopState = () => {
      pushed = false;
      handleCloseSafe();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCloseSafe();
    };
    const onPageHide = () => {
      skipHistoryBackRef.current = true;
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', onPageHide);
      if (!skipHistoryBackRef.current && pushed && window.history.state?.suqmaQrModal) {
        try {
          window.history.back();
        } catch {
          // Abaikan
        }
      }
    };
  }, [handleCloseSafe]);

  const resolveCode = useCallback(
    async (rawCode: string, fromCamera: boolean) => {
      const clean = rawCode.trim();
      if (!clean || resolvingRef.current) return;

      const now = Date.now();
      if (
        fromCamera &&
        lastScanRef.current.code === clean &&
        now - lastScanRef.current.at < 2500
      ) {
        return;
      }
      lastScanRef.current = { code: clean, at: now };

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(70);
        } catch {
          // Abaikan bila perangkat menolak vibrasi
        }
      }

      if (onRawDetected) {
        enqueueScanner(async () => {
          await stopCamera();
        });
        onRawDetected(clean);
        return;
      }

      resolvingRef.current = true;
      setResolving(true);
      setResolveError(null);
      setResolved(null);

      try {
        const res = await fetch('/api/qr/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ code: clean }),
        });
        const data = await res.json().catch(() => ({}));
        if (!mountedRef.current) return;

        if (!res.ok || !data?.found) {
          setResolveError(
            String(
              data?.error ||
                tr(
                  'Kode QR tidak dikenali atau Anda tidak memiliki izin akses.',
                  'QR code not recognized or you do not have permission.'
                )
            )
          );
          return;
        }

        enqueueScanner(async () => {
          await stopCamera();
        });
        setResolved(data as QrResolvePayload);
      } catch {
        if (!mountedRef.current) return;
        setResolveError(
          tr(
            'Gagal menghubungi server validasi QR. Periksa koneksi jaringan Anda.',
            'Failed to reach QR validation server. Check your network connection.'
          )
        );
      } finally {
        resolvingRef.current = false;
        if (mountedRef.current) setResolving(false);
      }
    },
    [onRawDetected, stopCamera, tr]
  );

  // Lifecycle kamera WebView / Mobile / Desktop
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    if (resolved) {
      enqueueScanner(async () => {
        await stopCamera();
      });
      return () => {
        mountedRef.current = false;
      };
    }

    enqueueScanner(async () => {
      await stopCamera();
      if (cancelled || !mountedRef.current) return;

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (mountedRef.current) {
          setCameraState('unavailable');
          setCameraError(
            tr(
              'Kamera tidak tersedia di perangkat/browser ini. Gunakan input kode manual di bawah.',
              'Camera is unavailable on this device/browser. Use manual code input below.'
            )
          );
        }
        return;
      }

      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled || !mountedRef.current) return;

        const el = document.getElementById(regionId);
        if (!el || !el.isConnected) return;
        armMediaPlayAbortGuard(5000);

        const scanner = new Html5Qrcode(regionId, { verbose: false });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode },
          {
            fps: 10,
            qrbox: (vw: number, vh: number) => {
              const side = Math.max(180, Math.min(270, Math.floor(Math.min(vw, vh) * 0.72)));
              return { width: side, height: side };
            },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            void resolveCode(decodedText, true);
          },
          () => {
            // Abaikan frame tanpa QR
          }
        );

        if (cancelled || !mountedRef.current) {
          await stopCamera();
          return;
        }

        setCameraState('active');
        setCameraError(null);
        setTorchOn(false);

        // Deteksi dukungan lampu senter (flashlight)
        try {
          const videoEl = el.querySelector('video');
          const stream = videoEl?.srcObject as MediaStream | null;
          const track = stream?.getVideoTracks?.()[0];
          const caps = (track?.getCapabilities?.() || {}) as TorchCapabilities;
          setTorchSupported(Boolean(caps.torch));
        } catch {
          setTorchSupported(false);
        }
      } catch (err: unknown) {
        if (cancelled || !mountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err || '');
        const denied = /permission|denied|notallowed/i.test(msg);
        setCameraState(denied ? 'denied' : 'unavailable');
        setCameraError(
          denied
            ? tr(
                'Izin kamera ditolak. Aktifkan izin kamera pada pengaturan browser/APK atau ketik kode secara manual.',
                'Camera permission denied. Enable camera permission in browser/APK settings or enter code manually.'
              )
            : tr(
                'Kamera tidak dapat dibuka saat ini. Anda tetap dapat memasukkan kode QR/Item ID secara manual.',
                'Camera could not be started. You can still enter the QR code / Item ID manually.'
              )
        );
      }
    });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      armMediaPlayAbortGuard(3000);
      const el = document.getElementById(regionId);
      const videoEl = el?.querySelector('video');
      if (videoEl) {
        try {
          videoEl.pause();
        } catch {}
      }
      enqueueScanner(async () => {
        await stopCamera();
      });
    };
  }, [facingMode, regionId, resolveCode, resolved, stopCamera, tr]);

  async function toggleTorch() {
    try {
      const el = document.getElementById(regionId);
      const videoEl = el?.querySelector('video');
      const stream = videoEl?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks?.()[0];
      if (!track) return;
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  function handleSwitchCamera() {
    setCameraState('starting');
    setCameraError(null);
    setTorchOn(false);
    setTorchSupported(false);
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  }

  function handleResetScan() {
    setResolved(null);
    setResolveError(null);
    setManualCode('');
    setCameraState('starting');
  }

  const entityLabelMap: Record<string, string> = {
    EQUIPMENT: tr('Mesin / Equipment', 'Equipment'),
    SUB_EQUIPMENT: tr('Sub-Equipment', 'Sub-Equipment'),
    PART: tr('Sparepart', 'Sparepart'),
    LOCATION: tr('Lokasi Rak / Bin', 'Storage Location'),
    PM_POINT: tr('Titik Inspeksi PM', 'PM Inspection Point'),
    PDM_POINT: tr('Titik Pengukuran PdM', 'PdM Inspection Point'),
    SPK: tr('Work Order (SPK)', 'Work Order (SPK)'),
    PP: tr('Purchase Request (PP)', 'Purchase Request (PR)'),
    PO: tr('Purchase Order (PO)', 'Purchase Order (PO)'),
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(titleId, titleEn)}
      className="fixed inset-0 z-[80] flex flex-col bg-slate-950/90 sm:items-center sm:justify-center sm:p-4"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-2xl sm:border sm:border-slate-700 sm:shadow-2xl">
        {/* Header Scanner */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#0F172A] px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-white">{tr(titleId, titleEn)}</h2>
            <p className="truncate text-[11px] text-slate-300">
              {tr('Otomatis kenali Mesin, Part, Lokasi, SPK, PP & PO', 'Auto-detect Equipment, Part, Location, SPK, PR & PO')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!resolved && torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label={tr('Lampu senter', 'Flashlight')}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xs transition ${
                  torchOn
                    ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z" />
                </svg>
              </button>
            )}
            {!resolved && cameraState === 'active' && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                aria-label={tr('Ganti kamera', 'Switch camera')}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-4 w-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M20 7h-3l-2-2H9L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 13a3 3 0 0 1 5.2-2m.8 2a3 3 0 0 1-5.2 2" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={handleCloseSafe}
              aria-label={tr('Tutup scanner', 'Close scanner')}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body Scanner / Result */}
        <div className="flex-1 overflow-y-auto">
          {!resolved ? (
            <div className="flex flex-col">
              {/* Camera Viewport */}
              <div className="relative flex min-h-[300px] items-center justify-center bg-black sm:min-h-[320px]">
                <div id={regionId} className="w-full overflow-hidden" />

                {cameraState === 'active' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-52 w-52 rounded-2xl border-2 border-sky-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                      <span className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-4 border-t-4 border-sky-400" />
                      <span className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-4 border-t-4 border-sky-400" />
                      <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-4 border-l-4 border-sky-400" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-4 border-r-4 border-sky-400" />
                    </div>
                  </div>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 p-6 text-center">
                    <span className="h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                    <p className="text-xs font-medium text-slate-300">
                      {tr('Menyiapkan kamera belakang...', 'Initializing rear camera...')}
                    </p>
                  </div>
                )}

                {(cameraState === 'denied' || cameraState === 'unavailable') && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-6 w-6">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.5 6H15l2 2h3a2 2 0 0 1 2 2v8m-2.5 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2h2" />
                      </svg>
                    </div>
                    <p className="max-w-xs text-xs leading-relaxed text-slate-300">
                      {cameraError}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-3 bg-[#0F172A] p-4">
                <p className="text-center text-xs text-slate-300">{tr(hintId, hintEn)}</p>

                {resolving && (
                  <div className="flex items-center justify-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
                    <span>{tr('Memvalidasi kode ke server...', 'Validating code with server...')}</span>
                  </div>
                )}

                {resolveError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2.5 text-xs font-medium text-rose-200">
                    {resolveError}
                  </div>
                )}

                {/* Input Kode Manual Fallback */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void resolveCode(manualCode, false);
                  }}
                  className="space-y-1.5 border-t border-slate-800 pt-3"
                >
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {tr('Atau Masukkan Kode Manual', 'Or Enter Code Manually')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder={tr(
                        'Contoh: SMP-001, M-0036, #SPK-89, 013/47/SMP/...',
                        'Example: SMP-001, M-0036, #SPK-89, 013/47/SMP/...'
                      )}
                      className="min-h-[44px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 text-base text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none sm:text-xs"
                    />
                    <button
                      type="submit"
                      disabled={resolving || !manualCode.trim()}
                      className="min-h-[44px] shrink-0 rounded-lg bg-[#0369A1] px-4 text-xs font-bold text-white hover:bg-[#075985] disabled:opacity-45"
                    >
                      {tr('Cek', 'Check')}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          ) : (
            /* Hasil Validasi Server + Aksi Kontekstual */
            <div className="space-y-4 bg-white p-5 text-[#0F172A]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#0369A1] ring-1 ring-sky-200">
                      {entityLabelMap[resolved.entityType] || resolved.entityType}
                    </span>
                    {resolved.statusLabel && (
                      <StatusBadge
                        label={resolved.statusLabel}
                        tone={resolveOperationalTone(resolved.statusLabel)}
                        dot
                      />
                    )}
                  </div>
                  <h3 className="mt-2 text-base font-bold text-[#0F172A]">{resolved.title}</h3>
                  {resolved.subtitle && (
                    <p className="mt-0.5 text-xs text-[#475569]">{resolved.subtitle}</p>
                  )}
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
                  ✓
                </span>
              </div>

              {/* Detail Ringkas Khusus Part / Equipment */}
              {resolved.entityType === 'PART' && (
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-center">
                  <div>
                    <p className="text-[11px] text-[#64748B]">{tr('Stok Aktual', 'Actual Stock')}</p>
                    <p className="mt-0.5 text-base font-bold text-[#0F172A]">
                      {String(resolved.data.current_stock ?? 0)} {String(resolved.data.unit || '')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#64748B]">{tr('Min Stok', 'Min Stock')}</p>
                    <p className="mt-0.5 text-base font-bold text-[#0F172A]">
                      {String(resolved.data.min_stock ?? 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#64748B]">{tr('Lokasi', 'Location')}</p>
                    <p className="mt-0.5 truncate text-sm font-bold text-[#0F172A]">
                      {String(resolved.data.location || '—')}
                    </p>
                  </div>
                </div>
              )}

              {resolved.entityType === 'EQUIPMENT' && (
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F5F7FA] p-3 text-xs">
                  <div>
                    <p className="text-[#64748B]">{tr('SPK Aktif', 'Active WO')}</p>
                    <p className="mt-0.5 text-base font-bold text-[#0F172A]">
                      {Array.isArray(resolved.data.active_spks) ? resolved.data.active_spks.length : 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">{tr('Sparepart Terkait', 'Linked Parts')}</p>
                    <p className="mt-0.5 text-base font-bold text-[#0F172A]">
                      {String(resolved.data.linked_parts_count ?? 0)}
                    </p>
                  </div>
                </div>
              )}

              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-[#64748B]">
                {tr(
                  'Keamanan: Pemindaian tidak mengeksekusi transaksi otomatis. Pilih tindakan di bawah untuk melanjutkan.',
                  'Security: Scanning never executes transactions automatically. Choose an action below to continue.'
                )}
              </p>

              <div className="flex flex-col gap-2">
                {resolved.actions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      const prevHref = window.location.href;
                      if (act.id === 'CREATE_SPK_EQ') {
                        skipHistoryBackRef.current = true;
                      }
                      onResolvedAction?.(resolved, act.id);
                      if (window.location.href !== prevHref) {
                        skipHistoryBackRef.current = true;
                      }
                      handleCloseSafe();
                    }}
                    className={`min-h-[44px] w-full rounded-xl px-4 text-sm font-semibold transition ${
                      act.primary
                        ? 'bg-[#0369A1] text-white hover:bg-[#075985]'
                        : 'border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-slate-50'
                    }`}
                  >
                    {tr(act.labelId, act.labelEn)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleResetScan}
                  className="min-h-[40px] w-full rounded-xl border border-transparent text-xs font-semibold text-[#475569] hover:bg-slate-100"
                >
                  {tr('Pindai QR Lain', 'Scan Another QR')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
