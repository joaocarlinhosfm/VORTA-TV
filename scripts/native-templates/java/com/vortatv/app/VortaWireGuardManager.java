package com.vortatv.app;

import android.content.Context;
import com.wireguard.android.backend.GoBackend;
import com.wireguard.android.backend.Tunnel;
import com.wireguard.config.Config;
import java.io.BufferedReader;
import java.io.StringReader;

public final class VortaWireGuardManager {
    private static volatile GoBackend backend;
    private static volatile boolean connected = false;
    private static volatile String activeEndpoint = "";
    private static volatile boolean activeSplitTunnel = true;

    private static final Tunnel VORTA_TUNNEL = new Tunnel() {
        @Override public String getName() { return "vorta_wg0"; }
        @Override public void onStateChange(State newState) { connected = (newState == State.UP); }
    };

    private VortaWireGuardManager() {}

    private static synchronized GoBackend getBackend(Context context) {
        if (backend == null) backend = new GoBackend(context.getApplicationContext());
        return backend;
    }

    public static synchronized void connect(Context context, String rawConf, boolean splitTunnel) throws Exception {
        if (rawConf == null || rawConf.trim().isEmpty()) throw new IllegalArgumentException("Configuracao WireGuard vazia.");
        String prepared = prepareConfig(context, rawConf, splitTunnel);
        Config config = Config.parse(new BufferedReader(new StringReader(prepared)));
        activeEndpoint = config.getPeers().isEmpty() ? "" : config.getPeers().get(0).getEndpoint().map(Object::toString).orElse("");
        activeSplitTunnel = splitTunnel;
        getBackend(context).setState(VORTA_TUNNEL, Tunnel.State.UP, config);
        connected = true;
    }

    public static synchronized void disconnect(Context context) {
        try { if (backend != null) backend.setState(VORTA_TUNNEL, Tunnel.State.DOWN, null); } catch (Exception ignored) {}
        connected = false;
        activeEndpoint = "";
    }

    public static boolean isConnected() { return connected; }
    public static String getEndpoint() { return activeEndpoint; }
    public static boolean isSplitTunnel() { return activeSplitTunnel; }

    private static String prepareConfig(Context context, String rawConf, boolean splitTunnel) {
        if (!splitTunnel || rawConf.contains("IncludedApplications")) return rawConf;
        return rawConf.replaceFirst("(?i)\\[Interface\\]", "[Interface]\nIncludedApplications = " + context.getPackageName());
    }
}
