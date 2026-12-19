import { APP_VERSION, isValidHttpUrl } from './utils.js';
import { logWarn } from './logger.js';

function getPlugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (cap && cap.Plugins && cap.Plugins.NativePlayer) {
    return cap.Plugins.NativePlayer;
  }
  return null;
}

export function isNativeAndroid() {
  return Boolean(getPlugin());
}

export const NativeBridge = {
  async getDeviceInfo() {
    const p = getPlugin();
    if (p) return p.getDeviceInfo();
    const isTv = typeof window !== 'undefined' && window.innerWidth >= 900 && !('ontouchstart' in window);
    return { isTv, sdkInt: 0, manufacturer: 'Web', model: 'Browser', platform: 'web' };
  },

  async getAppVersion() {
    const p = getPlugin();
    if (p) return p.getAppVersion();
    return { versionName: APP_VERSION, versionCode: 100 };
  },

  async httpGet({ url, headers = {}, pool = 'public', timeoutMs = 15000 }) {
    const p = getPlugin();
    if (p) return p.httpGet({ url, headers, pool, timeoutMs });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { headers, signal: ctrl.signal });
      const body = await resp.text();
      return { status: resp.status, body, ok: resp.ok };
    } finally {
      clearTimeout(timer);
    }
  },

  async downloadToCache({ url, fileName, headers = {} }) {
    const p = getPlugin();
    if (p) return p.downloadToCache({ url, fileName, headers });
    throw new Error('downloadToCache disponivel apenas em Android nativo.');
  },

  async deleteCacheFile(fileName) {
    const p = getPlugin();
    if (p) return p.deleteCacheFile({ fileName });
    return { deleted: false };
  },

  async downloadAndInstallUpdate({ url, sha256, version }) {
    const p = getPlugin();
    if (p) return p.downloadAndInstallUpdate({ url, sha256, version });
    throw new Error('Atualizacao OTA disponivel apenas na aplicacao Android.');
  },

  async play(payload) {
    const p = getPlugin();
    if (p) return p.play(payload);
    return { fallbackWeb: true };
  },

  async openExternal(url) {
    if (!isValidHttpUrl(url)) throw new Error('URL externa invalida.');
    const p = getPlugin();
    if (p) return p.openExternal({ url });
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
    return { opened: true };
  },

  async setKeepAwake(enabled) {
    const p = getPlugin();
    if (p) return p.setKeepAwake({ enabled: Boolean(enabled) });
    return { ok: true };
  },

  async setFullscreen(enabled) {
    const p = getPlugin();
    if (p) return p.setFullscreen({ enabled: Boolean(enabled) });
    return { ok: true };
  },

  async setSystemBarsTheme(theme) {
    const p = getPlugin();
    if (p) return p.setSystemBarsTheme({ theme });
    return { ok: true };
  },

  async setSecret(key, value) {
    const p = getPlugin();
    if (p) return p.setSecret({ key, value: String(value ?? '') });
    return { stored: false, webFallback: true };
  },

  async getSecret(key) {
    const p = getPlugin();
    if (p) return p.getSecret({ key });
    return { value: '', found: false, failed: false, webFallback: true };
  },

  async deleteSecret(key) {
    const p = getPlugin();
    if (p) return p.deleteSecret({ key });
    return { deleted: true };
  },

  async connectWireGuard({ config, splitTunnel = true }) {
    const p = getPlugin();
    if (p) return p.connectWireGuard({ config, splitTunnel });
    throw new Error('Tunel WireGuard disponivel apenas no Android.');
  },

  async disconnectWireGuard() {
    const p = getPlugin();
    if (p) return p.disconnectWireGuard();
    return { connected: false };
  },

  async getWireGuardStatus() {
    const p = getPlugin();
    if (p) return p.getWireGuardStatus();
    return { connected: false, endpoint: '', splitTunnel: true };
  },

  async setProxyConfig(config) {
    const p = getPlugin();
    if (p) return p.setProxyConfig(config);
    return { applied: false };
  },

  async testNetworkConnection() {
    const p = getPlugin();
    if (p) return p.testNetworkConnection();
    const start = Date.now();
    try {
      const r = await fetch('https://1.1.1.1/cdn-cgi/trace');
      const txt = await r.text();
      const ipMatch = txt.match(/ip=([^\n]+)/);
      return { ok: r.ok, ip: ipMatch ? ipMatch[1] : 'web', latencyMs: Date.now() - start };
    } catch (err) {
      logWarn('bridge', 'testNetworkConnection falhou', err);
      return { ok: false, ip: '', latencyMs: Date.now() - start, error: String(err.message || err) };
    }
  },

  async showKeyboard() {
    const p = getPlugin();
    if (p) return p.showKeyboard();
    return { ok: true };
  },

  async hideKeyboard() {
    const p = getPlugin();
    if (p) return p.hideKeyboard();
    return { ok: true };
  }
};
