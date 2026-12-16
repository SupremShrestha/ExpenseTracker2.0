package app.khata.ledger;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

final class ApkUpdate {
    private static final String RELEASES = "https://github.com/SupremShrestha/ExpenseTracker2.0/releases/download/";
    private final String version;
    private final String sha256;
    private final int size;
    private final File apk;

    ApkUpdate(Context context, String version, String sha256, int size) {
        if (!version.matches("[1-9][0-9]{0,2}(\\.(0|[1-9][0-9]{0,2})){2}") ||
                !sha256.matches("[0-9a-f]{64}") || size < 1 || size > 100 * 1024 * 1024) {
            throw new IllegalArgumentException();
        }
        this.version = version;
        this.sha256 = sha256;
        this.size = size;
        apk = new File(context.getCacheDir(), "updates/Khata.apk");
    }

    static boolean trusted(URL url) {
        String host = url.getHost();
        return "https".equals(url.getProtocol()) && url.getUserInfo() == null &&
            (url.getPort() == -1 || url.getPort() == 443) &&
            ("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host)
                || "objects.githubusercontent.com".equals(host) || "github-releases.githubusercontent.com".equals(host));
    }

    private void download(File target) throws IOException {
        URL url = new URL(RELEASES + "v" + version + "/Khata.apk");
        for (int hop = 0; hop < 5 && trusted(url); hop++) {
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            try {
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String next = connection.getHeaderField("Location");
                    if (next == null) throw new IOException();
                    url = new URL(url, next);
                    continue;
                }
                if (status != 200) throw new IOException();
                try (InputStream input = connection.getInputStream(); FileOutputStream out = new FileOutputStream(target)) {
                    byte[] bytes = new byte[32768];
                    int count, total = 0;
                    while ((count = input.read(bytes)) != -1) {
                        total += count;
                        if (total > size) throw new IOException();
                        out.write(bytes, 0, count);
                    }
                    if (total != size) throw new IOException();
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException();
    }

    boolean matchesDigest(File file) throws IOException, NoSuchAlgorithmException {
        if (file.length() != size) return false;
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[32768];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b & 255));
        return sha256.contentEquals(hex);
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    boolean matchesPackage(PackageInfo installed, PackageInfo update) {
        if (update == null || !installed.packageName.equals(update.packageName) ||
                !version.equals(update.versionName) ||
                PackageInfoCompat.getLongVersionCode(update) <= PackageInfoCompat.getLongVersionCode(installed)) return false;
        Signature[] current = signers(installed);
        return current != null && current.length > 0 && Arrays.equals(current, signers(update));
    }

    // Only a verified APK reaches the shared URI. Recheck cached bytes on every install attempt.
    @SuppressWarnings("deprecation")
    void prepare(Context context, boolean allowDownload) throws Exception {
        File candidate = apk;
        try {
            if (!matchesDigest(apk)) {
                if (!allowDownload) throw new IOException();
                File dir = apk.getParentFile();
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
                candidate = new File(dir, "pending.apk");
                download(candidate);
                if (!matchesDigest(candidate)) throw new SecurityException();
            }
            PackageManager manager = context.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            if (!matchesPackage(manager.getPackageInfo(context.getPackageName(), flags),
                    manager.getPackageArchiveInfo(candidate.getAbsolutePath(), flags))) throw new SecurityException();
            if (candidate != apk && !candidate.renameTo(apk)) throw new IOException();
        } finally {
            if (candidate != apk) candidate.delete();
        }
    }

    Intent installer(Context context) {
        return new Intent(Intent.ACTION_VIEW)
            .setDataAndType(FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk),
                "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }
}
