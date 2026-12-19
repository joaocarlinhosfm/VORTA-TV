import { APP_VERSION } from './utils.js';

export const OTA_REPO = 'joaocarlinhosfm/VORTA-TV';
export const OTA_VERSION_URL = `https://github.com/${OTA_REPO}/releases/download/latest/version.json`;
export const OTA_CURRENT_VERSION = APP_VERSION;
export const OTA_ALLOWED_HOSTS = [
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
];

export function compareSemver(a, b) {
  const pa = String(a ?? '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b ?? '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const av = pa[i] || 0;
    const bv = pb[i] || 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export function isAllowedOtaUrl(url) {
  try {
    const parsed = new URL(String(url ?? ''));
    if (parsed.protocol !== 'https:') return false;
    if (!OTA_ALLOWED_HOSTS.includes(parsed.hostname)) return false;
    if (parsed.hostname === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith(`/${OTA_REPO.toLowerCase()}/releases/`);
    }
    return true;
  } catch {
    return false;
  }
}
