package app.khata.ledger;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Date;

public final class BudgetWidget extends AppWidgetProvider {
    // RemoteViews cannot host a custom chart view. Draw only the small dial,
    // keeping the amounts as accessible, auto-sizing native text.
    static Bitmap gauge(Context context, int percent, String caption) {
        int size = Math.round(62 * context.getResources().getDisplayMetrics().density);
        Bitmap image = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(image);
        canvas.scale(size / 62f, size / 62f);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStrokeWidth(2.2f);
        paint.setStrokeCap(Paint.Cap.ROUND);
        int filled = percent <= 0 ? 0 : Math.max(1, Math.min(100, percent) * 40 / 100);
        for (int i = 0; i < 40; i++) {
            paint.setColor(i < filled ? 0xFFFFFFFF : 0xFF484848);
            canvas.drawLine(31, 1.6f, 31, 7.2f, paint);
            canvas.rotate(9, 31, 31);
        }
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        paint.setColor(0xFFFFFFFF);
        paint.setTextSize(percent > 100 ? 12 : percent == 100 ? 14 : 16);
        canvas.drawText(percent < 0 ? "No" : percent > 100 ? ">100%" : percent + "%", 31, 32, paint);
        paint.setTypeface(Typeface.DEFAULT);
        paint.setTextSize(10);
        paint.setColor(0xFFCDCDCD);
        canvas.drawText(percent < 0 ? "income" : caption, 31, 43, paint);
        return image;
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.budget_widget);
        SharedPreferences snapshot = WidgetSnapshot.prefs(context);
        String date = snapshot.getString("date", null);
        boolean current = WidgetSnapshot.current(snapshot);
        boolean planned = current && snapshot.contains("allowance") && snapshot.contains("remaining");
        // Launchers reuse old views. Reset every label, value and graphic on every update.
        views.setViewVisibility(R.id.budget_left_label, current ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.budget_right, current || date == null ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.budget_right_label, planned ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.budget_left_label, !current ? "" :
            context.getString(planned ? R.string.month_spent : R.string.today_spent));
        views.setTextViewText(R.id.budget_right_label, !planned ? "" :
            context.getString(snapshot.getBoolean("over", false) ? R.string.over_budget : R.string.remaining_amount));
        views.setContentDescription(R.id.budget_gauge, null);
        if (current) {
            Date updated = new Date(snapshot.getLong("updated", 0));
            views.setTextViewText(R.id.budget_date, DateFormat.format("MMM d", updated) + " · "
                + DateFormat.getTimeFormat(context).format(updated));
            views.setTextViewText(R.id.budget_title, context.getString(planned ? R.string.allowance : R.string.month_spent));
            views.setTextViewText(R.id.budget_value, snapshot.getString(planned ? "allowance" : "month.expenses", ""));
            views.setTextViewText(R.id.budget_detail, snapshot.getString(planned ? "month.expenses" : "today.expenses", "—"));
            views.setTextViewText(R.id.budget_right_value, planned ? snapshot.getString("remaining", "")
                : context.getString(R.string.set_budget));
            if (planned) {
                int percent = Math.min(100, Math.max(0, snapshot.getInt("percent", 0)));
                views.setImageViewBitmap(R.id.budget_gauge, gauge(context, percent, "used"));
                views.setContentDescription(R.id.budget_gauge, context.getString(R.string.budget_used, percent));
            } else {
                views.setImageViewResource(R.id.budget_gauge, R.drawable.widget_spending);
            }
        } else {
            views.setTextViewText(R.id.budget_date, "");
            views.setTextViewText(R.id.budget_title, context.getString(R.string.widget_budget));
            views.setTextViewText(R.id.budget_value, context.getString(R.string.hidden_amount));
            views.setTextViewText(R.id.budget_detail, context.getString(
                date == null ? R.string.hidden_budget : R.string.refresh_budget));
            views.setTextViewText(R.id.budget_right_value, date == null ? context.getString(R.string.open_khata) : "");
            views.setImageViewResource(R.id.budget_gauge, R.drawable.widget_lock);
        }
        views.setOnClickPendingIntent(R.id.budget_root, QuickWidget.open(context, "budget"));
        manager.updateAppWidget(ids, views);
    }
}
