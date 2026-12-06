package com.suqma.cmms;

import android.util.Log;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class SpkMessagingService extends MessagingService {
    @Override public void onMessageReceived(RemoteMessage message) {
        Map<String,String> data = message.getData();
        if ("spk_badge".equals(data.get("type"))) {
            try {
                SpkBadgePlugin.update(this, Integer.parseInt(data.get("user")), Integer.parseInt(data.get("open")),
                    Integer.parseInt(data.get("pending")), Long.parseLong(data.get("revision")),
                    data.get("title") == null ? "" : data.get("title"), data.get("detail") == null ? "" : data.get("detail"));
            } catch (NumberFormatException error) { Log.w("SpkBadge", "Jumlah SPK tidak valid", error); }
        }
        super.onMessageReceived(message);
    }
}
