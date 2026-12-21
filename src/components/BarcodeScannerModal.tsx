'use client';
import { armMediaPlayAbortGuard } from '@/lib/suppressMediaAbort';

import { useLayoutEffect, useId, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (rawCode: string) => void;
}


let jobs = Promise.resolve();

function enqueue(task: () => Promise<void>) {
  jobs = jobs.then(task).catch(() => {
    console.warn('Scanner task failed');
  });
}

export default function BarcodeScannerModal(
  props: BarcodeScannerModalProps
) {
  return props.open ? <ScanSession {...props} /> : null;
}

function ScanSession({
  onClose,
  onDetected
}: BarcodeScannerModalProps) {
  const { tr } = useAppPreferences();
  const rawId = useId();
  const regionId = `suqma-qr-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;


  const scannerRef =
    useRef<import('html5-qrcode').Html5Qrcode | null>(null);

  const latest = useRef({
    onClose,
    onDetected,
    tr
  });

  useLayoutEffect(() => {
    latest.current = { onClose, onDetected, tr };
  });

  const [mode, setMode] =
    useState<'live' | 'photo' | File>('live');

  const [retry, setRetry] = useState(0);

  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || !document.hidden
  );

  const enabled = mode !== 'live' || visible;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'IDLE' | 'STARTING' | 'READY' | 'ERROR'>('IDLE');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);


  useLayoutEffect(() => {
    const hide = () => setVisible(false);
    const show = () => setVisible(!document.hidden);

    document.addEventListener('visibilitychange', show);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);

    return () => {
      document.removeEventListener('visibilitychange', show);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    };
  }, []);

  useLayoutEffect(() => {

    if (!enabled || (mode === 'live' && document.hidden)) {
      return;
    }

    let dead = false;
    let done = false;
    let running = false;

    let cam:
      import('html5-qrcode').Html5Qrcode | null = null;

    const root = document.getElementById(regionId);

    async function release() {

      const c = cam;

      if (!c) return;

      cam = null;
      scannerRef.current = null;

      const stream =
        root?.querySelector('video')?.srcObject;

      try {
        if (running) await c.stop();
      } catch {}

      if (stream && 'getTracks' in stream) {
        for (const track of stream.getTracks()) {
          try {
            if (track.readyState !== 'ended') {
              track.stop();
            }
          } catch {}
        }
      }

      try {
        c.clear();
      } catch {}
    }

    function accept(raw: string) {

      const value = raw.trim();

      if (!value || dead || done) return;

      done = true;

      enqueue(async () => {

        await release();

        if (dead) return;

        try {
          navigator.vibrate?.(60);
        } catch {}

        latest.current.onDetected(value);
        latest.current.onClose();

      });
    }

    enqueue(async () => {

      if (dead) return;

      setTorchOn(false);
      setTorchSupported(false);
      setErrorMsg(null);

      setFileBusy(
        mode !== 'live' && mode !== 'photo'
      );

      setCameraState(
        mode === 'live' ? 'STARTING' : 'IDLE'
      );

      if (mode === 'photo') return;

      try {

        if (
          mode === 'live' &&
          (
            !window.isSecureContext ||
            !navigator.mediaDevices?.getUserMedia
          )
        ) {
          throw new Error('Unavailable');
        }

        const mod = await import('html5-qrcode');
        if (dead) return;

        const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod;
        const formatsToSupport = [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.CODABAR,
        ];

        const hostEl = document.getElementById(regionId);
        if (!hostEl || !hostEl.isConnected) return;
        armMediaPlayAbortGuard(5000);

        const scanner = new Html5Qrcode(regionId, {
          formatsToSupport,
          verbose: false,
        });


        cam = scanner;

        if (mode !== 'live') {

          const code = await scanner.scanFile(
            mode,
            false
          );

          if (!code.trim()) {
            throw new Error('Empty');
          }

          accept(code);
          return;
        }

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10 },
          accept,
          () => {}
        );

        running = true;

        if (dead || done) {
          armMediaPlayAbortGuard(3000);
          await release();
          return;
        }

        scannerRef.current = scanner;

        setCameraState('READY');

        try {

          const caps =
            scanner.getRunningTrackCapabilities() as {
              focusMode?: string[]
            };

          if (caps.focusMode?.includes('continuous')) {

            void scanner.applyVideoConstraints({
              advanced: [
                {
                  focusMode: 'continuous'
                } as MediaTrackConstraintSet
              ]
            }).catch(() => {});

          }

        } catch {}

        try {
          const caps = scanner.getRunningTrackCameraCapabilities();
          const torch = caps?.torchFeature?.();
          if (torch && torch.isSupported()) {
            setTorchSupported(true);
          }
        } catch {}


      } catch (err) {

        armMediaPlayAbortGuard(3000);
        await release();

        if (dead || done) return;

        const t = latest.current.tr;
        const msg = String(err);

        const reason = msg.match(
          /NotAllowedError|SecurityError|NotReadableError|AbortError|NotFoundError|OverconstrainedError|Unavailable/i
        )?.[0];

        if (mode === 'live') {
          console.warn(
            '[SUQMA camera]',
            reason || 'start failed'
          );
        }

        setCameraState('ERROR');
        setFileBusy(false);

        setErrorMsg(
          mode !== 'live'

          ? t(
              'Foto tidak terbaca. Pilih foto lain.',
              'Try another photo.'
            )

          : /NotAllowed|denied|permission|SecurityError/i.test(msg)

          ? t(
              'Akses kamera ditolak. Izinkan Kamera di setelan aplikasi atau situs lalu coba lagi.',
              'Check camera permission.'
            )

          : /NotReadable|in use|busy/i.test(msg)

          ? t(
              'Kamera sibuk. Tutup aplikasi kamera lain.',
              'Camera busy. Close other camera apps.'
            )

          : /NotFound|Overconstrained/i.test(msg)

          ? t(
              'Kamera tidak ditemukan. Gunakan foto.',
              'Camera not found. Use a photo.'
            )

          : t(
              'Kamera tidak tersedia. Coba lagi atau gunakan foto.',
              'Camera unavailable. Retry or use a photo.'
            )
        );

      }

    });

    return () => {
      dead = true;
      enqueue(release);
    };

  }, [enabled, mode, retry, regionId]);

  async function handleToggleTorch() {
    const active = scannerRef.current;
    if (!active?.getRunningTrackCameraCapabilities) return;
    try {
      const torch = active.getRunningTrackCameraCapabilities()?.torchFeature?.();
      if (torch && torch.isSupported()) {
        const next = !torchOn;
        await torch.apply(next);
        setTorchOn(next);
      }
    } catch {}
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl">
        {/* Header Modal */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {tr('Scan QR Code / Barcode Sparepart', 'Scan Sparepart QR / Barcode')}
            </h2>
            <p className="text-[11px] text-slate-500">
              {tr(
                'Arahkan kamera ke label QR atau Barcode Item ID',
                'Point the camera at the Item ID QR code or barcode'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            {tr('Tutup', 'Close')}
          </button>
        </div>

        {/* Viewport Kamera */}
        <div className="space-y-3 overflow-y-auto p-4">
          {mode !== 'live' && (
            <p className="text-sm text-slate-700">
              {tr(
                'Pilih foto label yang jelas dari galeri.',
                'Choose a clear label image from your gallery.'
              )}
            </p>
          )}
          <div hidden={mode === 'photo' || cameraState === 'ERROR'} className="relative overflow-hidden rounded-2xl bg-slate-950">
            <div id={regionId} className="min-h-[260px] w-full" />
            {cameraState === 'STARTING' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs font-semibold text-white">
                {tr('Membuka kamera belakang…', 'Opening rear camera…')}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              {errorMsg}
            </div>
          )}

          {/* Tombol Aksi: Flash & Fallback Ambil Foto Label */}
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'live' && torchSupported && cameraState === 'READY' && (
              <button
                type="button"
                onClick={() => void handleToggleTorch()}
                className={`flex-1 rounded-xl border py-2.5 text-xs font-bold transition ${
                  torchOn
                    ? 'border-amber-400 bg-amber-100 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {torchOn ? tr('🔦 Senter: ON', '🔦 Flash: ON') : tr('🔦 Nyalakan Senter', '🔦 Turn On Flash')}
              </button>
            )}



            <button
              type="button"
              className="rounded-lg border p-3 text-xs font-bold text-slate-700"
              onClick={() => {
                setMode('live');
                setRetry(n => n + 1);
              }}
            >
              {mode === 'live'
                ? tr('Coba lagi', 'Retry')
                : tr('Kembali ke kamera', 'Back to camera')}
            </button>

            <button
              type="button"
              disabled={fileBusy || (mode === 'photo' && cameraState !== 'IDLE')}
              onClick={() => {
                if (mode === 'live') {
                  setMode('photo');
                } else {
                  fileInputRef.current?.click();
                }
              }}
              className="flex-1 rounded-xl border border-sky-200 bg-sky-50 py-2.5 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
            >
              {mode === 'live' ? tr('Mode foto', 'Photo mode') : fileBusy
                ? tr('Membaca label…', 'Reading label…')
                : tr('📷 Pilih foto label', '📷 Choose label photo')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) setMode(file);
                }}
              className="hidden"
            />
          </div>

          <p className="text-center text-[10px] text-slate-400">
            {tr(
              'Mendukung QR Code, Code 128, Code 39, EAN-13, EAN-8, dan UPC.',
              'Supports QR Code, Code 128, Code 39, EAN-13, EAN-8, and UPC.'
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
