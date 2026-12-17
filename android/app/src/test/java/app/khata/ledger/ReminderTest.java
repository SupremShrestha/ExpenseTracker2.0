package app.khata.ledger;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Intent;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.TimeZone;
import org.json.JSONArray;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ReminderTest {
    private final Application app = RuntimeEnvironment.getApplication();
    private final ShadowAlarmManager alarms = shadowOf(app.getSystemService(AlarmManager.class));
    private final NotificationManager notifications = app.getSystemService(NotificationManager.class);
    private final LocalDate due = LocalDate.now().plusDays(8);

    @Before public void grant() {
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
    }

    private long at(LocalDate day, int hour) {
        return day.atTime(hour, 15).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    private void expectNext(long when) {
        assertEquals(1, alarms.getScheduledAlarms().size());
        ShadowAlarmManager.ScheduledAlarm alarm = alarms.peekNextScheduledAlarm();
        assertEquals(AlarmManager.RTC_WAKEUP, alarm.getType());
        assertTrue(alarm.isAllowWhileIdle());
        assertEquals(when, alarm.getTriggerAtMs());
        assertEquals(ReminderReceiver.class.getName(),
            shadowOf(alarm.operation).getSavedIntent().getComponent().getClassName());
    }

    @Test public void closedAppDeliversOncePerStageAndChainsTheNextDate() {
        ReminderReceiver.replace(app, new JSONArray().put(due.toString()).put(due.plusDays(3).toString()), "09:15");
        long first = at(due.minusDays(3), 9);
        expectNext(first);
        ReminderReceiver.refresh(app, first);
        assertEquals("You have items coming up. Open Khata to review.",
            shadowOf(notifications).getNotification(3).extras.getString(Notification.EXTRA_TEXT));
        expectNext(at(due, 9));
        notifications.cancelAll();
        ReminderReceiver.refresh(app, first + 60000);
        assertEquals(0, notifications.getActiveNotifications().length);
        ReminderReceiver.refresh(app, at(due, 9));
        assertEquals("You have items due today. Open Khata to review.",
            shadowOf(notifications).getNotification(3).extras.getString(Notification.EXTRA_TEXT));
        expectNext(at(due.plusDays(3), 9));
        ReminderReceiver.refresh(app, at(due.plusDays(3), 9));
        assertNull(alarms.peekNextScheduledAlarm());
    }

    @Test public void editsRebootTravelAndCancellationUseLatestPlan() {
        ReminderReceiver.replace(app, new JSONArray().put(due.toString()), "09:15");
        LocalDate edited = due.plusDays(1);
        ReminderReceiver.replace(app, new JSONArray().put(edited.toString()), "18:15");
        long next = at(edited.minusDays(3), 18);
        expectNext(next);
        alarms.getNextScheduledAlarm();
        new ReminderReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
        expectNext(next);
        TimeZone original = TimeZone.getDefault();
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kathmandu"));
            new ReminderReceiver().onReceive(app, new Intent(Intent.ACTION_TIMEZONE_CHANGED));
            expectNext(at(edited.minusDays(3), 18));
        } finally {
            TimeZone.setDefault(original);
        }
        ReminderReceiver.replace(app, new JSONArray(), "18:15");
        assertNull(alarms.peekNextScheduledAlarm());
        ReminderReceiver.replace(app, new JSONArray().put(due.toString()), "09:15");
        ReminderReceiver.clear(app);
        new ReminderReceiver().onReceive(app, new Intent(Intent.ACTION_MY_PACKAGE_REPLACED));
        ReminderReceiver.refresh(app, at(due, 9));
        assertNull(alarms.peekNextScheduledAlarm());
        assertEquals(0, notifications.getActiveNotifications().length);
    }

    @Test public void blockedAndExpiredRemindersAreSilent() {
        ReminderReceiver.replace(app, new JSONArray().put(due.toString()), "09:15");
        shadowOf(app).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
        ReminderReceiver.refresh(app, at(due.minusDays(3), 9));
        assertEquals(0, notifications.getActiveNotifications().length);
        expectNext(at(due, 9));
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        ReminderReceiver.refresh(app, at(due.plusDays(1), 9));
        assertNull(alarms.peekNextScheduledAlarm());
        assertEquals(0, notifications.getActiveNotifications().length);
    }
}
