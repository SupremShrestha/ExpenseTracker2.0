package app.khata.ledger;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class AlertsTest {
    private final Application app = RuntimeEnvironment.getApplication();
    private final NotificationManager manager = app.getSystemService(NotificationManager.class);

    @Test public void alertsRequirePermissionAndAnEnabledChannel() {
        shadowOf(app).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
        assertFalse(AlertsPlugin.allowed(app));
        assertThrows(SecurityException.class, () -> AlertsPlugin.post(app, false));
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        assertTrue(AlertsPlugin.allowed(app));
        manager.createNotificationChannel(new NotificationChannel("khata-alerts",
            "Budget and payment alerts", NotificationManager.IMPORTANCE_NONE));
        assertFalse(AlertsPlugin.allowed(app));
        assertThrows(SecurityException.class, () -> AlertsPlugin.post(app, true));
        assertEquals(0, manager.getActiveNotifications().length);
    }

    @Test public void privateAlertOpensKhataAndTestDoesNotReplaceIt() throws Exception {
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        AlertsPlugin.post(app, false);
        AlertsPlugin.post(app, false);
        AlertsPlugin.post(app, true);
        assertEquals(2, manager.getActiveNotifications().length);
        Notification alert = shadowOf(manager).getNotification(1);
        assertEquals("Open Khata to review your alerts.", alert.extras.getString(Notification.EXTRA_TEXT));
        assertEquals("Device notifications are on.", shadowOf(manager).getNotification(2)
            .extras.getString(Notification.EXTRA_TEXT));
        assertNotNull(manager.getNotificationChannel(alert.getChannelId()));
        alert.contentIntent.send();
        assertEquals(MainActivity.class.getName(), shadowOf(app).getNextStartedActivity().getComponent().getClassName());
    }
}
