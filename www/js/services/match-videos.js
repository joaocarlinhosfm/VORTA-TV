import { NativeBridge } from '../core/bridge.js';
import { getArtworkCache, setArtworkCache } from '../core/db.js';
import { normalizeText } from '../core/utils.js';

export const OFFICIAL_YT_CHANNELS = [
  { name: 'VSports', id: 'UCuIlu5oGIj1RzHOYmeSV5Eg', region: 'PT' },
  { name: 'VSports Allianz Cup', id: 'UCe_huFJ0d9uhFxX74C-UkAg', region: 'PT' },
  { name: 'Sport TV', id: 'UCINrlkmrXi4a-kOl6unb51A', region: 'PT' },
  { name: 'DAZN Portugal', id: 'UC1pS02BkdhdCAlzKjcZTksQ', region: 'PT' },
  { name: 'RTP Desporto', id: 'UCBNIdz-HDsv_qB_oW1B0Zyw', region: 'PT' },
  { name: 'RTP', id: 'UCWPpeeDOykyH5ducPITCDPw', region: 'PT' },
  { name: 'UEFA', id: 'UCyGa1YEx9ST66rYrJTGIKOw', region: 'INT' },
  { name: 'Premier League', id: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', region: 'INT' },
  { name: 'LaLiga', id: 'UCTv-XvfzLX3i4IGWAm4sbmA', region: 'INT' },
  { name: 'Serie A', id: 'UCBJeMCIeLQos7wacox4hmLQ', region: 'INT' },
  { name: 'Bundesliga', id: 'UC6UL29enLNe4mqwTfAyeNuw', region: 'INT' },
  { name: 'Ligue 1', id: 'UCQsH5XtIc9hONE1UXjucm0g', region: 'INT' }
];

const NOISE_RE = /\b(entrevista|conferencia|antevisao|pre jogo|pre match|press conference|reaction|reacao|anulado|disallowed|offside goal|treino|training|podcast|analise|preview)\b/i;

export function isAllowedVideoEmbedUrl(url) {
  try {
    const parsed = new URL(String(url ?? ''));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      (host === 'www.youtube-nocookie.com' && parsed.pathname.startsWith('/embed/')) ||
      (host === 'www.youtube.com' && parsed.pathname.startsWith('/embed/')) ||
      (host === 'www.scorebat.com' && parsed.pathname.startsWith('/embed/'))
    );
  } catch {
    return false;
  }
}

export function isNoisyVideoTitle(title) {
  return NOISE_RE.test(normalizeText(title));
}

function matchesFixtureTitle(title, homeName, awayName) {
  const norm = normalizeText(title);
  if (isNoisyVideoTitle(norm)) return false;
  const hWords = normalizeText(homeName).split(' ').filter((w) => w.length > 2);
  const aWords = normalizeText(awayName).split(' ').filter((w) => w.length > 2);
  return hWords.some((w) => norm.includes(w)) && aWords.some((w) => norm.includes(w));
}

function parseYoutubeRss(xml, channelName) {
  const items = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = entryRe.exec(String(xml || ''))) !== null) {
    const block = m[1];
    const vid = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i)?.[1]?.trim();
    const title = block.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
    if (!vid || !title) continue;
    const minuteMatch = title.match(/\b(\d{1,3})\s*['’]/);
    const isGoal = /\b(golo|goal)\b/i.test(normalizeText(title));
    items.push({
      id: `yt_${vid}`,
      title,
      source: channelName,
      kind: isGoal ? 'goal' : 'highlight',
      minute: minuteMatch ? parseInt(minuteMatch[1], 10) : null,
      thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
      externalUrl: `https://www.youtube.com/watch?v=${vid}`
    });
  }
  return items;
}

export async function fetchOfficialMatchVideos(match) {
  const cacheKey = `videos:${match.id}`;
  const cached = await getArtworkCache(cacheKey).catch(() => null);
  if (cached) return cached;

  const collected = [];
  try {
    const sb = await NativeBridge.httpGet({ url: 'https://www.scorebat.com/video-api/v3/', pool: 'public', timeoutMs: 8000 });
    if (sb && sb.ok && sb.body) {
      const json = JSON.parse(sb.body);
      for (const item of Array.isArray(json.response) ? json.response : []) {
        if (!matchesFixtureTitle(item.title, match.home.name, match.away.name)) continue;
        for (const v of Array.isArray(item.videos) ? item.videos : []) {
          const srcMatch = String(v.embed || '').match(/src=['"]([^'"]+)['"]/i);
          const embedUrl = srcMatch ? srcMatch[1] : '';
          if (!isAllowedVideoEmbedUrl(embedUrl)) continue;
          collected.push({
            id: `sb_${normalizeText(v.title)}_${collected.length}`,
            title: `${item.title} — ${v.title || 'Resumo Oficial'}`,
            source: 'ScoreBat',
            kind: /goal|golo/i.test(v.title || '') ? 'goal' : 'highlight',
            minute: null,
            thumbnail: item.thumbnail || '',
            embedUrl,
            externalUrl: item.matchviewUrl || embedUrl
          });
        }
      }
    }
  } catch {
    // non-fatal
  }

  const ytResults = await Promise.all(OFFICIAL_YT_CHANNELS.slice(0, 6).map(async (ch) => {
    try {
      const resp = await NativeBridge.httpGet({
        url: `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`,
        pool: 'public',
        timeoutMs: 7000
      });
      if (!resp || !resp.ok || !resp.body) return [];
      return parseYoutubeRss(resp.body, ch.name).filter((v) =>
        matchesFixtureTitle(v.title, match.home.name, match.away.name)
      );
    } catch {
      return [];
    }
  }));

  for (const v of ytResults.flat()) {
    if (isAllowedVideoEmbedUrl(v.embedUrl)) collected.push(v);
  }

  collected.sort((a, b) => {
    if (match.live) {
      if (a.kind !== b.kind) return a.kind === 'goal' ? -1 : 1;
      return (b.minute || 0) - (a.minute || 0);
    }
    if (a.kind !== b.kind) return a.kind === 'highlight' ? -1 : 1;
    return (a.minute || 999) - (b.minute || 999);
  });

  const ttlMs = match.live ? 5 * 60 * 1000 : 15 * 60 * 1000;
  await setArtworkCache(cacheKey, collected, ttlMs).catch(() => {});
  return collected;
}
