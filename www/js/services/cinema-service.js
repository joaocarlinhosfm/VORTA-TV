import { NativeBridge } from '../core/bridge.js';
import { getArtworkCache, setArtworkCache } from '../core/db.js';

const CINEMA_TTL_MS = 24 * 60 * 60 * 1000;
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p/';

async function tmdbGet(path, token) {
  if (!token) throw new Error('Token TMDB nao configurado.');
  const cacheKey = `cinema:${path}`;
  const cached = await getArtworkCache(cacheKey).catch(() => null);
  if (cached) return cached;

  const resp = await NativeBridge.httpGet({
    url: `${TMDB_BASE}${path}${path.includes('?') ? '&' : '?'}language=pt-PT`,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    pool: 'public',
    timeoutMs: 12000
  });
  if (!resp || !resp.ok) throw new Error(`Erro TMDB (${resp?.status || 'rede'})`);
  const data = JSON.parse(resp.body);
  await setArtworkCache(cacheKey, data, CINEMA_TTL_MS).catch(() => {});
  return data;
}

function normalizeTmdbItem(item, forceType) {
  const mediaType = forceType || item.media_type || (item.first_air_date ? 'tv' : 'movie');
  return {
    id: item.id,
    mediaType,
    title: item.title || item.name || 'Sem titulo',
    overview: item.overview || '',
    poster: item.poster_path ? `${TMDB_IMG}w342${item.poster_path}` : '',
    backdrop: item.backdrop_path ? `${TMDB_IMG}w1280${item.backdrop_path}` : '',
    rating: item.vote_average ? Number(item.vote_average).toFixed(1) : '—',
    year: String(item.release_date || item.first_air_date || '').slice(0, 4)
  };
}

export async function fetchCinemaCatalog(token) {
  const [trending, popMovies, popTv, topRated] = await Promise.all([
    tmdbGet('/trending/all/week', token),
    tmdbGet('/movie/popular', token),
    tmdbGet('/tv/popular', token),
    tmdbGet('/movie/top_rated', token)
  ]);
  return {
    trending: (trending.results || []).map((i) => normalizeTmdbItem(i)),
    movies: (popMovies.results || []).map((i) => normalizeTmdbItem(i, 'movie')),
    series: (popTv.results || []).map((i) => normalizeTmdbItem(i, 'tv')),
    topRated: (topRated.results || []).map((i) => normalizeTmdbItem(i, 'movie'))
  };
}

export async function searchCinemaTmdb(token, query) {
  const data = await tmdbGet(`/search/multi?query=${encodeURIComponent(query)}`, token);
  return (data.results || []).filter((i) => i.media_type === 'movie' || i.media_type === 'tv').map((i) => normalizeTmdbItem(i));
}

export async function fetchCinemaDetail(token, mediaType, id) {
  const data = await tmdbGet(`/${mediaType}/${id}?append_to_response=external_ids,videos`, token);
  const trailer = (data.videos?.results || []).find((v) => v.site === 'YouTube' && v.type === 'Trailer')
    || (data.videos?.results || []).find((v) => v.site === 'YouTube');
  return {
    id: data.id,
    imdbId: data.external_ids?.imdb_id || data.imdb_id || '',
    mediaType,
    title: data.title || data.name || '',
    overview: data.overview || '',
    poster: data.poster_path ? `${TMDB_IMG}w342${data.poster_path}` : '',
    backdrop: data.backdrop_path ? `${TMDB_IMG}w1280${data.backdrop_path}` : '',
    rating: data.vote_average ? Number(data.vote_average).toFixed(1) : '—',
    year: String(data.release_date || data.first_air_date || '').slice(0, 4),
    runtime: data.runtime ? `${data.runtime} min` : (data.episode_run_time?.[0] ? `${data.episode_run_time[0]} min/ep` : ''),
    genres: (data.genres || []).map((g) => g.name),
    seasons: (data.seasons || []).filter((s) => s.season_number > 0),
    trailerUrl: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : ''
  };
}

