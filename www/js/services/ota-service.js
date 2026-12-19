import { NativeBridge } from '../core/bridge.js';
import { OTA_VERSION_URL, OTA_CURRENT_VERSION, compareSemver, isAllowedOtaUrl } from '../core/ota-config.js';
import { logInfo, logError } from '../core/logger.js';

export async function checkForOtaUpdate() {
  const appVer = await NativeBridge.getAppVersion().catch(() => ({ versionName: OTA_CURRENT_VERSION }));
  const currentVersion = appVer.versionName || OTA_CURRENT_VERSION;

  const resp = await NativeBridge.httpGet({ url: `${OTA_VERSION_URL}?t=${Date.now()}`, pool: 'public', timeoutMs: 12000 });
  if (!resp || !resp.ok || !resp.body) throw new Error('Nao foi possivel contactar o servidor de atualizacoes.');

  const manifest = JSON.parse(resp.body);
  const remoteVersion = String(manifest.version || '0.0.0');
  const hasUpdate = compareSemver(remoteVersion, currentVersion) > 0;
  if (hasUpdate && !isAllowedOtaUrl(manifest.apkUrl)) throw new Error('URL de atualizacao fora da allowlist GitHub.');

  logInfo('ota', `Versao local=${currentVersion}, remota=${remoteVersion}, disponivel=${hasUpdate}`);
  return { currentVersion, remoteVersion, hasUpdate, apkUrl: manifest.apkUrl || '', sha256: manifest.sha256 || '', notes: manifest.notes || '' };
}

export async function installOtaUpdate(updateInfo) {
  if (!isAllowedOtaUrl(updateInfo.apkUrl)) throw new Error('Origem OTA bloqueada por seguranca.');
  try {
    return await NativeBridge.downloadAndInstallUpdate({ url: updateInfo.apkUrl, sha256: updateInfo.sha256, version: updateInfo.remoteVersion });
  } catch (err) {
    logError('ota', 'Falha na instalacao OTA', err);
    throw err;
  }
}
