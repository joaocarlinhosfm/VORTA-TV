import { NativeBridge } from '../core/bridge.js';
import { getArtworkCache, setArtworkCache } from '../core/db.js';
import { normalizeText } from '../core/utils.js';

export const FALLBACK_STADIUM_BG = 'assets/tv-stadium-bg.webp';
const STADIUM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function getStadiumImageForTeam(teamName) {
  const norm = normalizeText(teamName);
  if (!norm) return FALLBACK_STADIUM_BG;
  const cacheKey = `stadium:${norm}`;
  const cached = await getArtworkCache(cacheKey).catch(() => null);
  if (cached) return cached;

  try {
    const q = encodeURIComponent(teamName);
    const resp = await NativeBridge.httpGet({
      url: `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${q}`,
      pool: 'public',
      timeoutMs: 8000
    });
    if (resp && resp.ok && resp.body) {
      const json = JSON.parse(resp.body);
      const team = Array.isArray(json.teams) ? json.teams[0] : null;
      const img = team?.strStadiumThumb || team?.strTeamFanart1 || '';
      if (img && img.startsWith('https://')) {
        await setArtworkCache(cacheKey, img, STADIUM_TTL_MS).catch(() => {});
        return img;
      }
    }
  } catch {
    // Offline fallback
  }
  return FALLBACK_STADIUM_BG;
}
