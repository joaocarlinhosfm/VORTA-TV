import { NativeBridge } from '../core/bridge.js';
import { clearProfileMediaData, saveCategories, saveChannels, saveEpgEntries } from '../core/db.js';
import { logInfo, logError } from '../core/logger.js';

function cleanServerUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

export function buildXtreamStreamUrl(profile, streamId, formatOverride) {
  const fmt = formatOverride || profile.preferences?.streamFormat || 'm3u8';
  const base = cleanServerUrl(profile.serverUrl);
  const user = encodeURIComponent(profile.username || '');
  const pass = encodeURIComponent(profile.password || '');
  return `${base}/live/${user}/${pass}/${streamId}.${fmt}`;
}

export async function authenticateXtream(serverUrl, username, password) {
  const base = cleanServerUrl(serverUrl);
  const url = `${base}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const resp = await NativeBridge.httpGet({ url, pool: 'iptv', timeoutMs: 15000 });
  if (!resp || !resp.ok) throw new Error('Servidor Xtream indisponivel ou credenciais invalidas.');
  const data = JSON.parse(resp.body);
  if (!data?.user_info || Number(data.user_info.auth) === 0) throw new Error('Autenticacao Xtream recusada.');
  return {
    expDate: data.user_info.exp_date ? Number(data.user_info.exp_date) * 1000 : null,
    maxConnections: Number(data.user_info.max_connections || 1),
    epgUrl: `${base}/xmltv.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`
  };
}

export async function syncXtreamProfile(profile, onProgress = () => {}) {
  const base = cleanServerUrl(profile.serverUrl);
  const qs = `username=${encodeURIComponent(profile.username)}&password=${encodeURIComponent(profile.password)}`;

  onProgress('A obter categorias...', 15);
  const catResp = await NativeBridge.httpGet({ url: `${base}/player_api.php?${qs}&action=get_live_categories`, pool: 'iptv', timeoutMs: 20000 });
  const rawCats = catResp.ok ? JSON.parse(catResp.body) : [];
  const categories = Array.isArray(rawCats) ? rawCats.map((c) => ({ id: String(c.category_id), name: String(c.category_name || 'Sem nome'), count: 0 })) : [];

  onProgress('A sincronizar canais em direto...', 45);
  const chResp = await NativeBridge.httpGet({ url: `${base}/player_api.php?${qs}&action=get_live_streams`, pool: 'iptv', timeoutMs: 30000 });
  const rawChannels = chResp.ok ? JSON.parse(chResp.body) : [];
  const catCount = new Map();
  const channels = (Array.isArray(rawChannels) ? rawChannels : []).map((ch, idx) => {
    const cid = String(ch.category_id || '0');
    catCount.set(cid, (catCount.get(cid) || 0) + 1);
    return {
      id: String(ch.stream_id),
      streamId: String(ch.stream_id),
      num: Number(ch.num) || idx + 1,
      name: String(ch.name || `Canal ${idx + 1}`),
      logo: String(ch.stream_icon || ''),
      epgId: String(ch.epg_channel_id || ''),
      categoryId: cid,
      streamType: 'xtream'
    };
  });
  categories.forEach((c) => { c.count = catCount.get(c.id) || 0; });

  onProgress('A gravar base de dados local...', 80);
  await clearProfileMediaData(profile.id);
  await saveCategories(profile.id, categories);
  await saveChannels(profile.id, channels);
  onProgress('Concluido', 100);
  logInfo('iptv', `Xtream sincronizado: ${categories.length} categorias, ${channels.length} canais.`);
  return { categoriesCount: categories.length, channelsCount: channels.length };
}

function parseM3uInWorker(text, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/m3u-worker.js', import.meta.url));
    worker.onmessage = (ev) => {
      if (ev.data?.type === 'progress') onProgress('A analisar lista M3U...', ev.data.pct);
      else if (ev.data?.type === 'done') {
        worker.terminate();
        resolve({ categories: ev.data.categories, channels: ev.data.channels });
      }
    };
    worker.onerror = (err) => { worker.terminate(); reject(err); };
    worker.postMessage({ text });
  });
}

export async function syncM3uTextProfile(profile, m3uText, onProgress = () => {}) {
  onProgress('A processar lista M3U...', 20);
  const { categories, channels } = await parseM3uInWorker(m3uText, onProgress);
  onProgress('A guardar canais...', 85);
  await clearProfileMediaData(profile.id);
  await saveCategories(profile.id, categories);
  await saveChannels(profile.id, channels);
  onProgress('Concluido', 100);
  return { categoriesCount: categories.length, channelsCount: channels.length };
}

export async function syncM3uUrlProfile(profile, onProgress = () => {}) {
  onProgress('A transferir lista M3U...', 15);
  const resp = await NativeBridge.httpGet({ url: profile.m3uUrl, pool: 'iptv', timeoutMs: 30000 });
  if (!resp || !resp.ok || !resp.body) throw new Error('Nao foi possivel transferir a lista M3U.');
  return syncM3uTextProfile(profile, resp.body, onProgress);
}

export async function syncEpgXmltv(profile, onProgress = () => {}) {
  if (!profile.epgUrl) throw new Error('URL de guia EPG nao configurado.');
  onProgress('A transferir guia XMLTV...', 20);
  const resp = await NativeBridge.httpGet({ url: profile.epgUrl, pool: 'iptv', timeoutMs: 35000 });
  if (!resp || !resp.ok || !resp.body) throw new Error('Falha ao transferir guia EPG.');

  onProgress('A indexar programas...', 55);
  const offsetHours = Number(profile.preferences?.epgOffsetHours || 0);
  const entries = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/epg-worker.js', import.meta.url));
    worker.onmessage = (ev) => {
      if (ev.data?.type === 'done') { worker.terminate(); resolve(ev.data.entries); }
    };
    worker.onerror = (err) => { worker.terminate(); logError('epg', 'Erro worker EPG', err); reject(err); };
    worker.postMessage({ xml: resp.body, offsetHours });
  });

  onProgress('A guardar guia EPG...', 85);
  await saveEpgEntries(profile.id, entries);
  onProgress('Guia EPG atualizado', 100);
  return entries.length;
}

export function getCurrentAndNextProgram(programs, now = Date.now()) {
  if (!Array.isArray(programs) || !programs.length) return { current: null, next: null, progress: 0 };
  for (let i = 0; i < programs.length; i += 1) {
    const p = programs[i];
    if (now >= p.start && now < p.stop) {
      const total = Math.max(1, p.stop - p.start);
      return { current: p, next: programs[i + 1] || null, progress: Math.min(1, Math.max(0, (now - p.start) / total)) };
    }
  }
  return { current: null, next: null, progress: 0 };
}
