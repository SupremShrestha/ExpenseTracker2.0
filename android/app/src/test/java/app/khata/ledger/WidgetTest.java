package app.khata.ledger;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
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
        checkAction(widgets.getViewFor(id).findViewById(R.id.activity_link), "activity");
        checkAction(widgets.getViewFor(id).findViewById(R.id.expense), "add-expense");
        checkAction(widgets.getViewFor(id).findViewById(R.id.income), "add-income");
    }

    private final String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());

    private JSONObject planned() throws Exception {
        return new JSONObject().put("date", today).put("spent", "Rs 18,450.00")
            .put("allowance", "Rs 525.00").put("remaining", "Rs 11,550.00")
            .put("percent", 61).put("over", false);
    }

    @Test public void budgetClearsAmountsOnPrivacyChangeAndStaleDate() throws Exception {
        int id = widgets.createWidget(BudgetWidget.class, R.layout.budget_widget);
        assertEquals("••••", text(id, R.id.budget_value));
        BudgetWidget.publish(app, planned());
        assertEquals("Rs 525.00", text(id, R.id.budget_value));
        assertEquals("Rs 18,450.00", text(id, R.id.budget_detail));
        assertEquals("Rs 11,550.00", text(id, R.id.budget_right_value));
        assertEquals("61% used", widgets.getViewFor(id).findViewById(R.id.budget_gauge).getContentDescription());
        checkAction(widgets.getViewFor(id).findViewById(R.id.budget_root), "budget");
        BudgetWidget.publish(app, planned().put("over", true).put("percent", 100));
        assertEquals("Over budget", text(id, R.id.budget_right_label));
        BudgetWidget.publish(app, new JSONObject());
        assertEquals("••••", text(id, R.id.budget_value));
        assertEquals("Amounts hidden", text(id, R.id.budget_detail));
        assertEquals("", text(id, R.id.budget_right_label));
        assertFalse(text(id, R.id.budget_right_value).contains("11,550"));
        assertNull(widgets.getViewFor(id).findViewById(R.id.budget_gauge).getContentDescription());
        assertTrue(app.getSharedPreferences("khata_widget", 0).getAll().isEmpty());
        BudgetWidget.publish(app, new JSONObject().put("date", today).put("spent", "900.00").put("todaySpent", "100.00"));
        assertEquals("900.00", text(id, R.id.budget_value));
        assertEquals("100.00", text(id, R.id.budget_detail));
        BudgetWidget.publish(app, planned().put("date", "2000-01-01"));
        assertEquals("••••", text(id, R.id.budget_value));
        assertEquals(app.getString(R.string.refresh_budget), text(id, R.id.budget_detail));
        assertEquals("", text(id, R.id.budget_right_value));
        assertNull(widgets.getViewFor(id).findViewById(R.id.budget_gauge).getContentDescription());
    }

    private void layout(View root, int width, int height) {
        root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        root.layout(0, 0, width, height);
    }

    @Test @GraphicsMode(GraphicsMode.Mode.NATIVE) @Config(qualifiers = "xxhdpi")
    public void renderWidgetsAtLauncherSizes() throws Exception {
        int quick = widgets.createWidget(QuickWidget.class, R.layout.quick_widget);
        int budget = widgets.createWidget(BudgetWidget.class, R.layout.budget_widget);
        File dir = new File("build/reports/widgets");
        dir.mkdirs();
        for (int width : new int[] {220, 336}) {
            int w = width * 3;
            int h = (width == 220 ? 128 : 158) * 3;
            int bar = (width == 220 ? 48 : 60) * 3;
            Bitmap image = Bitmap.createBitmap(w + 96, bar + h * 3 + 240, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(image);
            canvas.drawColor(0xffe3e3e3);
            canvas.translate(48, 48);
            View row = widgets.getViewFor(quick);
            layout(row, w, bar);
            row.draw(canvas);
            canvas.translate(0, bar + 48);
            for (JSONObject data : new JSONObject[] {planned(),
                    new JSONObject().put("date", today).put("spent", "Rs 18,450.00").put("todaySpent", "Rs 950.00"),
                    new JSONObject()}) {
                BudgetWidget.publish(app, data);
                View panel = widgets.getViewFor(budget);
                layout(panel, w, h);
                for (int field : new int[] { R.id.budget_title, R.id.budget_value,
                        R.id.budget_detail, R.id.budget_right_value }) {
                    TextView label = panel.findViewById(field);
                    assertEquals("Clipped at " + width + "dp: " + label.getText(),
                        0, label.getLayout().getEllipsisCount(0));
                }
                panel.draw(canvas);
                canvas.translate(0, h + 48);
            }
            try (FileOutputStream out = new FileOutputStream(new File(dir, "widgets-" + width + ".png"))) {
                assertTrue(image.compress(Bitmap.CompressFormat.PNG, 100, out));
            }
        }
    }
}
