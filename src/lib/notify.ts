function isNotificationsDisabled(): boolean {
  return String(process.env.DISABLE_NOTIFICATIONS || '').trim().toLowerCase() === 'true';
}

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type SendResponse } from 'firebase-admin/messaging';
import { sql } from '@/lib/db';
import { getSpkBadges } from '@/lib/spkBadge';

export interface SpkNotifyPayload {
  no_spk: number | string;
  assignedTo?: string;
  tanggal?: unknown;
  jam_kejadian?: unknown;
  departemen?: string | null;
  shift?: string | null;
  requester?: string | null;
  equipment?: string | null;
  sub_equipment?: string | null;
  kondisi_mesin_saat_lapor?: string | null;
  masalah?: string | null;
}

export interface RolePushOptions {
  roles?: string[];
  targetNames?: string[];
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

const DISPATCHER_ROLES = new Set(['STAFF_SUPERVISOR', 'SUPERVISOR', 'MGR_MAINTENANCE', 'ADMIN']);

function getFirebaseMessaging() {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  if (!b64) return null;

  if (!getApps().length) {
    const serviceAccount = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    initializeApp({
      credential: cert(serviceAccount),
    });
  }
  return getMessaging();
}

export async function sendRolePushNotification(opts: RolePushOptions): Promise<boolean> {
  if (isNotificationsDisabled()) return false;
  try {
    const messaging = getFirebaseMessaging();
    if (!messaging) return false;

    const roleSet = new Set<string>();
    for (const r of opts.roles || []) {
      const norm = String(r || '').trim().toUpperCase();
      if (!norm) continue;
      roleSet.add(norm);
      if (norm === 'STAFF_SUPERVISOR') roleSet.add('SUPERVISOR');
      if (norm === 'SUPERVISOR') roleSet.add('STAFF_SUPERVISOR');
    }
    const roleList = Array.from(roleSet);
    const nameList = Array.from(
      new Set(
        (opts.targetNames || [])
          .map((n) => String(n || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );

    if (roleList.length === 0 && nameList.length === 0) return false;

    const tokenRows = await sql`
      SELECT DISTINCT d.fcm_token
      FROM device_push_tokens d
      JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
      WHERE m.status_akun = 'ACTIVE'
        AND (
          (cardinality(${roleList}::text[]) > 0
            AND UPPER(TRIM(COALESCE(m.role_akses, ''))) = ANY(${roleList}::text[]))
          OR (cardinality(${nameList}::text[]) > 0
            AND (
              LOWER(TRIM(COALESCE(m.nama_panggilan, ''))) = ANY(${nameList}::text[])
              OR LOWER(TRIM(COALESCE(m.nama_karyawan, ''))) = ANY(${nameList}::text[])
            ))
        )
    `;
    const tokens = tokenRows.map((r) => String(r.fcm_token)).filter(Boolean);
    if (tokens.length === 0) return false;

    const title = String(opts.title || 'Notifikasi SUQMA CMMS').slice(0, 120);
    const body = String(opts.body || '').slice(0, 200);
    const url = opts.url || '/dashboard';

    let sent = 0;
    const staleTokens: string[] = [];

    for (let start = 0; start < tokens.length; start += 500) {
      const chunk = tokens.slice(start, start + 500);
      const response = await messaging.sendEachForMulticast({
        tokens: chunk,
        notification: { title, body },
        android: {
          priority: 'high',
          notification: {
            channelId: 'spk_urgent',
            sound: 'default',
            defaultVibrateTimings: true,
            visibility: 'public',
            ...(opts.tag ? { tag: opts.tag } : {}),
          },
        },
        data: {
          type: 'procurement_alert',
          title,
          detail: body,
          url,
        },
      });
      sent += response.successCount;
      response.responses.forEach((resp: SendResponse, idx: number) => {
        if (!resp.success && resp.error) {
          const code = resp.error.code;
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            staleTokens.push(chunk[idx]);
          }
        }
      });
    }

    if (staleTokens.length > 0) {
      await sql`DELETE FROM device_push_tokens WHERE fcm_token = ANY(${staleTokens}::text[])`;
    }

    return sent > 0;
  } catch (err) {
    console.error('Gagal kirim role push notification:', err);
    return false;
  }
}

async function sendEmailWebhook(spk: SpkNotifyPayload): Promise<boolean> {
  const webhookUrl = process.env.GAS_NOTIFY_URL;
  const secret = process.env.CRON_SECRET;
  if (!webhookUrl || !secret) return false;

  try {
    const tglStr =
      spk.tanggal instanceof Date
        ? spk.tanggal.toISOString().slice(0, 10)
        : String(spk.tanggal || '').slice(0, 10);

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        secret,
        spk: {
          no_spk: spk.no_spk,
          tanggal: tglStr,
          jam_kejadian: spk.jam_kejadian ? String(spk.jam_kejadian).slice(0, 8) : '',
          departemen: spk.departemen || '',
          shift: spk.shift || '',
          requester: spk.requester || '',
          equipment: spk.equipment || '',
          sub_equipment: spk.sub_equipment || 'UMUM / SELURUH MESIN',
          kondisi_mesin_saat_lapor: spk.kondisi_mesin_saat_lapor || '-',
          masalah: spk.masalah || '',
        },
      }),
    });
    return res.ok;
  } catch (err) {
    console.error('Gagal kirim email webhook:', err);
    return false;
  }
}

