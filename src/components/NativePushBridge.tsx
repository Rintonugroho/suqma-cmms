'use client';

import { useEffect, useRef } from 'react';

interface PushPlugin {
  requestPermissions: () => Promise<{ receive: string }>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description: string;
    importance: number;
    visibility: number;
    sound: string;
    vibration: boolean;
  }) => Promise<void>;
  register: () => Promise<void>;
  addListener: (
    eventName: string,
    cb: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => void }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    PushNotifications?: PushPlugin;
  };
}

export default function NativePushBridge({
  userId,
  onPushReceived,
}: {
  userId: number;
  onPushReceived?: (title: string) => void;
}) {
  const onPushRef = useRef(onPushReceived);
  useEffect(() => {
    onPushRef.current = onPushReceived;
  }, [onPushReceived]);

  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    const push = cap?.Plugins?.PushNotifications;
    if (!cap?.isNativePlatform?.() || !push) return;

    const handles: Array<{ remove: () => void }> = [];
    let cancelled = false;

    async function setupNativePush() {
      if (!push) return;
      try {
        if (push.createChannel) {
          await push.createChannel({
            id: 'spk_urgent',
            name: 'Notifikasi SPK Maintenance',
            description: 'Peringatan SPK baru & Breakdown mesin SUQMA CMMS',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
          });
        }

        const perm = await push.requestPermissions();
        if (perm.receive !== 'granted' || cancelled) return;

        const regHandle = await push.addListener('registration', async (tokenObj) => {
          const token = String(tokenObj?.value || '');
          if (!token) return;
          localStorage.setItem('suqma_fcm_token', token);
          await fetch('/api/push/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token,
              platform: cap?.getPlatform?.() || 'android',
            }),
          });
        });
        handles.push(regHandle);

        const recvHandle = await push.addListener('pushNotificationReceived', (notif) => {
          const title = String(notif?.title || 'SPK Baru Masuk');
          onPushRef.current?.(title);
        });
        handles.push(recvHandle);

        const actionHandle = await push.addListener('pushNotificationActionPerformed', () => {
          onPushRef.current?.('Membuka daftar SPK terbaru...');
        });
        handles.push(actionHandle);

        await push.register();
      } catch (err) {
        console.error('Native push setup error:', err);
      }
    }

    setupNativePush();

    return () => {
      cancelled = true;
      handles.forEach((h) => h.remove());
    };
  }, [userId]);

  return null;
}
