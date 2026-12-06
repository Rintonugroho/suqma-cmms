package com.suqma.cmms;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SpkBadge")
public class SpkBadgePlugin extends Plugin {
    private static final int ID = 7416;
    private static final String CHANNEL = "spk_summary";
    private static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE); }

    private static synchronized void bindUser(Context ctx, int user) {
        if (prefs(ctx).getInt("user", 0) == user && user != 0) return;
        ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID);
        prefs(ctx).edit().clear().putInt("user", user).apply();
    }

    @PluginMethod public void bind(PluginCall call) {
        bindUser(getContext(), call.getInt("userId", 0));
        call.resolve();
    }
    @PluginMethod public void clear(PluginCall call) {
        bindUser(getContext(), 0);
        call.resolve();
    }
    @PluginMethod public void show(PluginCall call) {
        try {
            update(getContext(), call.getInt("userId", 0), call.getInt("open", 0), call.getInt("pending", 0),
                   Long.parseLong(call.getString("revision", "0")), "", "");
            call.resolve();
        } catch (RuntimeException e) { call.reject("Jumlah SPK tidak valid", e); }
    }

    static synchronized void update(Context ctx, int user, int open, int pending, long revision, String title, String detail) {
        SharedPreferences p = prefs(ctx);
        if (user <= 0 || user != p.getInt("user", 0) || revision < p.getLong("revision", 0) || open < 0 || pending < 0) return;
        NotificationManager manager = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (!androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        boolean changed = open != p.getInt("open", -1) || pending != p.getInt("pending", -1);
        int total = open + pending;
        if (total == 0) {
            manager.cancel(ID);
        } else if (changed || !title.isEmpty()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(CHANNEL, "SPK perlu ditindaklanjuti", NotificationManager.IMPORTANCE_HIGH);
                channel.setShowBadge(true);
                manager.createNotificationChannel(channel);
            }
            Intent intent = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            intent.putExtra("google.message_id", "spk-" + revision);
            intent.putExtra("type", "spk_badge");
            PendingIntent tap = PendingIntent.getActivity(ctx, ID, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String counts = open + " OPEN · " + pending + " PENDING PART";
            String heading = title.isEmpty() ? total + " SPK perlu ditindaklanjuti" : title;
            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentIntent(tap).setAutoCancel(true)
                .setContentTitle(heading).setContentText(counts).setNumber(total)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(detail.isEmpty() ? counts : detail + "\n" + counts));
            if (title.isEmpty()) builder.setSilent(true);
            manager.notify(ID, builder.build());
        }
        p.edit().putLong("revision", revision).putInt("open", open).putInt("pending", pending).apply();
    }
}
