import { formatDayKey, normalizeText } from '../core/utils.js';

function getPtRightsHints(match) {
  const homeNorm = normalizeText(match.home?.name || '');
  const comp = match.competitionId;

  if (comp === 'liga_portugal') {
    if (homeNorm.includes('benfica')) return ['btv', 'benfica tv'];
    return ['sport tv 1', 'sport tv 2', 'sport tv+', 'sport tv'];
  }
  if (comp === 'taca_portugal' || comp === 'taca_liga') {
    return ['sport tv 1', 'rtp 1', 'tvi', 'sic', 'sport tv'];
  }
  if (comp === 'champions' || comp === 'europa_league' || comp === 'conference_league') {
    return ['sport tv 5', 'dazn 1', 'dazn 2', 'eleven 1', 'sport tv'];
  }
  if (comp === 'premier_league' || comp === 'la_liga' || comp === 'bundesliga' || comp === 'ligue_1') {
    return ['dazn 1', 'dazn 2', 'dazn 3', 'eleven 1', 'eleven 2'];
  }
  if (comp === 'serie_a' || comp === 'saudi_pro_league' || comp === 'eredivisie') {
    return ['sport tv 2', 'sport tv 3', 'sport tv 4', 'sport tv'];
  }
  if (comp === 'selecoes') {
    return ['rtp 1', 'sic', 'tvi', 'sport tv 1', 'canal 11'];
  }
  return ['sport tv', 'dazn', 'canal 11', 'rtp 1'];
}

export function findProgramAtTime(programs, timestampMs) {
  if (!Array.isArray(programs) || !programs.length) return null;
  let lo = 0;
  let hi = programs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = programs[mid];
    if (timestampMs >= p.start && timestampMs < p.stop) return p;
    if (timestampMs < p.start) hi = mid - 1;
    else lo = mid + 1;
  }
  return null;
}

export function matchChannelsForFixture(match, channels, epgMap) {
  if (!Array.isArray(channels) || !channels.length) return [];
  const homeTok = normalizeText(match.home?.shortName || match.home?.name || '').split(' ').filter((w) => w.length > 2);
  const awayTok = normalizeText(match.away?.shortName || match.away?.name || '').split(' ').filter((w) => w.length > 2);
  const ts = match.timestamp || Date.now();
  const scored = [];

  for (const ch of channels) {
    const chNorm = normalizeText(ch.name);
    let score = 0;
    const programs = epgMap && ch.epgId ? epgMap.get(ch.epgId) : null;
    const prog = findProgramAtTime(programs, ts);

    if (prog) {
      const pNorm = normalizeText(`${prog.title} ${prog.desc || ''}`);
      const hHit = homeTok.some((t) => pNorm.includes(t));
      const aHit = awayTok.some((t) => pNorm.includes(t));
      if (hHit && aHit) score += 100;
      else if (hHit || aHit) score += 45;
    }

    const hints = getPtRightsHints(match);
    hints.forEach((hint, idx) => {
      if (chNorm.includes(hint)) score += Math.max(10, 35 - idx * 4);
    });

    if (/\b(4k|uhd|fhd|hd)\b/.test(chNorm)) score += 4;
    if (score >= 25) scored.push({ channel: ch, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const dedup = [];
  const seenNames = new Set();
  for (const item of scored) {
    const key = normalizeText(item.channel.name).replace(/\b(fhd|hd|sd|4k|uhd|pt)\b/g, '').trim();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    dedup.push(item.channel);
    if (dedup.length >= 6) break;
  }
  return dedup;
}

export function groupMatchesByCompetition(matches) {
  const byDay = new Map();
  for (const m of matches) {
    const dayKey = formatDayKey(m.timestamp);
    if (!byDay.has(dayKey)) byDay.set(dayKey, new Map());
    const compMap = byDay.get(dayKey);
    const compKey = m.competitionId || m.competitionName;
    if (!compMap.has(compKey)) {
      compMap.set(compKey, {
        competitionId: compKey,
        competitionName: m.competitionName,
        competitionLogo: m.competitionLogo,
        matches: []
      });
    }
    compMap.get(compKey).matches.push(m);
  }

  const out = [];
  for (const [dayKey, compMap] of byDay.entries()) {
    out.push({ dayKey, competitions: Array.from(compMap.values()) });
  }
  out.sort((a, b) => a.dayKey.localeCompare(b.dayKey));
  return out;
}
