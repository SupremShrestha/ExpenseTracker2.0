package app.khata.ledger;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

public final class QuickWidget extends AppWidgetProvider {
    static PendingIntent open(Context context, String action) {
        // Explicit intents keep widget links inside this installation.
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("app.khata.ledger://widget/" + action))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.quick_widget);
        views.setOnClickPendingIntent(R.id.activity_link, open(context, "activity"));
        views.setOnClickPendingIntent(R.id.expense, open(context, "add-expense"));
        views.setOnClickPendingIntent(R.id.income, open(context, "add-income"));
        manager.updateAppWidget(ids, views);
    }
}
