package app.khata.ledger;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;
import android.content.pm.SigningInfo;

import android.app.Application;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.Signature;
import java.io.File;
import java.io.FileOutputStream;
import java.net.URL;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ApkUpdateTest {
    private final Application app = RuntimeEnvironment.getApplication();
    private final String digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    private final ApkUpdate update = new ApkUpdate(app, "1.1.1", digest, 3);

    @Test public void restrictsDownloadSourceAndMetadata() throws Exception {
        assertTrue(ApkUpdate.trusted(new URL("https://release-assets.githubusercontent.com/asset")));
        assertFalse(ApkUpdate.trusted(new URL("http://github.com/insecure")));
        assertFalse(ApkUpdate.trusted(new URL("https://github.com.attacker.example/file")));
        assertFalse(ApkUpdate.trusted(new URL("https://github.com@attacker.example/file")));
        assertThrows(IllegalArgumentException.class, () -> new ApkUpdate(app, "../other", digest, 3));
        assertThrows(IllegalArgumentException.class, () -> new ApkUpdate(app, "1.1.1", digest, Integer.MAX_VALUE));
    }

    @Test public void checksCachedBytesAndGrantsReadOnlyAccess() throws Exception {
        File apk = new File(app.getCacheDir(), "updates/Khata.apk");
        apk.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(apk)) {
            out.write(new byte[] {97, 98, 99});
        }
        assertTrue(update.matchesDigest(apk));
        assertThrows(SecurityException.class, () -> update.prepare(app, false));
        try (FileOutputStream out = new FileOutputStream(apk)) {
            out.write(new byte[] {97, 98, 100});
        }
        assertFalse(update.matchesDigest(apk));
        Intent intent = update.installer(app);
        assertEquals(Intent.ACTION_VIEW, intent.getAction());
        assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, intent.getFlags());
        assertEquals("application/vnd.android.package-archive", intent.getType());
        assertEquals("content://app.khata.ledger.fileprovider/updates/Khata.apk", intent.getDataString());
    }

    @Test
    @SuppressWarnings("deprecation")
    public void acceptsOnlyNewerKhataWithExpectedVersionAndSameSigner() {
        PackageInfo installed = new PackageInfo();
        PackageInfo candidate = new PackageInfo();
        installed.packageName = candidate.packageName = app.getPackageName();
        installed.versionCode = 31001000;
        candidate.versionCode = 31001001;
        candidate.versionName = "1.1.1";
        installed.signingInfo = new SigningInfo();
        candidate.signingInfo = new SigningInfo();
        shadowOf(installed.signingInfo).setSignatures(new Signature[] { new Signature("aabb") });
        shadowOf(candidate.signingInfo).setSignatures(new Signature[] { new Signature("aabb") });
        assertTrue(update.matchesPackage(installed, candidate));
        candidate.versionCode--;
        assertFalse(update.matchesPackage(installed, candidate));
        candidate.versionCode++;
        candidate.versionName = "1.2.3";
        assertFalse(update.matchesPackage(installed, candidate));
        candidate.versionName = "1.1.1";
        candidate.packageName = "wrong.package";
        assertFalse(update.matchesPackage(installed, candidate));
        candidate.packageName = app.getPackageName();
        shadowOf(candidate.signingInfo).setSignatures(new Signature[] { new Signature("ccdd") });
        assertFalse(update.matchesPackage(installed, candidate));
    }
}
