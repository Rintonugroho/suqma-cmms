'use client';

import { useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';
import UniversalQrScannerModal from '@/components/UniversalQrScannerModal';
import { ActionButton, StatusBadge } from '@/components/ui';
import { formatLocaleTimeWib } from '@/lib/designSystem';

export interface PmQrTargetMachine {
  kode_equipment: string;
  equipment: string;
}

export interface PmQrVerificationBannerProps {
  availableMachines: PmQrTargetMachine[];
  verifiedEquipment: {
    kode_equipment: string;
    equipment: string;
    scannedAt: string;
  } | null;
  onVerified: (info: { kode_equipment: string; equipment: string; scannedAt: string } | null) => void;
}

export default function PmQrVerificationBanner({
  availableMachines,
  verifiedEquipment,
  onVerified,
}: PmQrVerificationBannerProps) {
  const { tr } = useAppPreferences();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [mismatchMessage, setMismatchMessage] = useState<string | null>(null);

  async function handleRawCode(rawCode: string) {
    setScannerOpen(false);
    setChecking(true);
    setMismatchMessage(null);

    try {
      const res = await fetch('/api/qr/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ code: rawCode }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.found) {
        setMismatchMessage(
          String(
            data?.error ||
              tr('Kode QR tidak dikenali di master mesin.', 'QR code not recognized in equipment master.')
          )
        );
        return;
      }

      if (data.entityType !== 'EQUIPMENT' && data.entityType !== 'SUB_EQUIPMENT') {
        setMismatchMessage(
          tr(
            `QR yang dipindai bertipe ${String(data.entityType)}, bukan QR Mesin/Equipment.`,
            `Scanned QR is of type ${String(data.entityType)}, not an Equipment QR.`
          )
        );
        return;
      }

      const scannedKode = String(data.data?.kode_equipment || '').trim().toUpperCase();
      const scannedName = String(data.data?.equipment || '').trim();

      const matched = availableMachines.find(
        (m) =>
          m.kode_equipment.trim().toUpperCase() === scannedKode ||
          m.equipment.trim().toUpperCase() === scannedName.toUpperCase()
      );

      if (!matched) {
        setMismatchMessage(
          tr(
            `Mesin ${scannedKode || scannedName} tidak memiliki jadwal PM aktif pada tanggal/filter yang dipilih.`,
            `Equipment ${scannedKode || scannedName} has no active PM schedule in the selected date/filter.`
          )
        );
        return;
      }

      onVerified({
        kode_equipment: matched.kode_equipment,
        equipment: matched.equipment,
        scannedAt: new Date().toISOString(),
      });
    } catch {
      setMismatchMessage(
        tr(
          'Gagal memverifikasi QR ke server. Periksa koneksi jaringan.',
          'Failed to verify QR with server. Check your network connection.'
        )
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="min-w-0 space-y-1 text-center">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="flex flex-wrap items-center justify-center gap-2 [&_button]:min-h-11 md:[&_button]:min-h-10">
          {verifiedEquipment && (
            <ActionButton
              variant="ghost"
              size="sm"
              onClick={() => {
                setMismatchMessage(null);
                onVerified(null);
              }}
            >
              {tr('Reset Filter QR', 'Clear QR Filter')}
            </ActionButton>
          )}
          <ActionButton
            variant="secondary"
            size="sm"
            loading={checking}
            onClick={() => {
              setMismatchMessage(null);
              setScannerOpen(true);
            }}
          >
            {tr('Scan QR Mesin', 'Scan Equipment QR')}
          </ActionButton>
        </div>
      </div>

      {verifiedEquipment ? <StatusBadge label={tr('Terverifikasi','Verified') + ' · ' + verifiedEquipment.equipment + ' · ' + formatLocaleTimeWib(verifiedEquipment.scannedAt)} tone="success" dot /> : <p className="text-xs text-slate-500">{tr('Pilihan manual tersedia','Manual selection available')}</p>}
      {mismatchMessage && (
        <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          {mismatchMessage}
        </div>
      )}

      <UniversalQrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onRawDetected={(code) => void handleRawCode(code)}
        titleId="Verifikasi QR Mesin — Preventive Maintenance"
        titleEn="Verify Machine QR — Preventive Maintenance"
        hintId="Pindai stiker QR pada mesin yang akan diperiksa. Hasil scan hanya mencocokkan checklist dan tidak otomatis menyelesaikan PM."
        hintEn="Scan the QR label on the machine to inspect. Scanning only verifies the checklist and never auto-completes PM."
      />
    </div>
  );
}
