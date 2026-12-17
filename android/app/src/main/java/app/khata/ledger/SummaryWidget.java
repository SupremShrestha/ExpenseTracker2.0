package app.khata.ledger;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Date;

// Each public provider has a distinct Android identity and can be pinned independently.
public abstract class SummaryWidget extends AppWidgetProvider {
    public static final class Today extends SummaryWidget {
        public Today() { super("today", R.string.today_title, "activity"); }
    }

    public static final class Week extends SummaryWidget {
        public Week() { super("week", R.string.week_title, "week"); }
    }

    public static final class Month extends SummaryWidget {
        public Month() { super("month", R.string.month_title, "month"); }
    }

    public static final class Balance extends SummaryWidget {
        public Balance() { super("month", R.string.balance_title, "home"); }
    }

    private final String period;
    private final int title;
    private final String action;

    private SummaryWidget(String period, int title, String action) {
        this.period = period;
        this.title = title;
        this.action = action;
    }

    private static Bitmap bars(Context context, SharedPreferences data) {
        float density = context.getResources().getDisplayMetrics().density;
        Bitmap image = Bitmap.createBitmap(Math.round(48 * density), Math.round(14 * density), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(image);
        canvas.scale(density, density);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        for (int day = 0; day < 7; day++) {
            int percent = data.getInt("bar" + day, 0);
            paint.setColor(percent == 0 ? 0xFF707070 : 0xFFFFFFFF);
            float top = percent == 0 ? 12 : Math.min(11, 14 - percent * .14f);
            canvas.drawRoundRect(day * 7, top, day * 7 + 5, 14, 1.5f, 1.5f, paint);
        }
        return image;
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        SharedPreferences data = WidgetSnapshot.prefs(context);
        RemoteViews card = new RemoteViews(context.getPackageName(), R.layout.budget_widget);
        boolean visible = WidgetSnapshot.current(data) && data.contains(period + ".net");
        boolean balance = this instanceof Balance;
        boolean week = this instanceof Week;
        boolean today = this instanceof Today;
        card.setTextViewText(R.id.budget_title, context.getString(title));
        card.setOnClickPendingIntent(R.id.budget_root, QuickWidget.open(context, action));
        if (today) {
            card.setOnClickPendingIntent(R.id.budget_left, QuickWidget.open(context, visible ? "add-expense" : action));
            card.setOnClickPendingIntent(R.id.budget_right, QuickWidget.open(context, visible ? "add-income" : action));
        }

        card.setViewVisibility(R.id.budget_left_label, visible ? View.VISIBLE : View.GONE);
        card.setViewVisibility(R.id.budget_right_label, visible ? View.VISIBLE : View.GONE);
        card.setViewVisibility(R.id.week_bars, week && visible ? View.VISIBLE : View.GONE);
        if (week) card.setImageViewBitmap(R.id.week_bars, visible ? bars(context, data) : null);
        if (visible) {
            Date updated = new Date(data.getLong("updated", 0));
            String month = DateFormat.format("MMM", updated).toString();
            String stamp = DateFormat.getTimeFormat(context).format(updated);
            if (today) {
                int count = data.getInt("todayCount", 0);
                stamp = context.getResources().getQuantityString(R.plurals.expense_count, count, count);
            }
            if (!week) stamp = DateFormat.format("MMM d", updated) + " · " + stamp;
            card.setTextViewText(R.id.budget_date, stamp);
            card.setTextViewText(R.id.budget_value, data.getString(balance ? "balance" : period + ".net", ""));
            card.setTextViewText(R.id.budget_left_label, balance ? context.getString(R.string.month_expenses, month)
                : context.getString(R.string.widget_expenses));
            card.setTextViewText(R.id.budget_right_label, balance ? context.getString(R.string.month_income, month)
                : context.getString(R.string.widget_income));
            card.setTextViewText(R.id.budget_detail, data.getString(period + ".expenses", ""));
            card.setTextViewText(R.id.budget_right_value, data.getString(period + ".income", ""));
            int percent = data.getInt(period + ".percent", -1);
            card.setImageViewBitmap(R.id.budget_gauge, BudgetWidget.gauge(context, percent, "spent"));
            card.setContentDescription(R.id.budget_gauge, percent < 0 ? context.getString(R.string.no_income) :
                context.getString(R.string.spent_ratio, percent > 100 ? "More than 100%" : percent + "%"));
        } else {
            // RemoteViews can be reapplied to the old view. Clear all visible and accessible data.
            card.setTextViewText(R.id.budget_date, "");
            card.setTextViewText(R.id.budget_value, context.getString(R.string.hidden_amount));
            card.setTextViewText(R.id.budget_left_label, "");
            card.setTextViewText(R.id.budget_right_label, "");
            card.setTextViewText(R.id.budget_detail, context.getString(data.contains("date")
                ? R.string.widget_refresh : R.string.hidden_budget));
            card.setTextViewText(R.id.budget_right_value, context.getString(R.string.open_khata));
            card.setImageViewResource(R.id.budget_gauge, R.drawable.widget_lock);
            card.setContentDescription(R.id.budget_gauge, null);
        }
        manager.updateAppWidget(ids, card);
    }
}