export async function fetchSeasonEpisodes(token, tvId, seasonNumber) {
  const data = await tmdbGet(`/tv/${tvId}/season/${seasonNumber}`, token);
  return (data.episodes || []).map((ep) => ({
    episodeNumber: ep.episode_number,
    seasonNumber,
    name: ep.name || `Episódio ${ep.episode_number}`,
    overview: ep.overview || '',
    still: ep.still_path ? `${TMDB_IMG}w300${ep.still_path}` : ''
  }));
}

function normalizeAddonBase(raw) {
  return String(raw || '').trim().replace(/^stremio:\/\//i, 'https://').replace(/\/manifest\.json$/i, '').replace(/\/+$/, '');
}

export function parseStreamMeta(stream) {
  const label = `${stream.name || ''} ${stream.title || ''} ${stream.description || ''}`;
  const cached = /rd\+|⚡|instant/i.test(label);
  const is4k = /2160p|4k|uhd/i.test(label);
  const is1080 = /1080p/i.test(label);
  const hasPt = /\b(pt|por|portuguese|portugues|pt-pt|pt-br)\b/i.test(label);
  const hdr = /dv|dolby vision|hdr10\+?|hdr/i.test(label) ? (label.match(/dolby vision|dv|hdr10\+?|hdr/i)?.[0].toUpperCase() || '') : '';
  const audio = /atmos|truehd|dts-hd|ddp5\.1|eac3|ac3/i.test(label) ? (label.match(/atmos|truehd|dts-hd|ddp5\.1|eac3|ac3/i)?.[0].toUpperCase() || '') : '';
  const size = label.match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i)?.[1] || '';

  return {
    cached,
    quality: is4k ? '4K' : (is1080 ? '1080p' : 'HD'),
    hasPt,
    hdr,
    audio,
    size,
    fileName: String(stream.title || stream.name || 'Fonte Real-Debrid').split('\n')[0].trim(),
    url: stream.url || ''
  };
}

export async function fetchRealDebridStreams(addons, mediaType, imdbId, season = null, episode = null) {
  if (!imdbId || !Array.isArray(addons) || !addons.length) return [];
  const stremioType = mediaType === 'tv' ? 'series' : 'movie';
  const itemId = mediaType === 'tv' && season && episode ? `${imdbId}:${season}:${episode}` : imdbId;

  const lists = await Promise.all(addons.map(async (addonUrl) => {
    const base = normalizeAddonBase(addonUrl);
    if (!base) return [];
    try {
      const resp = await NativeBridge.httpGet({ url: `${base}/stream/${stremioType}/${encodeURIComponent(itemId)}.json`, pool: 'public', timeoutMs: 12000 });
      if (!resp || !resp.ok || !resp.body) return [];
      const json = JSON.parse(resp.body);
      return (json.streams || []).filter((s) => s.url).map(parseStreamMeta);
    } catch {
      return [];
    }
  }));

  const flat = lists.flat();
  flat.sort((a, b) => Number(b.cached) - Number(a.cached));
  return flat;
}

export async function fetchPortugueseSubtitles(mediaType, imdbId, season = null, episode = null) {
  if (!imdbId) return [];
  const type = mediaType === 'tv' ? 'series' : 'movie';
  const id = mediaType === 'tv' && season && episode ? `${imdbId}:${season}:${episode}` : imdbId;
  try {
    const resp = await NativeBridge.httpGet({ url: `https://opensubtitles-v3.strem.io/subtitles/${type}/${encodeURIComponent(id)}.json`, pool: 'public', timeoutMs: 8000 });
    if (!resp || !resp.ok || !resp.body) return [];
    const json = JSON.parse(resp.body);
    return (json.subtitles || []).filter((s) => /^(por|pob|pt)/i.test(String(s.lang || '')));
  } catch {
    return [];
  }
}
