package app.khata.ledger;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.view.View;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAppWidgetManager;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class WidgetTest {
    private final Application app = RuntimeEnvironment.getApplication();
    private final ShadowAppWidgetManager widgets = shadowOf(AppWidgetManager.getInstance(app));

    private String text(int widget, int field) {
        TextView label = widgets.getViewFor(widget).findViewById(field);
        return label.getText().toString();
    }

    private void checkAction(View button, String action) {
        assertTrue(button.performClick());
        Intent intent = shadowOf(app).getNextStartedActivity();
        assertEquals(MainActivity.class.getName(), intent.getComponent().getClassName());
        assertEquals(Intent.ACTION_VIEW, intent.getAction());
        assertEquals("app.khata.ledger://widget/" + action, intent.getDataString());
    }

    @Test public void quickActionsAreDistinctAndExplicit() {
        int id = widgets.createWidget(QuickWidget.class, R.layout.quick_widget);
        checkAction(widgets.getViewFor(id).findViewById(R.id.expense), "add-expense");
        checkAction(widgets.getViewFor(id).findViewById(R.id.income), "add-income");
    }

    @Test public void budgetClearsAmountsOnPrivacyChangeAndStaleDate() {
        int id = widgets.createWidget(BudgetWidget.class, R.layout.budget_widget);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        assertEquals("••••", text(id, R.id.budget_value));
        BudgetWidget.publish(app, today, "900.00", "50.00");
        assertEquals("50.00", text(id, R.id.budget_value));
        assertTrue(text(id, R.id.budget_detail).contains("900.00"));
        checkAction(widgets.getViewFor(id).findViewById(R.id.budget_root), "budget");
        BudgetWidget.publish(app, null, null, null);
        assertEquals("••••", text(id, R.id.budget_value));
        assertFalse(text(id, R.id.budget_detail).contains("900.00"));
        BudgetWidget.publish(app, today, "900.00", null);
        assertEquals("900.00", text(id, R.id.budget_value));
        BudgetWidget.publish(app, "2000-01-01", "100.00", "20.00");
        assertEquals("••••", text(id, R.id.budget_value));
        assertEquals(app.getString(R.string.refresh_budget), text(id, R.id.budget_detail));
    }
}
