package com.vortatv.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

@CapacitorPlugin(name = "NativePlayer")
public class NativePlayerPlugin extends Plugin {
    private static final int MAX_HTTP_GET_BYTES = 16 * 1024 * 1024;
    private static final long MAX_DOWNLOAD_CACHE_BYTES = 128L * 1024L * 1024L;

    private final ExecutorService iptvPool = Executors.newFixedThreadPool(8);
    private final ExecutorService publicApiPool = Executors.newFixedThreadPool(12);
    private VortaKeyStore keyStore;

    @Override
    public void load() {
        super.load();
        keyStore = new VortaKeyStore(getContext());
    }

    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        UiModeManager uiMode = (UiModeManager) getContext().getSystemService(Context.UI_MODE_SERVICE);
        boolean isTv = uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        JSObject ret = new JSObject();
        ret.put("isTv", isTv);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("model", Build.MODEL);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("versionName", info.versionName);
            ret.put("versionCode", Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao ler versao", e);
        }
    }

    @PluginMethod
    public void httpGet(PluginCall call) {
        String url = call.getString("url", "");
        String pool = call.getString("pool", "public");
        int timeoutMs = call.getInt("timeoutMs", 15000);
        JSObject headersObj = call.getObject("headers", new JSObject());
        if (!isHttpUrl(url)) { call.reject("URL HTTP invalida."); return; }

        ExecutorService exec = "iptv".equalsIgnoreCase(pool) ? iptvPool : publicApiPool;
        exec.execute(() -> {
            try {
                OkHttpClient base = "iptv".equalsIgnoreCase(pool) ? VortaHttpClient.getIptvClient() : VortaHttpClient.getPublicApiClient();
                OkHttpClient client = base.newBuilder().callTimeout(timeoutMs, TimeUnit.MILLISECONDS).build();
                Request.Builder rb = new Request.Builder().url(url);
                Iterator<String> keys = headersObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = headersObj.getString(k);
                    if (v != null) rb.header(k, v);
                }
                try (Response resp = client.newCall(rb.build()).execute()) {
                    ResponseBody body = resp.body();
                    String text = body != null ? new String(readCapped(body.byteStream(), MAX_HTTP_GET_BYTES), StandardCharsets.UTF_8) : "";
                    JSObject ret = new JSObject();
                    ret.put("status", resp.code());
                    ret.put("ok", resp.isSuccessful());
                    ret.put("body", text);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("Falha httpGet: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void downloadToCache(PluginCall call) {
        String url = call.getString("url", "");
        String fileName = call.getString("fileName", "download.tmp");
        if (!isHttpUrl(url)) { call.reject("URL invalida."); return; }
        String safeName = new File(fileName).getName();
        iptvPool.execute(() -> {
            try {
                File cacheDir = getContext().getCacheDir().getCanonicalFile();
                File out = new File(cacheDir, safeName).getCanonicalFile();
                if (!out.getPath().startsWith(cacheDir.getPath() + File.separator)) { call.reject("Caminho invalido."); return; }
                Request req = new Request.Builder().url(url).build();
                try (Response resp = VortaHttpClient.getIptvClient().newCall(req).execute()) {
                    if (!resp.isSuccessful() || resp.body() == null) { call.reject("HTTP " + resp.code()); return; }
                    long total = 0L;
                    byte[] buf = new byte[16384];
                    try (InputStream in = resp.body().byteStream(); FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            total += n;
                            if (total > MAX_DOWNLOAD_CACHE_BYTES) throw new IOException("Ficheiro excede 128 MB.");
                            fos.write(buf, 0, n);
                        }
                    }
                    JSObject ret = new JSObject();
                    ret.put("path", out.getAbsolutePath());
                    ret.put("bytes", total);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("Falha downloadToCache: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void deleteCacheFile(PluginCall call) {
        String fileName = call.getString("fileName", "");
        try {
            File cacheDir = getContext().getCacheDir().getCanonicalFile();
            File target = new File(cacheDir, fileName).getCanonicalFile();
            if (!target.getPath().startsWith(cacheDir.getPath() + File.separator)) { call.reject("Path traversal bloqueado."); return; }
            JSObject ret = new JSObject();
            ret.put("deleted", target.exists() && target.delete());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Erro ao eliminar cache", e);
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        String version = call.getString("version", "latest");
        publicApiPool.execute(() -> {
            try {
                VortaOtaManager.downloadAndInstall(getContext(), url, sha256, version);
                JSObject ret = new JSObject();
                ret.put("started", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro OTA: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url", "");
        if (!isHttpUrl(url)) { call.reject("URL de stream invalida."); return; }
        Activity activity = getActivity();
        if (activity == null) { call.reject("Activity indisponivel."); return; }
        Intent intent = new Intent(activity, ExoPlayerActivity.class);
        intent.putExtra("url", url);
        intent.putExtra("title", call.getString("title", "VORTA TV"));
        intent.putExtra("channelId", call.getString("channelId", ""));
        intent.putExtra("isLive", call.getBoolean("isLive", true));
        intent.putExtra("isFavorite", call.getBoolean("isFavorite", false));
        intent.putExtra("streamFormat", call.getString("streamFormat", "m3u8"));
        intent.putExtra("epgNow", call.getString("epgNow", ""));
        intent.putExtra("epgNext", call.getString("epgNext", ""));
        intent.putExtra("epgProgress", call.getInt("epgProgress", 0));
        intent.putExtra("subtitleUrl", call.getString("subtitleUrl", ""));
        intent.putExtra("channelsJson", call.getString("channelsJson", "[]"));
        intent.putExtra("liveMatchesJson", call.getString("liveMatchesJson", "[]"));
        intent.putExtra("lastChannelId", call.getString("lastChannelId", ""));
        activity.startActivity(intent);
        JSObject ret = new JSObject();
        ret.put("launched", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (!isHttpUrl(url)) { call.reject("Apenas URLs http:// ou https:// sao permitidas."); return; }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Sem app externa para abrir URL.", e);
        }
    }

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (enabled) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(activity.getWindow(), activity.getWindow().getDecorView());
                if (enabled) ctrl.hide(WindowInsetsCompat.Type.systemBars());
                else ctrl.show(WindowInsetsCompat.Type.systemBars());
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setSystemBarsTheme(PluginCall call) {
        String theme = call.getString("theme", "dark");
        boolean isLight = "light".equalsIgnoreCase(theme);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                Window w = activity.getWindow();
                int bg = Color.parseColor(isLight ? "#F3F4F6" : "#07090C");
                w.setStatusBarColor(bg);
                w.setNavigationBarColor(bg);
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(w, w.getDecorView());
                ctrl.setAppearanceLightStatusBars(isLight);
                ctrl.setAppearanceLightNavigationBars(isLight);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("stored", keyStore.setSecret(call.getString("key", ""), call.getString("value", "")));
        call.resolve(ret);
    }

    @PluginMethod
    public void getSecret(PluginCall call) {
        VortaKeyStore.ReadResult res = keyStore.readSecret(call.getString("key", ""));
        JSObject ret = new JSObject();
        ret.put("value", res.value);
        ret.put("found", res.found);
        ret.put("failed", res.failed);
        call.resolve(ret);
    }

    @PluginMethod
    public void deleteSecret(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("deleted", keyStore.deleteSecret(call.getString("key", "")));
        call.resolve(ret);
    }

    @PluginMethod
    public void connectWireGuard(PluginCall call) {
        String config = call.getString("config", "");
        boolean splitTunnel = Boolean.TRUE.equals(call.getBoolean("splitTunnel", true));
        publicApiPool.execute(() -> {
            try {
                VortaWireGuardManager.connect(getContext(), config, splitTunnel);
                JSObject ret = new JSObject();
                ret.put("connected", VortaWireGuardManager.isConnected());
                ret.put("endpoint", VortaWireGuardManager.getEndpoint());
                ret.put("splitTunnel", VortaWireGuardManager.isSplitTunnel());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Erro WireGuard: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void disconnectWireGuard(PluginCall call) {
        VortaWireGuardManager.disconnect(getContext());
        JSObject ret = new JSObject();
        ret.put("connected", false);
        ret.put("endpoint", "");
        ret.put("splitTunnel", VortaWireGuardManager.isSplitTunnel());
        call.resolve(ret);
    }

    @PluginMethod
    public void getWireGuardStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("connected", VortaWireGuardManager.isConnected());
        ret.put("endpoint", VortaWireGuardManager.getEndpoint());
        ret.put("splitTunnel", VortaWireGuardManager.isSplitTunnel());
        call.resolve(ret);
    }

    @PluginMethod
    public void setProxyConfig(PluginCall call) {
        int port = 0;
        try { port = Integer.parseInt(call.getString("proxyPort", "0")); } catch (NumberFormatException ignored) {}
        VortaHttpClient.configureProxy(
                call.getString("proxyType", "off"),
                call.getString("proxyHost", ""),
                port,
                call.getString("proxyUser", ""),
                call.getString("proxyPass", "")
        );
        JSObject ret = new JSObject();
        ret.put("applied", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void testNetworkConnection(PluginCall call) {
        publicApiPool.execute(() -> {
            long start = System.currentTimeMillis();
            try {
                Request req = new Request.Builder().url("https://1.1.1.1/cdn-cgi/trace").build();
                try (Response resp = VortaHttpClient.getIptvClient().newCall(req).execute()) {
                    String body = resp.body() != null ? resp.body().string() : "";
                    String ip = "";
                    for (String line : body.split("\n")) {
                        if (line.startsWith("ip=")) { ip = line.substring(3).trim(); break; }
                    }
                    JSObject ret = new JSObject();
                    ret.put("ok", resp.isSuccessful());
                    ret.put("ip", ip);
                    ret.put("latencyMs", System.currentTimeMillis() - start);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("ip", "");
                ret.put("latencyMs", System.currentTimeMillis() - start);
                ret.put("error", e.getMessage());
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void showKeyboard(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                View view = activity.getCurrentFocus();
                if (view == null) view = activity.getWindow().getDecorView();
                InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void hideKeyboard(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                View view = activity.getCurrentFocus();
                if (view == null) view = activity.getWindow().getDecorView();
                InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.hideSoftInputFromWindow(view.getWindowToken(), 0);
            });
        }
        call.resolve();
    }

    private static boolean isHttpUrl(String url) {
        if (url == null) return false;
        String lower = url.trim().toLowerCase();
        return lower.startsWith("http://") || lower.startsWith("https://");
    }

    private static byte[] readCapped(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) throw new IOException("Resposta HTTP excede limite de 16 MB.");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }
}
