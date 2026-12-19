import { NativeBridge } from '../core/bridge.js';
import { getArtworkCache, setArtworkCache } from '../core/db.js';
import { formatEspnDate, normalizeText } from '../core/utils.js';

const ROSTER_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const COMPETITIONS = [
  { id: 'liga_portugal', name: 'Liga Portugal', country: 'Portugal', espn: 'por.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/14.png' },
  { id: 'taca_portugal', name: 'Taça de Portugal', country: 'Portugal', espn: 'por.taca.portugal', defaultActive: true, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2293.png' },
  { id: 'taca_liga', name: 'Taça da Liga', country: 'Portugal', espn: 'por.taca.liga', defaultActive: true, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2294.png' },
  { id: 'champions', name: 'UEFA Champions League', country: 'Europa', espn: 'uefa.champions', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2.png' },
  { id: 'europa_league', name: 'UEFA Europa League', country: 'Europa', espn: 'uefa.europa', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2310.png' },
  { id: 'conference_league', name: 'UEFA Conference League', country: 'Europa', espn: 'uefa.europa.conf', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/20296.png' },
  { id: 'premier_league', name: 'Premier League', country: 'Inglaterra', espn: 'eng.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/23.png' },
  { id: 'la_liga', name: 'LaLiga', country: 'Espanha', espn: 'esp.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/15.png' },
  { id: 'serie_a', name: 'Serie A', country: 'Itália', espn: 'ita.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/12.png' },
  { id: 'bundesliga', name: 'Bundesliga', country: 'Alemanha', espn: 'ger.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/10.png' },
  { id: 'ligue_1', name: 'Ligue 1', country: 'França', espn: 'fra.1', defaultActive: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/9.png' },
  { id: 'liga_portugal_2', name: 'Liga Portugal 2', country: 'Portugal', espn: 'por.2', defaultActive: false, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/14.png' },
  { id: 'fa_cup', name: 'FA Cup', country: 'Inglaterra', espn: 'eng.fa', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/40.png' },
  { id: 'efl_cup', name: 'EFL Cup', country: 'Inglaterra', espn: 'eng.league_cup', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/41.png' },
  { id: 'copa_del_rey', name: 'Copa del Rey', country: 'Espanha', espn: 'esp.copa_del_rey', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/80.png' },
  { id: 'coppa_italia', name: 'Coppa Italia', country: 'Itália', espn: 'ita.coppa_italia', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2192.png' },
  { id: 'dfb_pokal', name: 'DFB-Pokal', country: 'Alemanha', espn: 'ger.dfb_pokal', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2061.png' },
  { id: 'eredivisie', name: 'Eredivisie', country: 'Países Baixos', espn: 'ned.1', defaultActive: false, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/11.png' },
  { id: 'saudi_pro_league', name: 'Saudi Pro League', country: 'Arábia Saudita', espn: 'ksa.1', defaultActive: false, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png' },
  { id: 'brasileirao', name: 'Brasileirão', country: 'Brasil', espn: 'bra.1', defaultActive: false, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/85.png' },
  { id: 'selecoes', name: 'Seleções FIFA / UEFA', country: 'Internacional', espn: 'fifa.worldq.uefa', defaultActive: false, isCup: true, logo: 'https://a.espncdn.com/i/leaguelogos/soccer/500/4.png' }
];

export const DEFAULT_COMPETITION_IDS = COMPETITIONS.filter((c) => c.defaultActive).map((c) => c.id);

export const FEATURED_CLUBS = [
  { id: 'fc_porto', name: 'FC Porto', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal', 'taca_liga', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/437.png' },
  { id: 'real_madrid', name: 'Real Madrid', country: 'Espanha', leagues: ['la_liga', 'copa_del_rey', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/86.png' },
  { id: 'sl_benfica', name: 'SL Benfica', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal', 'taca_liga', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/1929.png' },
  { id: 'fc_barcelona', name: 'FC Barcelona', country: 'Espanha', leagues: ['la_liga', 'copa_del_rey', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/83.png' },
  { id: 'sporting_cp', name: 'Sporting CP', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal', 'taca_liga', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/2250.png' },
  { id: 'man_utd', name: 'Manchester United', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/360.png' },
  { id: 'liverpool', name: 'Liverpool', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/364.png' },
  { id: 'man_city', name: 'Manchester City', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/382.png' },
  { id: 'sc_braga', name: 'SC Braga', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal', 'taca_liga', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/2994.png' },
  { id: 'vitoria_sc', name: 'Vitória SC', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal', 'taca_liga', 'conference_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/2999.png' },
  { id: 'arsenal', name: 'Arsenal', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/359.png' },
  { id: 'chelsea', name: 'Chelsea', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'conference_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/363.png' },
  { id: 'tottenham', name: 'Tottenham', country: 'Inglaterra', leagues: ['premier_league', 'fa_cup', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/367.png' },
  { id: 'atletico_madrid', name: 'Atlético Madrid', country: 'Espanha', leagues: ['la_liga', 'copa_del_rey', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/1068.png' },
  { id: 'bayern', name: 'Bayern Munique', country: 'Alemanha', leagues: ['bundesliga', 'dfb_pokal', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/132.png' },
  { id: 'dortmund', name: 'Borussia Dortmund', country: 'Alemanha', leagues: ['bundesliga', 'dfb_pokal', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/124.png' },
  { id: 'leverkusen', name: 'Bayer Leverkusen', country: 'Alemanha', leagues: ['bundesliga', 'dfb_pokal', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/131.png' },
  { id: 'psg', name: 'Paris Saint-Germain', country: 'França', leagues: ['ligue_1', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/160.png' },
  { id: 'marseille', name: 'Olympique Marselha', country: 'França', leagues: ['ligue_1'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/176.png' },
  { id: 'inter', name: 'Inter Milão', country: 'Itália', leagues: ['serie_a', 'coppa_italia', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/110.png' },
  { id: 'ac_milan', name: 'AC Milan', country: 'Itália', leagues: ['serie_a', 'coppa_italia', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/103.png' },
  { id: 'juventus', name: 'Juventus', country: 'Itália', leagues: ['serie_a', 'coppa_italia', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/111.png' },
  { id: 'napoli', name: 'Nápoles', country: 'Itália', leagues: ['serie_a', 'coppa_italia'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/114.png' },
  { id: 'roma', name: 'AS Roma', country: 'Itália', leagues: ['serie_a', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/104.png' },
  { id: 'atalanta', name: 'Atalanta', country: 'Itália', leagues: ['serie_a', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/105.png' },
  { id: 'boavista', name: 'Boavista', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/2993.png' },
  { id: 'famalicao', name: 'FC Famalicão', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/12694.png' },
  { id: 'gil_vicente', name: 'Gil Vicente', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/3699.png' },
  { id: 'rio_ave', name: 'Rio Ave', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/3822.png' },
  { id: 'moreirense', name: 'Moreirense', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/3696.png' },
  { id: 'santa_clara', name: 'Santa Clara', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/12215.png' },
  { id: 'estoril', name: 'Estoril Praia', country: 'Portugal', leagues: ['liga_portugal', 'taca_portugal'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/12216.png' },
  { id: 'ajax', name: 'Ajax', country: 'Países Baixos', leagues: ['eredivisie', 'europa_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/139.png' },
  { id: 'psv', name: 'PSV Eindhoven', country: 'Países Baixos', leagues: ['eredivisie', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/148.png' },
  { id: 'feyenoord', name: 'Feyenoord', country: 'Países Baixos', leagues: ['eredivisie', 'champions'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/142.png' },
  { id: 'al_nassr', name: 'Al-Nassr', country: 'Arábia Saudita', leagues: ['saudi_pro_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/817.png' },
  { id: 'al_hilal', name: 'Al-Hilal', country: 'Arábia Saudita', leagues: ['saudi_pro_league'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/929.png' },
  { id: 'flamengo', name: 'Flamengo', country: 'Brasil', leagues: ['brasileirao'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/819.png' },
  { id: 'palmeiras', name: 'Palmeiras', country: 'Brasil', leagues: ['brasileirao'], logo: 'https://a.espncdn.com/i/teamlogos/soccer/500/2029.png' },
  { id: 'portugal_sel', name: 'Seleção Portugal', country: 'Internacional', leagues: ['selecoes'], logo: 'https://a.espncdn.com/i/teamlogos/countries/500/por.png' },
  { id: 'brasil_sel', name: 'Seleção Brasil', country: 'Internacional', leagues: ['selecoes'], logo: 'https://a.espncdn.com/i/teamlogos/countries/500/bra.png' }
];

export function buildEspnDateRange(now = new Date()) {
  const from = new Date(now.getTime() - 24 * 3600 * 1000);
  const to = new Date(now.getTime() + 9 * 24 * 3600 * 1000);
  return `${formatEspnDate(from)}-${formatEspnDate(to)}`;
}

async function fetchEspnJson(path) {
  const hosts = [
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${path}`,
    `https://site.web.api.espn.com/apis/site/v2/sports/soccer/${path}`
  ];
  for (const url of hosts) {
    try {
      const resp = await NativeBridge.httpGet({ url, pool: 'public', timeoutMs: 10000 });
      if (resp && resp.ok && resp.body) return JSON.parse(resp.body);
    } catch {
      // fallback host
    }
  }
  return null;
}

function mapEspnEvent(ev, comp) {
  const competition = ev.competitions?.[0];
  const competitors = competition?.competitors || [];
  const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];
  if (!home || !away) return null;

  const stType = ev.status?.type || {};
  const state = stType.state || 'pre';

  return {
    id: String(ev.id),
    espnLeague: comp.espn,
    competitionId: comp.id,
    competitionName: comp.name,
    competitionLogo: comp.logo,
    dateIso: ev.date,
    timestamp: Date.parse(ev.date) || Date.now(),
    state,
    live: state === 'in',
    finished: state === 'post',
    statusShort: stType.shortDetail || stType.detail || '',
    clock: ev.status?.displayClock || '',
    venue: competition?.venue?.fullName || '',
    city: competition?.venue?.address?.city || '',
    home: {
      id: String(home.team?.id || ''),
      name: home.team?.displayName || home.team?.shortDisplayName || 'Casa',
      shortName: home.team?.shortDisplayName || home.team?.name || 'Casa',
      logo: home.team?.logo || '',
      score: home.score ?? '0',
      color: home.team?.color ? `#${home.team.color}` : '#181d24',
      redCards: Number(home.statistics?.find((s) => s.name === 'redCards')?.displayValue || 0),
      record: home.records?.[0]?.summary || '',
      form: home.form || ''
    },
    away: {
      id: String(away.team?.id || ''),
      name: away.team?.displayName || away.team?.shortDisplayName || 'Fora',
      shortName: away.team?.shortDisplayName || away.team?.name || 'Fora',
      logo: away.team?.logo || '',
      score: away.score ?? '0',
      color: away.team?.color ? `#${away.team.color}` : '#2e3744',
      redCards: Number(away.statistics?.find((s) => s.name === 'redCards')?.displayValue || 0),
      record: away.records?.[0]?.summary || '',
      form: away.form || ''
    }
  };
}

export async function fetchScoreboardForCompetitions(competitionIds = DEFAULT_COMPETITION_IDS) {
  const selected = COMPETITIONS.filter((c) => competitionIds.includes(c.id));
  const list = selected.length ? selected : COMPETITIONS.filter((c) => c.defaultActive);
  const range = buildEspnDateRange(new Date());
  const todayStr = formatEspnDate(new Date());

  const results = await Promise.all(list.map(async (comp) => {
    let data = await fetchEspnJson(`${comp.espn}/scoreboard?dates=${range}`);
    let events = Array.isArray(data?.events) ? data.events : [];
    if (!events.length && !comp.isCup) {
      data = await fetchEspnJson(`${comp.espn}/scoreboard?dates=${todayStr}`);
      events = Array.isArray(data?.events) ? data.events : [];
    }
    return events.map((ev) => mapEspnEvent(ev, comp)).filter(Boolean);
  }));

  const seen = new Set();
  const unique = [];
  for (const m of results.flat()) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    unique.push(m);
  }
  unique.sort((a, b) => a.timestamp - b.timestamp);
  return unique;
}

export async function fetchMatchSummary(espnLeague, eventId) {
  return fetchEspnJson(`${espnLeague}/summary?event=${encodeURIComponent(eventId)}`);
}

export async function getTeamCutoutsMap(teamName) {
  const norm = normalizeText(teamName);
  if (!norm) return {};
  const cacheKey = `roster:${norm}`;
  const cached = await getArtworkCache(cacheKey).catch(() => null);
  if (cached) return cached;

  const map = {};
  try {
    const resp = await NativeBridge.httpGet({
      url: `https://www.thesportsdb.com/api/v1/json/3/searchplayers.php?t=${encodeURIComponent(teamName)}`,
      pool: 'public',
      timeoutMs: 8000
    });
    if (resp && resp.ok && resp.body) {
      const json = JSON.parse(resp.body);
      for (const pl of Array.isArray(json.player) ? json.player : []) {
        const img = pl.strCutout || pl.strThumb || '';
        if (pl.strPlayer && img.startsWith('https://')) {
          map[normalizeText(pl.strPlayer)] = img;
        }
      }
    }
    await setArtworkCache(cacheKey, map, ROSTER_TTL_MS).catch(() => {});
  } catch {
    // non-blocking
  }
  return map;
}
