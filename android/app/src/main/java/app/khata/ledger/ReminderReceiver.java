package app.khata.ledger;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;

// Only the next wake-up is registered. The private snapshot contains local dates,
// the chosen time and delivery markers, so a cold start never needs the WebView.
public final class ReminderReceiver extends BroadcastReceiver {
    private static final int REMINDER = 3;
    private static final String PREFS = "khata_reminders";

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static PendingIntent wakeup(Context context) {
        return PendingIntent.getBroadcast(context, REMINDER, new Intent(context, ReminderReceiver.class),
            PendingIntent.FLAG_IMMUTABLE);
    }

    static synchronized void clear(Context context) {
        prefs(context).edit().clear().apply();
        context.getSystemService(AlarmManager.class).cancel(wakeup(context));
        context.getSystemService(NotificationManager.class).cancel(REMINDER);
    }

    static synchronized void replace(Context context, JSONArray dates, String time) {
        if (dates == null || dates.length() > 367 || time == null || !time.matches("([01]\\d|2[0-3]):[0-5]\\d"))
            throw new IllegalArgumentException("Invalid schedule");
        Set<String> due = new HashSet<>();
        for (int i = 0; i < dates.length(); i++) {
            String date = dates.optString(i);
            if (!date.matches("\\d{4}-\\d{2}-\\d{2}")) throw new IllegalArgumentException("Invalid date");
            due.add(date);
        }
        prefs(context).edit().putStringSet("due", due).putString("time", time).apply();
        refresh(context, System.currentTimeMillis());
    }

    @Override public void onReceive(Context context, Intent intent) {
        // Re-read the latest schedule even if an older alarm was already in flight.
        refresh(context, System.currentTimeMillis());
    }

    static synchronized void refresh(Context context, long now) {
        SharedPreferences prefs = prefs(context);
        String time = prefs.getString("time", null);
        if (time == null) return;
        Set<String> dates = prefs.getStringSet("due", Collections.emptySet());
        Set<String> sent = new HashSet<>(prefs.getStringSet("sent", Collections.emptySet()));
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        String today = iso.format(new Date(now));
        sent.removeIf(key -> key.substring(1).compareTo(today) < 0);
        Set<String> ready = new HashSet<>();
        long next = Long.MAX_VALUE;
        Calendar clock = Calendar.getInstance(Locale.US);
        int hour = Integer.parseInt(time.substring(0, 2));
        int minute = Integer.parseInt(time.substring(3));
        clock.setTimeInMillis(now);
        clock.set(Calendar.HOUR_OF_DAY, hour);
        clock.set(Calendar.MINUTE, minute);
        clock.set(Calendar.SECOND, 0);
        clock.set(Calendar.MILLISECOND, 0);
        long todayAtTime = clock.getTimeInMillis();
        for (String date : dates) {
            if (date.compareTo(today) < 0) continue;
            clock.clear();
            clock.set(Integer.parseInt(date.substring(0, 4)), Integer.parseInt(date.substring(5, 7)) - 1,
                Integer.parseInt(date.substring(8)), hour, minute);
            // Calendar arithmetic preserves local wall time across DST and travel.
            long due = clock.getTimeInMillis();
            clock.add(Calendar.DAY_OF_MONTH, -3);
            boolean advance = date.compareTo(today) > 0 && !sent.contains("a" + date);
            if (advance) {
                long early = Math.max(clock.getTimeInMillis(), todayAtTime);
                if (early <= now) ready.add("a" + date);
                else next = Math.min(next, early);
            }
            if (!sent.contains("d" + date)) {
                if (due <= now) ready.add("d" + date);
                else next = Math.min(next, due);
            }
        }

        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (next == Long.MAX_VALUE) alarms.cancel(wakeup(context));
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wakeup(context));

        if (!ready.isEmpty() && AlertsPlugin.allowed(context)) {
            try {
                AlertsPlugin.post(context, REMINDER, ready.contains("d" + today)
                    ? "You have items due today. Open Khata to review."
                    : "You have items coming up. Open Khata to review.");
                sent.addAll(ready);
            } catch (SecurityException ignored) {
                // Permission may be revoked between checking and posting.
            }
        }
        prefs.edit().putStringSet("sent", sent).apply();
    }
}
