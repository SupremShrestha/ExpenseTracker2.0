package app.khata.ledger;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(name = "Khata")
public final class KhataPlugin extends Plugin {
    @PluginMethod
    public void updateBudget(PluginCall call) {
        WidgetSnapshot.publish(getContext(), call.getData());
        call.resolve();
    }

    static Class<?> providerFor(String kind) {
        switch (kind) {
            case "quick": return QuickWidget.class;
            case "budget": return BudgetWidget.class;
            case "today": return SummaryWidget.Today.class;
            case "week": return SummaryWidget.Week.class;
            case "month": return SummaryWidget.Month.class;
            case "balance": return SummaryWidget.Balance.class;
            default: return null;
        }
    }

    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
        Class<?> type = providerFor(call.getString("kind", ""));
        if (type == null) {
            call.reject("Unknown Khata widget.");
            return;
        }
        ComponentName provider = new ComponentName(getContext(), type);
        boolean supported = Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported();
        JSObject result = new JSObject();
        result.put("requested", supported && manager.requestPinAppWidget(provider, null, null));
        call.resolve(result);
    }

    // Keep the file out of the saved Activity state, which has a small size limit.
    private volatile String pendingExport;

    // The system picker grants access only to the destination the user chose.
    @PluginMethod
    public void exportFile(PluginCall call) {
        if (pendingExport != null) {
            call.reject("Finish the current export first.");
            return;
        }
        pendingExport = call.getString("data");
        call.getData().remove("data");
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, call.getString("filename"));
        try {
            startActivityForResult(call, save, "saveDocument");
        } catch (RuntimeException error) {
            pendingExport = null;
            call.reject("Could not open the document picker.");
        }
    }

    @ActivityCallback
    private void saveDocument(PluginCall call, ActivityResult result) {
        String encoded = pendingExport;
        pendingExport = null;
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (encoded == null || result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            call.reject("File was not saved.");
            return;
        }
        bridge.execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException();
                out.write(Base64.decode(encoded, Base64.DEFAULT));
            } catch (IOException | RuntimeException e) {
                call.reject("Could not save the file.");
                return;
            }
            call.resolve();
        });
    }
}
