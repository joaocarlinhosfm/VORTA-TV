package com.vortatv.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

public final class VortaOtaManager {
    public static final long MAX_OTA_APK_BYTES = 150L * 1024L * 1024L;
    private static final String ALLOWED_REPO_PREFIX = "/joaocarlinhosfm/vorta-tv/releases/";
    private static final AtomicBoolean downloading = new AtomicBoolean(false);

    private VortaOtaManager() {}

    public static boolean isAllowedOtaUrl(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            if ("github.com".equals(host)) {
                String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
                return path.startsWith(ALLOWED_REPO_PREFIX);
            }
            return "objects.githubusercontent.com".equals(host) || "release-assets.githubusercontent.com".equals(host);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void downloadAndInstall(Context context, String url, String expectedSha256, String version) throws Exception {
        if (!isAllowedOtaUrl(url)) throw new SecurityException("URL OTA fora da allowlist GitHub.");
        if (!downloading.compareAndSet(false, true)) throw new IllegalStateException("Transferencia OTA ja em curso.");
        File target = null;
        try {
            File otaDir = new File(context.getCacheDir(), "ota");
            if (!otaDir.exists() && !otaDir.mkdirs()) throw new IOException("Nao foi possivel criar pasta OTA.");
            String safeVer = version == null ? "latest" : version.replaceAll("[^0-9A-Za-z._-]", "");
            target = new File(otaDir, "vorta-tv-v" + safeVer + ".apk");

            Request req = new Request.Builder().url(url).build();
            try (Response resp = VortaHttpClient.getPublicApiClient().newCall(req).execute()) {
                if (!resp.isSuccessful()) throw new IOException("Erro HTTP OTA: " + resp.code());
                ResponseBody body = resp.body();
                if (body == null) throw new IOException("Corpo OTA vazio.");
                if (body.contentLength() > MAX_OTA_APK_BYTES) throw new IOException("APK excede o limite de 150 MB.");

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long total = 0L;
                byte[] buffer = new byte[16384];
                try (InputStream in = body.byteStream(); FileOutputStream out = new FileOutputStream(target)) {
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        total += n;
                        if (total > MAX_OTA_APK_BYTES) throw new IOException("APK excedeu 150 MB durante transferencia.");
                        digest.update(buffer, 0, n);
                        out.write(buffer, 0, n);
                    }
                }
                String actualHash = toHex(digest.digest());
                if (expectedSha256 != null && !expectedSha256.trim().isEmpty() && !actualHash.equalsIgnoreCase(expectedSha256.trim())) {
                    throw new SecurityException("SHA-256 do APK nao corresponde ao manifesto.");
                }
            }

            Uri apkUri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", target);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception err) {
            if (target != null && target.exists()) target.delete();
            throw err;
        } finally {
            downloading.set(false);
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.ROOT, "%02x", b));
        return sb.toString();
    }
}
