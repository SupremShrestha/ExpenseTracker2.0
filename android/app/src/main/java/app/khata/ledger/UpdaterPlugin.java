package app.khata.ledger;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.Executors;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "Updater")
public final class UpdaterPlugin extends Plugin {
    // Serialize access to the APK without blocking widget or privacy calls.
    private static final Executor worker = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void download(PluginCall call) {
        prepare(call, false);
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (allowed()) {
            prepare(call, true);
            return;
        }
        try {
            startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())), "permissionResult");
        } catch (RuntimeException error) {
            call.reject("Could not open Android settings.", "PERMISSION");
        }
    }

    @ActivityCallback
    private void permissionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (allowed()) prepare(call, true);
        else call.reject("Installation permission was declined.", "PERMISSION");
    }

    private void prepare(PluginCall call, boolean install) {
        worker.execute(() -> {
            try {
                ApkUpdate update = new ApkUpdate(getContext(), call.getString("version", ""),
                    call.getString("sha256", ""), call.getInt("size", 0));
                update.prepare(getContext(), !install);
                if (!install) {
                    call.resolve();
                    return;
                }
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(update.installer(getContext()));
                        call.resolve();
                    } catch (RuntimeException error) {
                        call.reject("Could not open Android installer.", "INSTALLER");
                    }
                });
            } catch (Exception error) {
                call.reject("Could not download or verify Khata.", "VERIFY");
            }
        });
    }
}
