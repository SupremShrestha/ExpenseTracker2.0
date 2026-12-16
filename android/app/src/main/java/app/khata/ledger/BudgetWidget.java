package app.khata.ledger;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.text.format.DateFormat;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public final class BudgetWidget extends AppWidgetProvider {
    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("khata_widget", Context.MODE_PRIVATE);
    }

    static void publish(Context context, String date, String spent, String allowance) {
        SharedPreferences.Editor editor = prefs(context).edit().clear();
        if (date != null && spent != null) {
            editor.putString("date", date).putString("spent", spent)
                .putString("allowance", allowance).putLong("updated", System.currentTimeMillis());
        }
        editor.apply();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, BudgetWidget.class));
        if (ids.length > 0) new BudgetWidget().onUpdate(context, manager, ids);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.budget_widget);
        SharedPreferences snapshot = prefs(context);
        String date = snapshot.getString("date", null);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (today.equals(date)) {
            String allowance = snapshot.getString("allowance", null);
            String spent = snapshot.getString("spent", "");
            Date updated = new Date(snapshot.getLong("updated", 0));
            views.setTextViewText(R.id.budget_date, DateFormat.format("MMM d", updated) + " · "
                + DateFormat.getTimeFormat(context).format(updated));
            views.setTextViewText(R.id.budget_title, allowance == null ? context.getString(R.string.month_spent) : context.getString(R.string.allowance));
            views.setTextViewText(R.id.budget_value, allowance == null ? spent : allowance);
            views.setTextViewText(R.id.budget_detail, allowance == null ? context.getString(R.string.set_budget)
                : context.getString(R.string.spent_amount, spent));
        } else {
            // Launchers can reuse an existing view. Explicitly erase every old amount.
            views.setTextViewText(R.id.budget_date, "");
            views.setTextViewText(R.id.budget_title, context.getString(R.string.allowance));
            views.setTextViewText(R.id.budget_value, context.getString(R.string.hidden_amount));
            views.setTextViewText(R.id.budget_detail, context.getString(
                date == null ? R.string.hidden_budget : R.string.refresh_budget));
        }
        views.setOnClickPendingIntent(R.id.budget_root, QuickWidget.open(context, "budget"));
        manager.updateAppWidget(ids, views);
    }
}
