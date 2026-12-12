'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (rawCode: string) => void;
}

export default function BarcodeScannerModal({
  open,
  onClose,
  onDetected,
}: BarcodeScannerModalProps) {
  const { tr } = useAppPreferences();
  const rawId = useId();
  const regionId = `suqma-qr-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
    scanFile: (file: File, showImage?: boolean) => Promise<string>;
    getRunningTrackCameraCapabilities?: () => {
      torchFeature?: () => { isSupported: () => boolean; apply: (on: boolean) => Promise<void> };
    };
  } | null>(null);
  const handledRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'IDLE' | 'STARTING' | 'READY' | 'ERROR'>('IDLE');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    handledRef.current = false;
    setCameraState('STARTING');
    setErrorMsg(null);
    setTorchSupported(false);
    setTorchOn(false);

    async function startScanner() {
      try {
        const mod = await import('html5-qrcode');
        if (cancelled) return;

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

        const scanner = new Html5Qrcode(regionId, {
          formatsToSupport,
          verbose: false,
        });
        scannerRef.current = scanner as unknown as typeof scannerRef.current;

        const onScanSuccess = (decodedText: string) => {
          if (handledRef.current) return;
          const clean = String(decodedText || '').trim();
          if (!clean) return;
          handledRef.current = true;
          try {
            navigator.vibrate?.(60);
          } catch {}
          void scanner
            .stop()
            .catch(() => {})
            .finally(() => {
              try {
                scanner.clear();
              } catch {}
              onDetected(clean);
              onClose();
            });
        };

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
              const w = Math.max(200, Math.min(300, Math.floor(viewfinderWidth * 0.82)));
              const h = Math.max(130, Math.min(220, Math.floor(viewfinderHeight * 0.52)));
              return { width: w, height: h };
            },
            aspectRatio: 1.333,
          },
          onScanSuccess,
          () => {}
        );

        if (cancelled) {
          await scanner.stop().catch(() => {});
          try {
            scanner.clear();
          } catch {}
          return;
        }

        setCameraState('READY');
        try {
          const caps = scanner.getRunningTrackCameraCapabilities();
          const torch = caps?.torchFeature?.();
          if (torch && torch.isSupported()) {
            setTorchSupported(true);
          }
        } catch {}
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err || '');
        setCameraState('ERROR');
        if (/permission|denied|NotAllowedError/i.test(msg)) {
          setErrorMsg(
            tr(
              'Izin kamera ditolak oleh browser/HP. Aktifkan izin kamera atau gunakan tombol "Ambil Foto Label" di bawah.',
              'Camera permission denied. Enable camera access or use "Capture Label Photo" below.'
            )
          );
        } else {
          setErrorMsg(
            tr(
              'Kamera langsung belum tersedia di perangkat ini. Anda tetap bisa memindai menggunakan tombol "Ambil Foto Label" di bawah.',
              'Live camera is unavailable on this device. You can still scan using "Capture Label Photo" below.'
            )
          );
        }
      }
    }

    const timer = window.setTimeout(() => {
      void startScanner();
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        void active
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              active.clear();
            } catch {}
          });
      }
    };
  }, [open, regionId, onClose, onDetected, tr]);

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

  async function handleScanImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileBusy(true);
    setErrorMsg(null);
    try {
      const mod = await import('html5-qrcode');
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod;

      // Hentikan live stream dulu bila sedang berjalan
      if (scannerRef.current) {
        await scannerRef.current.stop().catch(() => {});
        try {
          scannerRef.current.clear();
        } catch {}
      }

      const tempScanner = new Html5Qrcode(regionId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.ITF,
        ],
        verbose: false,
      });

      const decoded = await tempScanner.scanFile(file, false);
      try {
        tempScanner.clear();
      } catch {}

      const clean = String(decoded || '').trim();
      if (clean) {
        try {
          navigator.vibrate?.(60);
        } catch {}
        onDetected(clean);
        onClose();
      }
    } catch {
      setErrorMsg(
        tr(
          'QR Code / Barcode tidak terdeteksi pada foto tersebut. Pastikan label fokus, terang, dan tidak miring.',
          'No QR Code / Barcode detected in the photo. Ensure the label is focused and well-lit.'
        )
      );
    } finally {
      setFileBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4">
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
        <div className="space-y-3 p-4">
          <div className="relative overflow-hidden rounded-2xl bg-slate-950">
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
            {torchSupported && cameraState === 'READY' && (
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
              disabled={fileBusy}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 rounded-xl border border-sky-200 bg-sky-50 py-2.5 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
            >
              {fileBusy
                ? tr('Membaca label…', 'Reading label…')
                : tr('📷 Ambil Foto Label / Galeri', '📷 Capture Label Photo')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleScanImageFile(e)}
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