async function sendNativePush(spk: SpkNotifyPayload): Promise<boolean> {
  try {
    const messaging = getFirebaseMessaging();
    if (!messaging) return false;

    const kondisi = String(spk.kondisi_mesin_saat_lapor || '');
    const isBreakdown = kondisi.toUpperCase().includes('BREAKDOWN');

    const tokenRows = await sql`
      SELECT d.fcm_token
      FROM device_push_tokens d
      JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
      WHERE m.status_akun = 'ACTIVE'
        AND d.platform IS DISTINCT FROM 'android-spk-v2'
        AND UPPER(TRIM(COALESCE(m.role_akses, 'TEKNISI'))) IN ('STAFF_SUPERVISOR', 'SUPERVISOR', 'MGR_MAINTENANCE', 'ADMIN', 'TEKNISI')
    `;
    const tokens = tokenRows.map((r) => String(r.fcm_token)).filter(Boolean);
    if (tokens.length === 0) return false;

    const title = isBreakdown
      ? `URGENT BREAKDOWN — SPK #${spk.no_spk}`
      : `SPK BARU #${spk.no_spk} — ${spk.equipment || 'Mesin'}`;
    const body = `${spk.equipment || '-'}${spk.sub_equipment ? ' (' + spk.sub_equipment + ')' : ''}: ${String(
      spk.masalah || 'Laporan baru masuk'
    ).slice(0, 140)}`;

    let sent = 0;
    const staleTokens: string[] = [];

    for (let start = 0; start < tokens.length; start += 500) {
      const chunk = tokens.slice(start, start + 500);
      const response = await messaging.sendEachForMulticast({
        tokens: chunk,
        notification: { title, body },
        android: {
          priority: 'high',
          notification: {
            channelId: 'spk_urgent',
            sound: 'default',
            defaultVibrateTimings: true,
            visibility: 'public',
          },
        },
        data: {
          no_spk: String(spk.no_spk),
          url: '/dashboard',
        },
      });

      sent += response.successCount;
      response.responses.forEach((resp: SendResponse, idx: number) => {
        if (!resp.success && resp.error) {
          const code = resp.error.code;
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            staleTokens.push(chunk[idx]);
          }
        }
      });
    }

    if (staleTokens.length > 0) {
      await sql`DELETE FROM device_push_tokens WHERE fcm_token = ANY(${staleTokens}::text[])`;
    }

    return sent > 0;
  } catch (err) {
    console.error('Gagal kirim native FCM push:', err);
    return false;
  }
}

// Send absolute snapshots. Each device accepts only its current user and newest revision.
export async function syncSpkBadges(spk?: SpkNotifyPayload): Promise<boolean> {
  if (isNotificationsDisabled()) return false;
  try {
    const messaging = getFirebaseMessaging();
    if (!messaging) return false;
    const badges = await getSpkBadges(null);
    if (!badges.length) return false;
    const byUser = new Map(badges.map((b) => [b.userId, b]));
    const devices = await sql`
      SELECT d.id_teknisi, d.fcm_token FROM device_push_tokens d
      JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
      WHERE d.platform = 'android-spk-v2' AND m.status_akun = 'ACTIVE'
    `;
    const assignedTargets = spk?.assignedTo
      ? spk.assignedTo
          .split(',')
          .map((name) => name.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const breakdown = String(spk?.kondisi_mesin_saat_lapor || '')
      .toUpperCase()
      .includes('BREAKDOWN');

    const messages = devices.flatMap((d) => {
      const badge = byUser.get(Number(d.id_teknisi));
      if (!badge) return [];

      let relevant = false;
      if (spk) {
        if (assignedTargets.length > 0) {
          const nick = badge.nickname.trim().toLowerCase();
          const full = badge.fullName.trim().toLowerCase();
          relevant = assignedTargets.includes(nick) || assignedTargets.includes(full);
        } else if (DISPATCHER_ROLES.has(badge.role)) {
          relevant = true;
        } else if (badge.role === 'TEKNISI') {
          relevant = true;
        }
      }

      const alertPrefix =
        assignedTargets.length > 0
          ? 'Tugas SPK'
          : breakdown
            ? 'URGENT BREAKDOWN'
            : 'SPK Baru';

      return [
        {
          token: String(d.fcm_token),
          android: { priority: 'high' as const },
          data: {
            type: 'spk_badge',
            user: String(badge.userId),
            open: String(badge.open),
            pending: String(badge.pending),
            revision: badge.revision,
            title: relevant && spk ? `${alertPrefix} #${spk.no_spk}` : '',
            detail:
              relevant && spk
                ? [spk.equipment, spk.masalah].filter(Boolean).join(' · ').slice(0, 180)
                : '',
          },
        },
      ];
    });

    let sent = 0;
    for (let start = 0; start < messages.length; start += 500) {
      const batch = messages.slice(start, start + 500);
      const response = await messaging.sendEach(batch);
      sent += response.successCount;
      const stale = response.responses.flatMap((r, i) =>
        [
          'messaging/registration-token-not-registered',
          'messaging/invalid-registration-token',
        ].includes(r.error?.code || '')
          ? [batch[i].token]
          : []
      );
      if (stale.length) {
        await sql`DELETE FROM device_push_tokens WHERE fcm_token = ANY(${stale}::text[])`;
      }
    }
    return sent > 0;
  } catch (error) {
    console.error('Gagal sinkronisasi badge SPK:', error);
    return false;
  }
}

export async function notifyNewSpk(spk: SpkNotifyPayload): Promise<boolean> {
  if (isNotificationsDisabled()) return false;
  const [emailRes, pushRes, badgeRes] = await Promise.allSettled([
    sendEmailWebhook(spk),
    sendNativePush(spk),
    syncSpkBadges(spk),
  ]);
  const emailOk = emailRes.status === 'fulfilled' && emailRes.value;
  const pushOk = pushRes.status === 'fulfilled' && pushRes.value;
  return emailOk || pushOk || (badgeRes.status === 'fulfilled' && badgeRes.value);
}
