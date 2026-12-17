package app.khata.ledger;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

final class WidgetSnapshot {
    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("khata_widget", Context.MODE_PRIVATE);
    }

    static boolean current(SharedPreferences snapshot) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date())
            .equals(snapshot.getString("date", null));
    }

    // Keep only display totals and normalized bar heights. An empty update clears
    // the entire snapshot before refreshing every pinned copy of every provider.
    static void publish(Context context, JSONObject data) {
        SharedPreferences.Editor editor = prefs(context).edit().clear();
        JSONObject month = data.optJSONObject("month");
        JSONObject today = data.optJSONObject("today");
        if (data.has("date") && month != null && today != null) {
            editor.putString("date", data.optString("date"))
                .putString("balance", data.optString("balance"))
                .putInt("todayCount", data.optInt("todayCount"))
                .putLong("updated", System.currentTimeMillis());
            for (String period : new String[]{"today", "week", "month"}) {
                JSONObject totals = data.optJSONObject(period);
                if (totals == null) continue;
                editor.putString(period + ".expenses", totals.optString("expenses"))
                    .putString(period + ".income", totals.optString("income"))
                    .putString(period + ".net", totals.optString("net"))
                    .putInt(period + ".percent", totals.optInt("spentPercent", -1));
            }
            if (data.has("allowance")) {
                editor.putString("allowance", data.optString("allowance"))
                    .putString("remaining", data.optString("remaining"))
                    .putBoolean("over", data.optBoolean("over"))
                    .putInt("percent", data.optInt("percent"));
            }
            JSONArray bars = data.optJSONArray("weekBars");
            if (bars != null && bars.length() == 7) {
                for (int i = 0; i < 7; i++) {
                    editor.putInt("bar" + i, Math.min(100, Math.max(0, bars.optInt(i))));
                }
            }
        }
        editor.apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (AppWidgetProvider provider : new AppWidgetProvider[]{new BudgetWidget(),
                new SummaryWidget.Today(), new SummaryWidget.Week(), new SummaryWidget.Month(), new SummaryWidget.Balance()}) {
            int[] ids = manager.getAppWidgetIds(new ComponentName(context, provider.getClass()));
            if (ids.length > 0) provider.onUpdate(context, manager, ids);
        }
    }
}
