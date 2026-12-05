import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type SendResponse } from 'firebase-admin/messaging';
import { sql } from '@/lib/db';

export interface SpkNotifyPayload {
  no_spk: number | string;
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

    const tokenRows = await sql`
      SELECT d.fcm_token
      FROM device_push_tokens d
      JOIN master_teknisi m ON m.id_teknisi = d.id_teknisi
      WHERE m.status_akun = 'ACTIVE'
    `;
    const tokens = tokenRows.map((r) => String(r.fcm_token)).filter(Boolean);
    if (tokens.length === 0) return false;

    const kondisi = String(spk.kondisi_mesin_saat_lapor || '');
    const isBreakdown = kondisi.toUpperCase().includes('BREAKDOWN');
    const title = isBreakdown
      ? `URGENT BREAKDOWN — SPK #${spk.no_spk}`
      : `SPK BARU #${spk.no_spk} — ${spk.equipment || 'Mesin'}`;
    const body = `${spk.equipment || '-'}${spk.sub_equipment ? ' (' + spk.sub_equipment + ')' : ''}: ${String(
      spk.masalah || 'Laporan baru masuk'
    ).slice(0, 140)}`;

    const response = await messaging.sendEachForMulticast({
      tokens,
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

    const staleTokens: string[] = [];
    response.responses.forEach((resp: SendResponse, idx: number) => {
      if (!resp.success && resp.error) {
        const code = resp.error.code;
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token'
        ) {
          staleTokens.push(tokens[idx]);
        }
      }
    });

    if (staleTokens.length > 0) {
      await sql`DELETE FROM device_push_tokens WHERE fcm_token = ANY(${staleTokens}::text[])`;
    }

    return response.successCount > 0;
  } catch (err) {
    console.error('Gagal kirim native FCM push:', err);
    return false;
  }
}

export async function notifyNewSpk(spk: SpkNotifyPayload): Promise<boolean> {
  const [emailRes, pushRes] = await Promise.allSettled([
    sendEmailWebhook(spk),
    sendNativePush(spk),
  ]);
  const emailOk = emailRes.status === 'fulfilled' && emailRes.value;
  const pushOk = pushRes.status === 'fulfilled' && pushRes.value;
  return emailOk || pushOk;
}
