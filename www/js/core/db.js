import { NativeBridge, isNativeAndroid } from './bridge.js';
import { logWarn, logError } from './logger.js';

export const DB_NAME = 'app_db';
export const DB_VERSION = 3;
export const DB_STORES = [
  'profiles',
  'categories',
  'channels',
  'epg',
  'user_state',
  'artwork_cache',
  'cinema_state'
];

export const SECRET_FIELDS = [
  'password',
  'm3uUrl',
  'epgUrl',
  'tmdbToken',
  'rdAddons',
  'network.wgConfig',
  'network.proxyPass'
];

const SECRET_SENTINEL = '__VORTA_KS_SEALED__';
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = ev.target.result;
      if (!db.objectStoreNames.contains('profiles')) {
        db.createObjectStore('profiles', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('categories')) {
        const s = db.createObjectStore('categories', { keyPath: 'key' });
        s.createIndex('by_profile', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains('channels')) {
        const s = db.createObjectStore('channels', { keyPath: 'key' });
        s.createIndex('by_profile', 'profileId', { unique: false });
        s.createIndex('by_profile_cat', ['profileId', 'categoryId'], { unique: false });
      }
      if (!db.objectStoreNames.contains('epg')) {
        const s = db.createObjectStore('epg', { keyPath: 'key' });
        s.createIndex('by_profile', 'profileId', { unique: false });
      }
      if (!db.objectStoreNames.contains('user_state')) {
        db.createObjectStore('user_state', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('artwork_cache')) {
        db.createObjectStore('artwork_cache', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('cinema_state')) {
        db.createObjectStore('cinema_state', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function runTx(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store, tx);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacao abortada'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getNested(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
}

function setNested(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function secretKey(profileId, fieldPath) {
  return `vorta_sec_${profileId}_${fieldPath.replace(/\./g, '_')}`;
}

export async function sealProfileSecrets(profile, bridgeOverride = null) {
  const clone = structuredClone(profile);
  const native = bridgeOverride ? true : isNativeAndroid();
  const bridge = bridgeOverride || NativeBridge;
  if (!native) return clone;

  for (const field of SECRET_FIELDS) {
    const val = getNested(clone, field);
    if (val === undefined || val === null || val === '') continue;
    if (val === SECRET_SENTINEL) continue;

    const serialized = typeof val === 'string' ? val : JSON.stringify(val);
    const res = await bridge.setSecret(secretKey(clone.id, field), serialized);
    if (!res || !res.stored) {
      logError('db', `Falha critica ao cifrar segredo ${field}; gravacao em texto simples bloqueada.`);
      throw new Error(`Falha de seguranca AndroidKeyStore ao guardar ${field}.`);
    }
    setNested(clone, field, SECRET_SENTINEL);
  }
  return clone;
}

export async function unsealProfileSecrets(profile, bridgeOverride = null) {
  if (!profile) return null;
  const clone = structuredClone(profile);
  const native = bridgeOverride ? true : isNativeAndroid();
  const bridge = bridgeOverride || NativeBridge;
  if (!native) return clone;

  for (const field of SECRET_FIELDS) {
    const val = getNested(clone, field);
    if (val !== SECRET_SENTINEL) continue;
    const res = await bridge.getSecret(secretKey(clone.id, field));
    if (res && res.failed) {
      logWarn('db', `Leitura KeyStore falhou para ${field}; segredo preservado.`);
      setNested(clone, field, field === 'rdAddons' ? [] : '');
      continue;
    }
    if (res && res.found) {
      if (field === 'rdAddons') {
        try {
          setNested(clone, field, JSON.parse(res.value));
        } catch {
          setNested(clone, field, []);
        }
      } else {
        setNested(clone, field, res.value);
      }
    } else {
      setNested(clone, field, field === 'rdAddons' ? [] : '');
    }
  }
  return clone;
}

export async function saveProfile(profile) {
  const sealed = await sealProfileSecrets(profile);
  await runTx('profiles', 'readwrite', (store) => store.put(sealed));
  return profile;
}

export async function getProfiles() {
  const db = await openDb();
  const rawList = await new Promise((resolve, reject) => {
    const tx = db.transaction('profiles', 'readonly');
    reqToPromise(tx.objectStore('profiles').getAll()).then(resolve, reject);
  });
  const out = [];
  for (const p of rawList) {
    out.push(await unsealProfileSecrets(p));
  }
  return out;
}

export async function deleteProfile(profileId) {
  if (isNativeAndroid()) {
    for (const field of SECRET_FIELDS) {
      await NativeBridge.deleteSecret(secretKey(profileId, field)).catch(() => {});
    }
  }
  await runTx('profiles', 'readwrite', (store) => store.delete(profileId));
  await clearProfileMediaData(profileId);
}

export async function clearProfileMediaData(profileId) {
  const db = await openDb();
  const stores = ['categories', 'channels', 'epg'];
  for (const name of stores) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(name, 'readwrite');
      const idx = tx.objectStore(name).index('by_profile');
      const cursorReq = idx.openKeyCursor(IDBKeyRange.only(profileId));
      cursorReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          tx.objectStore(name).delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function saveCategories(profileId, categories) {
  await runTx('categories', 'readwrite', (store) => {
    for (const cat of categories) {
      store.put({ ...cat, profileId, key: `${profileId}::${cat.id}` });
    }
  });
}

export async function getCategories(profileId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('categories', 'readonly');
    const idx = tx.objectStore('categories').index('by_profile');
    reqToPromise(idx.getAll(IDBKeyRange.only(profileId))).then(resolve, reject);
  });
}

export async function saveChannels(profileId, channels) {
  const chunkSize = 800;
  for (let i = 0; i < channels.length; i += chunkSize) {
    const chunk = channels.slice(i, i + chunkSize);
    await runTx('channels', 'readwrite', (store) => {
      for (const ch of chunk) {
        store.put({ ...ch, profileId, key: `${profileId}::${ch.id}` });
      }
    });
  }
}

export async function getChannels(profileId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('channels', 'readonly');
    const idx = tx.objectStore('channels').index('by_profile');
    reqToPromise(idx.getAll(IDBKeyRange.only(profileId))).then(resolve, reject);
  });
}

export async function saveEpgEntries(profileId, entries) {
  const chunkSize = 600;
  for (let i = 0; i < entries.length; i += chunkSize) {
    const chunk = entries.slice(i, i + chunkSize);
    await runTx('epg', 'readwrite', (store) => {
      for (const e of chunk) {
        store.put({ ...e, profileId, key: `${profileId}::${e.channelId}` });
      }
    });
  }
}

export async function getEpgMap(profileId) {
  const db = await openDb();
  const list = await new Promise((resolve, reject) => {
    const tx = db.transaction('epg', 'readonly');
    const idx = tx.objectStore('epg').index('by_profile');
    reqToPromise(idx.getAll(IDBKeyRange.only(profileId))).then(resolve, reject);
  });
  const map = new Map();
  for (const item of list) {
    map.set(item.channelId, item.programs || []);
  }
  return map;
}

export async function getUserState(key, fallback = null) {
  const db = await openDb();
  const row = await new Promise((resolve, reject) => {
    const tx = db.transaction('user_state', 'readonly');
    reqToPromise(tx.objectStore('user_state').get(key)).then(resolve, reject);
  });
  return row ? row.value : fallback;
}

export async function setUserState(key, value) {
  await runTx('user_state', 'readwrite', (store) => store.put({ key, value, updatedAt: Date.now() }));
}

export async function getArtworkCache(key) {
  const db = await openDb();
  const row = await new Promise((resolve, reject) => {
    const tx = db.transaction('artwork_cache', 'readonly');
    reqToPromise(tx.objectStore('artwork_cache').get(key)).then(resolve, reject);
  });
  if (!row) return null;
  if (row.expiresAt && Date.now() > row.expiresAt) return null;
  return row.value;
}

export async function setArtworkCache(key, value, ttlMs) {
  const now = Date.now();
  await runTx('artwork_cache', 'readwrite', (store) =>
    store.put({ key, value, savedAt: now, expiresAt: ttlMs ? now + ttlMs : 0 })
  );
}

export function shouldPruneArtworkRecord(record, now = Date.now()) {
  if (!record || !record.key) return true;
  if (record.expiresAt && record.expiresAt > 0) {
    return now > record.expiresAt;
  }
  const protectedPrefixes = ['stadium:', 'roster:', 'cinema:', 'videos:', 'activity:'];
  if (protectedPrefixes.some((p) => record.key.startsWith(p))) {
    return false;
  }
  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  return Boolean(record.savedAt && now - record.savedAt > sevenDays);
}

export async function pruneLegacyArtworkCache() {
  const db = await openDb();
  const now = Date.now();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('artwork_cache', 'readwrite');
    const store = tx.objectStore('artwork_cache');
    const req = store.openCursor();
    req.onsuccess = (ev) => {
      const cursor = ev.target.result;
      if (!cursor) return;
      if (shouldPruneArtworkRecord(cursor.value, now)) {
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCinemaState(key, fallback = null) {
  const db = await openDb();
  const row = await new Promise((resolve, reject) => {
    const tx = db.transaction('cinema_state', 'readonly');
    reqToPromise(tx.objectStore('cinema_state').get(key)).then(resolve, reject);
  });
  return row ? row.value : fallback;
}

export async function setCinemaState(key, value) {
  await runTx('cinema_state', 'readwrite', (store) => store.put({ key, value, updatedAt: Date.now() }));
}
