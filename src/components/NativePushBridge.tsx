'use client';

import { useEffect, useRef } from 'react';

export interface SpkBadge {
  userId: number;
  open: number;
  pending: number;
  revision: string;
}

interface BadgePlugin {
  bind(options: { userId: number }): Promise<void>;
  show(options: SpkBadge): Promise<void>;
  clear(): Promise<void>;
}

function capacitor() {
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export async function clearSpkDevice() {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return;
  await cap.Plugins?.SpkBadge?.clear().catch(() => {});
  const token = localStorage.getItem('suqma_fcm_token');
  if (token) await fetch('/api/push/register', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => {});
  localStorage.removeItem('suqma_fcm_token');
}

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
    SpkBadge?: BadgePlugin;
  };
}

export default function NativePushBridge({
  userId,
  onPushReceived,
  onPushOpened,
  badge,
}: {
  userId: number;
  badge: SpkBadge | null;
  onPushOpened: () => void;
  onPushReceived?: (title: string) => void;
}) {
  useEffect(() => {
    const plugin = capacitor()?.Plugins?.SpkBadge;
    if (badge?.userId === userId && plugin) {
      void plugin.show(badge).catch(console.error);
    }
  }, [badge, userId]);

  const opened = useRef(onPushOpened);
  useEffect(() => { opened.current = onPushOpened; }, [onPushOpened]);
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
        await cap?.Plugins?.SpkBadge?.bind({ userId });
        if (cancelled) return;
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
          if (!token || cancelled) return;
          localStorage.setItem('suqma_fcm_token', token);
          await fetch('/api/push/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token,
              platform: cap?.Plugins?.SpkBadge ? 'android-spk-v2' : cap?.getPlatform?.() || 'android',
            }),
          });
        });
        handles.push(regHandle);

        const recvHandle = await push.addListener('pushNotificationReceived', (notif) => {
          const data = notif.data as { type?: string; title?: string } | undefined;
          const title = String(notif.title || data?.title || (data?.type === 'spk_badge' ? 'Jumlah SPK diperbarui' : 'SPK Baru Masuk'));
          onPushRef.current?.(title);
        });
        handles.push(recvHandle);

        const actionHandle = await push.addListener('pushNotificationActionPerformed', () => {
          opened.current();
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
