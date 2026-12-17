package app.khata.ledger;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "KhataAlerts", permissions = {
    @Permission(alias = "alerts", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public final class AlertsPlugin extends Plugin {
    private static final String CHANNEL = "khata-alerts";

    private static boolean channelBlocked(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26) return false;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    private static boolean needsPermission(Context context) {
        return Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(
            Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED;
    }

    static boolean allowed(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        return !needsPermission(context) && manager.areNotificationsEnabled() && !channelBlocked(manager);
    }

    @PluginMethod
    public void status(PluginCall call) {
        boolean canAsk = needsPermission(getContext()) && getPermissionState("alerts") != PermissionState.DENIED;
        JSObject result = new JSObject();
        result.put("permission", canAsk ? "default" : allowed(getContext()) ? "granted" : "denied");
        call.resolve(result);
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (needsPermission(getContext())) requestPermissionForAlias("alerts", call, "afterRequest");
        else status(call);
    }

    @PermissionCallback
    private void afterRequest(PluginCall call) {
        status(call);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Context context = getContext();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Intent intent;
        if (Build.VERSION.SDK_INT >= 26) {
            boolean channel = manager.areNotificationsEnabled() && channelBlocked(manager);
            intent = new Intent(channel ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
                                        : Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            if (channel) intent.putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.getPackageName()));
        }
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Open Settings → Apps → Khata → Notifications.");
        }
    }

    // Never accept transaction details from the WebView for lock-screen display.
    static void post(Context context, boolean test) {
        post(context, test ? 2 : 1, test ? "Device notifications are on." : "Open Khata to review your alerts.");
    }

    static void post(Context context, int id, String message) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!allowed(context)) throw new SecurityException("Notifications blocked");
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                "Budget and payment alerts", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent launch = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE);
        manager.notify(id, new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.khata_mark)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(message)
            .setAutoCancel(true)
            .setContentIntent(open)
            .build());
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            ReminderReceiver.replace(getContext(), call.getArray("dates"), call.getString("time"));
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Could not update reminders.");
        }
    }

    @PluginMethod
    public void cancelReminders(PluginCall call) {
        ReminderReceiver.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void show(PluginCall call) {
        try {
            post(getContext(), call.getBoolean("test", false));
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Could not show a notification.");
        }
    }
}
