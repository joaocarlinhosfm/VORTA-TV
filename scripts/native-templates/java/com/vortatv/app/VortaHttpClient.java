package com.vortatv.app;

import android.os.Build;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.UnknownHostException;
import java.util.concurrent.TimeUnit;
import javax.net.SocketFactory;
import okhttp3.Authenticator;
import okhttp3.Credentials;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.Route;
import okhttp3.dnsoverhttps.DnsOverHttps;

public final class VortaHttpClient {
    private static volatile OkHttpClient iptvClient;
    private static volatile OkHttpClient publicApiClient;

    private static volatile String proxyType = "off";
    private static volatile String proxyHost = "";
    private static volatile int proxyPort = 0;
    private static volatile String proxyUser = "";
    private static volatile String proxyPass = "";

    private VortaHttpClient() {}

    private static final Dns SYSTEM_FIRST_DNS = hostname -> {
        try {
            return Dns.SYSTEM.lookup(hostname);
        } catch (UnknownHostException err) {
            return buildCloudflareDoh().lookup(hostname);
        }
    };

    private static Dns buildCloudflareDoh() {
        OkHttpClient bootstrap = new OkHttpClient.Builder()
                .connectTimeout(6, TimeUnit.SECONDS)
                .readTimeout(6, TimeUnit.SECONDS)
                .build();
        try {
            return new DnsOverHttps.Builder()
                    .client(bootstrap)
                    .url(HttpUrl.get("https://1.1.1.1/dns-query"))
                    .bootstrapDnsHosts(InetAddress.getByName("1.1.1.1"), InetAddress.getByName("1.0.0.1"))
                    .build();
        } catch (Exception ignored) {
            return Dns.SYSTEM;
        }
    }

    public static synchronized void configureProxy(String type, String host, int port, String user, String pass) {
        proxyType = type == null ? "off" : type.toLowerCase();
        proxyHost = host == null ? "" : host.trim();
        proxyPort = port;
        proxyUser = user == null ? "" : user;
        proxyPass = pass == null ? "" : pass;
        iptvClient = null;
        publicApiClient = null;
    }

    private static void applyProxyIfConfigured(OkHttpClient.Builder builder) {
        if ("off".equals(proxyType) || proxyHost.isEmpty() || proxyPort < 1 || proxyPort > 65535) return;
        Proxy.Type pType = "socks5".equals(proxyType) ? Proxy.Type.SOCKS : Proxy.Type.HTTP;
        builder.proxy(new Proxy(pType, new InetSocketAddress(proxyHost, proxyPort)));
        if (!proxyUser.isEmpty()) {
            builder.proxyAuthenticator(new Authenticator() {
                @Override
                public Request authenticate(Route route, Response response) {
                    return response.request().newBuilder()
                            .header("Proxy-Authorization", Credentials.basic(proxyUser, proxyPass))
                            .build();
                }
            });
        }
    }

    public static OkHttpClient getIptvClient() {
        if (iptvClient == null) {
            synchronized (VortaHttpClient.class) {
                if (iptvClient == null) {
                    OkHttpClient.Builder b = new OkHttpClient.Builder()
                            .dns(buildCloudflareDoh())
                            .connectTimeout(12, TimeUnit.SECONDS)
                            .readTimeout(25, TimeUnit.SECONDS)
                            .writeTimeout(15, TimeUnit.SECONDS)
                            .followRedirects(true)
                            .followSslRedirects(true);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        b.socketFactory(new AntiDpiSocketFactory());
                    }
                    applyProxyIfConfigured(b);
                    iptvClient = b.build();
                }
            }
        }
        return iptvClient;
    }

    public static OkHttpClient getPublicApiClient() {
        if (publicApiClient == null) {
            synchronized (VortaHttpClient.class) {
                if (publicApiClient == null) {
                    OkHttpClient.Builder b = new OkHttpClient.Builder()
                            .dns(SYSTEM_FIRST_DNS)
                            .connectTimeout(10, TimeUnit.SECONDS)
                            .readTimeout(15, TimeUnit.SECONDS)
                            .writeTimeout(10, TimeUnit.SECONDS)
                            .followRedirects(true)
                            .followSslRedirects(true);
                    applyProxyIfConfigured(b);
                    publicApiClient = b.build();
                }
            }
        }
        return publicApiClient;
    }

    private static final class AntiDpiSocketFactory extends SocketFactory {
        private final SocketFactory delegate = SocketFactory.getDefault();
        @Override public Socket createSocket() throws IOException { return wrap(delegate.createSocket()); }
        @Override public Socket createSocket(String h, int p) throws IOException { return wrap(delegate.createSocket(h, p)); }
        @Override public Socket createSocket(String h, int p, InetAddress lh, int lp) throws IOException { return wrap(delegate.createSocket(h, p, lh, lp)); }
        @Override public Socket createSocket(InetAddress h, int p) throws IOException { return wrap(delegate.createSocket(h, p)); }
        @Override public Socket createSocket(InetAddress a, int p, InetAddress la, int lp) throws IOException { return wrap(delegate.createSocket(a, p, la, lp)); }
        private Socket wrap(Socket raw) {
            try { raw.setTcpNoDelay(true); } catch (Exception ignored) {}
            return new FragmentingSocket(raw);
        }
    }

    private static final class FragmentingSocket extends Socket {
        private final Socket inner;
        private boolean firstWriteDone = false;
        FragmentingSocket(Socket inner) { this.inner = inner; }
        @Override public void connect(java.net.SocketAddress ep, int t) throws IOException { inner.connect(ep, t); }
        @Override public void connect(java.net.SocketAddress ep) throws IOException { inner.connect(ep); }
        @Override public java.io.InputStream getInputStream() throws IOException { return inner.getInputStream(); }
        @Override public OutputStream getOutputStream() throws IOException {
            OutputStream os = inner.getOutputStream();
            return new OutputStream() {
                @Override public void write(int b) throws IOException { os.write(b); }
                @Override public void write(byte[] b, int off, int len) throws IOException {
                    if (!firstWriteDone && len > 24 && b[off] == 0x16) {
                        firstWriteDone = true;
                        int split = Math.min(16, len / 2);
                        os.write(b, off, split);
                        os.flush();
                        os.write(b, off + split, len - split);
                        os.flush();
                    } else {
                        firstWriteDone = true;
                        os.write(b, off, len);
                    }
                }
                @Override public void flush() throws IOException { os.flush(); }
                @Override public void close() throws IOException { os.close(); }
            };
        }
        @Override public void close() throws IOException { inner.close(); }
        @Override public boolean isClosed() { return inner.isClosed(); }
        @Override public boolean isConnected() { return inner.isConnected(); }
    }
}
