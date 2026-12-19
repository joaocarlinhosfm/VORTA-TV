import { fetchMatchSummary, getTeamCutoutsMap } from '../services/sports-artwork.js';
import { matchChannelsForFixture } from '../services/sports-matcher.js';
import { fetchOfficialMatchVideos, isAllowedVideoEmbedUrl } from '../services/match-videos.js';
import { detectInvertX, getPlayerCoords } from '../services/formations.js';
import { getArtworkCache, setArtworkCache } from '../core/db.js';
import { NativeBridge } from '../core/bridge.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { escapeHtml, formatTime, normalizeText } from '../core/utils.js';
import { state, showMatchChannelModal, showToast } from './ui-state.js';
import { playChannelOrStream } from './player-overlay.js';

let currentOverlayMatch = null;
let detailTab = 'summary';
let pitchMode = 'full';
let inspectorIdx = 0;

export function closeMatchDetail() {
  const el = document.getElementById('ws-match-detail');
  if (!el) return;
  el.classList.add('hidden');
  el.innerHTML = '';
  currentOverlayMatch = null;
  clearFocusTrap();
}

export async function openMatchDetail(match) {
  const el = document.getElementById('ws-match-detail');
  if (!el || !match) return;
  currentOverlayMatch = match;
  detailTab = 'summary';
  pitchMode = 'full';
  inspectorIdx = 0;

  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="detail-shell">
      <div class="row-between">
        <button type="button" class="btn btn-ghost btn-sm" data-md-act="back">&lt; Jogos</button>
        <span class="meta-text">${escapeHtml(match.competitionName)}</span>
      </div>
      <div class="card-xl row-gap-12">
        <span class="spinner" aria-hidden="true"></span>
        <span>A carregar Centro de Jogo...</span>
      </div>
    </div>
  `;
  setFocusTrap(el);

  const [summary, videos, homeCutouts, awayCutouts] = await Promise.all([
    fetchMatchSummary(match.espnLeague, match.id).catch(() => null),
    fetchOfficialMatchVideos(match).catch(() => []),
    getTeamCutoutsMap(match.home.name).catch(() => ({})),
    getTeamCutoutsMap(match.away.name).catch(() => ({}))
  ]);

  if (currentOverlayMatch?.id !== match.id) return;
  const model = await buildDetailModel(match, summary, videos, homeCutouts, awayCutouts);
  renderDetail(el, model);
}

async function buildDetailModel(match, summary, videos, homeCutouts, awayCutouts) {
  const keyEvents = Array.isArray(summary?.keyEvents) ? summary.keyEvents : [];
  const commentary = Array.isArray(summary?.commentary) ? summary.commentary : [];
  const rostersRaw = Array.isArray(summary?.rosters) ? summary.rosters : [];
  const boxTeams = Array.isArray(summary?.boxscore?.teams) ? summary.boxscore.teams : [];
  const gameInfo = summary?.gameInfo || {};
  const h2h = Array.isArray(summary?.headToHeadGames) ? summary.headToHeadGames : [];

  const deltaKey = `activity:${match.id}`;
  const storedDeltas = (await getArtworkCache(deltaKey).catch(() => null)) || [];
  const statsPairs = extractBilateralStats(boxTeams);
  if (match.live && statsPairs.length) {
    const min = parseInt(match.clock, 10) || 0;
    const totalShots = statsPairs.find((s) => s.key === 'totalShots');
    if (min > 0 && totalShots) {
      const last = storedDeltas[storedDeltas.length - 1];
      if (!last || last.minute !== min) {
        storedDeltas.push({
          minute: min,
          homeDelta: Math.max(0, Number(totalShots.homeRaw) - (last?.homeTotal || 0)),
          awayDelta: Math.max(0, Number(totalShots.awayRaw) - (last?.awayTotal || 0)),
          homeTotal: Number(totalShots.homeRaw),
          awayTotal: Number(totalShots.awayRaw)
        });
        await setArtworkCache(deltaKey, storedDeltas, 48 * 3600 * 1000).catch(() => {});
      }
    }
  }

  return {
    match,
    videos,
    timeline: buildTimelineEvents(keyEvents, match, videos),
    activity: buildRealActivitySeries(keyEvents, commentary, storedDeltas, match),
    statsPairs,
    rosters: buildRosters(rostersRaw, match, homeCutouts, awayCutouts, keyEvents),
    h2h,
    info: {
      venue: gameInfo.venue?.fullName || match.venue || '—',
      city: gameInfo.venue?.address?.city || match.city || '',
      attendance: gameInfo.attendance ? Number(gameInfo.attendance).toLocaleString('pt-PT') : '—',
      referee: gameInfo.officials?.[0]?.fullName || '—',
      dateLabel: new Date(match.timestamp).toLocaleString('pt-PT', { dateStyle: 'full', timeStyle: 'short' })
    }
  };
}

function buildTimelineEvents(keyEvents, match, videos) {
  let homeRun = 0;
  let awayRun = 0;
  const items = [];
  const sorted = [...keyEvents].sort((a, b) => (parseInt(a.clock?.displayValue, 10) || 0) - (parseInt(b.clock?.displayValue, 10) || 0));

  for (const ev of sorted) {
    const minute = parseInt(ev.clock?.displayValue, 10) || 0;
    const typeText = String(ev.type?.text || '');
    const isGoal = /goal|penalty - scored/i.test(typeText) && !/missed|disallowed/i.test(typeText);
    const isHome = String(ev.team?.id || '') === String(match.home.id);
    if (isGoal) { if (isHome) homeRun += 1; else awayRun += 1; }
    const clip = isGoal ? videos.find((v) => v.kind === 'goal' && (v.minute === null || Math.abs(v.minute - minute) <= 2)) : null;

    items.push({
      minute,
      displayClock: ev.clock?.displayValue || `${minute}'`,
      typeText,
      isGoal,
      isRed: /red card/i.test(typeText),
      isYellow: /yellow card/i.test(typeText),
      isSub: /substitution/i.test(typeText),
      isVar: /var/i.test(typeText),
      player: ev.participants?.[0]?.athlete?.displayName || ev.shortText || ev.text || '',
      partialScore: isGoal ? `${homeRun}-${awayRun}` : '',
      clip: clip || null
    });
  }
  return items.reverse();
}

function buildRealActivitySeries(keyEvents, commentary, liveDeltas, match) {
  const buckets = new Map();
  const addWeight = (minute, side, weight, label) => {
    const m = Math.max(1, Math.min(120, parseInt(minute, 10) || 0));
    if (!m) return;
    if (!buckets.has(m)) buckets.set(m, { minute: m, home: 0, away: 0, labels: [], marker: null });
    const b = buckets.get(m);
    if (side === 'home') b.home += weight; else b.away += weight;
    if (label) b.labels.push(label);
  };

  for (const ev of keyEvents) {
    const m = parseInt(ev.clock?.displayValue, 10) || 0;
    if (!m) continue;
    const side = String(ev.team?.id || '') === String(match.home.id) ? 'home' : 'away';
    const type = String(ev.type?.text || '');
    const isGoal = /goal/i.test(type) && !/disallowed/i.test(type);
    const isRed = /red card/i.test(type);
    addWeight(m, side, isGoal ? 10 : 5, `${ev.clock?.displayValue || m + "'"} · ${ev.shortText || type}`);
    if (isGoal || isRed) buckets.get(m).marker = { side, kind: isGoal ? 'goal' : 'red' };
  }
  for (const c of commentary) {
    const m = parseInt(c.time?.displayValue, 10) || 0;
    if (!m) continue;
    const txt = String(c.text || '');
    const homeHit = normalizeText(txt).includes(normalizeText(match.home.shortName));
    const awayHit = normalizeText(txt).includes(normalizeText(match.away.shortName));
    if (homeHit || awayHit) addWeight(m, homeHit ? 'home' : 'away', 2, `${m}' · ${txt.slice(0, 72)}`);
  }
  for (const d of liveDeltas) {
    if (d.homeDelta > 0) addWeight(d.minute, 'home', d.homeDelta * 3, `${d.minute}' · Remate ${match.home.shortName}`);
    if (d.awayDelta > 0) addWeight(d.minute, 'away', d.awayDelta * 3, `${d.minute}' · Remate ${match.away.shortName}`);
  }
  return Array.from(buckets.values()).sort((a, b) => a.minute - b.minute);
}

function extractBilateralStats(boxTeams) {
  if (boxTeams.length < 2) return [];
  const homeStats = boxTeams[0]?.statistics || [];
  const awayStats = boxTeams[1]?.statistics || [];
  const wanted = [
    ['possessionPct', 'Posse de bola'], ['totalShots', 'Remates totais'], ['shotsOnTarget', 'Remates à baliza'],
    ['wonCorners', 'Cantos'], ['accuratePasses', 'Passes certos'], ['passPct', '% Passe'],
    ['foulsCommitted', 'Faltas'], ['offsides', 'Foras de jogo'], ['saves', 'Defesas'],
    ['yellowCards', 'Cartões amarelos'], ['redCards', 'Cartões vermelhos']
  ];
  const pairs = [];
  for (const [key, label] of wanted) {
    const h = homeStats.find((s) => s.name === key);
    const a = awayStats.find((s) => s.name === key);
    if (!h && !a) continue;
    const hNum = parseFloat(String(h?.displayValue ?? '0').replace('%', '')) || 0;
    const aNum = parseFloat(String(a?.displayValue ?? '0').replace('%', '')) || 0;
    const sum = Math.max(1, hNum + aNum);
    pairs.push({ key, label, homeText: h?.displayValue ?? '0', awayText: a?.displayValue ?? '0', homeRaw: hNum, awayRaw: aNum, homePct: Math.round((hNum / sum) * 100), awayPct: Math.round((aNum / sum) * 100) });
  }
  return pairs;
}

function buildRosters(rostersRaw, match, homeCutouts, awayCutouts, keyEvents) {
  if (!rostersRaw.length) return null;
  const parseSide = (raw, side, cutouts, teamColor) => {
    const all = (Array.isArray(raw?.roster) ? raw.roster : []).map((e) => {
      const name = e.athlete?.displayName || e.athlete?.shortName || 'Jogador';
      const norm = normalizeText(name);
      const cutout = cutouts[norm] || '';
      const headshot = e.athlete?.headshot?.href || '';
      const evs = keyEvents.filter((k) => normalizeText(k.participants?.[0]?.athlete?.displayName || '') === norm);
      return {
        name,
        shortName: e.athlete?.shortName || name.split(' ').slice(-1)[0],
        jersey: e.jersey || '?',
        formationPlace: Number(e.formationPlace || 0),
        positionAbbr: e.position?.abbreviation || '',
        starter: Boolean(e.starter),
        primaryImg: cutout || headshot,
        secondaryImg: cutout ? headshot : '',
        teamColor,
        goals: evs.filter((k) => /goal/i.test(k.type?.text || '') && !/own/i.test(k.type?.text || '')).length,
        ownGoals: evs.filter((k) => /own goal/i.test(k.type?.text || '')).length,
        assists: keyEvents.filter((k) => normalizeText(k.participants?.[1]?.athlete?.displayName || '') === norm && /goal/i.test(k.type?.text || '')).length,
        yellow: evs.some((k) => /yellow/i.test(k.type?.text || '')),
        red: evs.some((k) => /red/i.test(k.type?.text || '')),
        subOut: e.subbedOut ? (e.subbedOutTime || '') : '',
        subIn: e.subbedIn ? (e.subbedInTime || '') : ''
      };
    });
    const starters = all.filter((p) => p.starter).slice(0, 11);
    return { formation: raw?.formation || '4-3-3', invertX: detectInvertX(starters), starters, bench: all.filter((p) => !p.starter), side };
  };
  const home = parseSide(rostersRaw.find((r) => r.homeAway === 'home') || rostersRaw[0], 'home', homeCutouts, match.home.color);
  const away = parseSide(rostersRaw.find((r) => r.homeAway === 'away') || rostersRaw[1], 'away', awayCutouts, match.away.color);
  return (home.starters.length || away.starters.length) ? { home, away } : null;
}

function renderDetail(container, model) {
  const { match, videos, rosters } = model;
  const matchedChannels = matchChannelsForFixture(match, state.channels, state.epgMap);
  const tabs = [{ id: 'summary', label: 'Resumo' }, { id: 'stats', label: 'Estatísticas' }];
  if (rosters) tabs.push({ id: 'lineups', label: '11 Inicial' });
  if (videos.length) tabs.push({ id: 'videos', label: 'Golos / Resumo' });
  tabs.push({ id: 'info', label: 'Info' });
  if (!tabs.some((t) => t.id === detailTab)) detailTab = 'summary';

  container.innerHTML = `
    <div class="detail-shell">
      <div class="row-between">
        <button type="button" class="btn btn-ghost btn-sm" data-md-act="back">&lt; Jogos</button>
        <span class="truncate">${escapeHtml(match.competitionName)}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-md-act="refresh">Atualizar</button>
      </div>
      <div class="match-hero-box">
        <div class="scoreboard-grid">
          <div class="sb-team">
            ${match.home.logo ? `<img class="sb-crest" src="${escapeHtml(match.home.logo)}" alt="" data-img-fallback="remove">` : ''}
            <strong>${escapeHtml(match.home.name)}</strong>
            ${match.home.redCards > 0 ? `<span class="row-gap-8">${'<span class="red-card-pip"></span>'.repeat(match.home.redCards)}</span>` : ''}
          </div>
          <div class="stack-sm">
            <div class="sb-score ${match.live ? 'is-live' : ''}">
              ${match.live || match.finished ? `${escapeHtml(match.home.score)} - ${escapeHtml(match.away.score)}` : escapeHtml(formatTime(match.timestamp))}
            </div>
            <span class="meta-text" style="text-align:center">${escapeHtml(match.live ? (match.clock || match.statusShort) : match.statusShort)}</span>
          </div>
          <div class="sb-team">
            ${match.away.logo ? `<img class="sb-crest" src="${escapeHtml(match.away.logo)}" alt="" data-img-fallback="remove">` : ''}
            <strong>${escapeHtml(match.away.name)}</strong>
            ${match.away.redCards > 0 ? `<span class="row-gap-8">${'<span class="red-card-pip"></span>'.repeat(match.away.redCards)}</span>` : ''}
          </div>
        </div>
        ${matchedChannels.length ? `
          <div class="row-between card">
            <span class="truncate">${escapeHtml(matchedChannels[0].name)}</span>
            <button type="button" class="btn btn-primary btn-sm" data-md-act="watch">${match.live ? 'Ver em direto' : 'Abrir canal'}</button>
          </div>
        ` : ''}
      </div>
      <div class="tabs-strip-equal" role="tablist">
        ${tabs.map((t) => `<button type="button" class="seg-btn ${detailTab === t.id ? 'is-active' : ''}" role="tab" aria-selected="${detailTab === t.id}" data-md-tab="${t.id}">${escapeHtml(t.label)}</button>`).join('')}
      </div>
      <div class="stack-md">${renderTabBody(model)}</div>
    </div>
  `;

  container.onclick = (ev) => {
    const act = ev.target.closest('[data-md-act]')?.dataset.mdAct;
    if (act === 'back') { closeMatchDetail(); return; }
    if (act === 'refresh') { openMatchDetail(match); return; }
    if (act === 'watch') {
      if (matchedChannels.length === 1) playChannelOrStream(matchedChannels[0]);
      else if (matchedChannels.length > 1) showMatchChannelModal(`${match.home.shortName} vs ${match.away.shortName}`, matchedChannels, (ch) => playChannelOrStream(ch));
      return;
    }
    const tabId = ev.target.closest('[data-md-tab]')?.dataset.mdTab;
    if (tabId) { detailTab = tabId; renderDetail(container, model); return; }
    const pm = ev.target.closest('[data-pitch-mode]')?.dataset.pitchMode;
    if (pm) { pitchMode = pm; renderDetail(container, model); return; }
    const step = ev.target.closest('[data-insp-step]')?.dataset.inspStep;
    if (step && model.activity.length) { inspectorIdx = (inspectorIdx + Number(step) + model.activity.length) % model.activity.length; renderDetail(container, model); return; }
    if (ev.target.closest('[data-jump-clip]')) { detailTab = 'videos'; renderDetail(container, model); return; }
    const playVidBtn = ev.target.closest('[data-load-video-idx]');
    if (playVidBtn) {
      const vid = model.videos[Number(playVidBtn.dataset.loadVideoIdx)];
      if (vid && isAllowedVideoEmbedUrl(vid.embedUrl)) {
        const stage = playVidBtn.closest('.video-stage');
        if (stage) stage.innerHTML = `<iframe class="video-iframe" src="${escapeHtml(vid.embedUrl)}" allowfullscreen allow="autoplay; encrypted-media"></iframe>`;
      }
      return;
    }
    const extUrl = ev.target.closest('[data-open-external]')?.dataset.openExternal;
    if (extUrl) NativeBridge.openExternal(extUrl).catch(() => showToast('Não foi possível abrir o vídeo.'));
  };
}

function renderTabBody(model) {
  if (detailTab === 'summary') return renderSummaryTab(model);
  if (detailTab === 'stats') return renderStatsTab(model);
  if (detailTab === 'lineups') return renderLineupsTab(model);
  if (detailTab === 'videos') return renderVideosTab(model);
  return renderInfoTab(model);
}

function renderSummaryTab(model) {
  const { activity, timeline, match } = model;
  if (inspectorIdx >= activity.length) inspectorIdx = Math.max(0, activity.length - 1);
  const activePoint = activity[inspectorIdx];
  const activityCard = activity.length
    ? `
      <div class="card stack-md">
        <h3 class="section-title">Atividade do Jogo</h3>
        <svg class="activity-svg" viewBox="0 0 360 120" preserveAspectRatio="none" aria-label="Gráfico de atividade">
          <line x1="0" y1="60" x2="360" y2="60" stroke="#2e3744" stroke-width="1"/>
          ${activity.map((pt, i) => {
            const x = Math.round((pt.minute / 95) * 340) + 10;
            const hBar = Math.min(44, pt.home * 4);
            const aBar = Math.min(44, pt.away * 4);
            const isSel = i === inspectorIdx;
            const mDot = pt.marker ? `<circle cx="${x}" cy="${pt.marker.side === 'home' ? 10 : 110}" r="4" fill="${pt.marker.kind === 'red' ? '#ff3b30' : '#c8ff32'}"/>` : '';
            return `<rect x="${x - 2}" y="${60 - hBar}" width="4" height="${hBar}" fill="${isSel ? '#ffffff' : '#c8ff32'}" rx="2"/><rect x="${x - 2}" y="60" width="4" height="${aBar}" fill="${isSel ? '#ffffff' : '#9aa3b0'}" rx="2"/>${mDot}`;
          }).join('')}
        </svg>
        <div class="inspector-bar">
          <button type="button" class="btn btn-secondary btn-sm" data-insp-step="-1" aria-label="Lance anterior">&lt;</button>
          <span class="truncate">${escapeHtml(activePoint?.labels?.[0] || `${activePoint?.minute}'`)}</span>
          <button type="button" class="btn btn-secondary btn-sm" data-insp-step="1" aria-label="Próximo lance">&gt;</button>
        </div>
      </div>
    `
    : '<div class="card"><p class="muted">Sem dados reais de atividade minuto-a-minuto disponíveis ainda.</p></div>';

  let addedHt = false;
  const timelineHtml = timeline.length
    ? `
      <div class="card stack-sm">
        <h3 class="section-title">Momentos do Jogo</h3>
        <div class="timeline-list">
          ${match.finished ? '<div class="timeline-divider">Final</div>' : ''}
          ${timeline.map((ev) => {
            let divider = '';
            if (!addedHt && ev.minute <= 45) { addedHt = true; divider = '<div class="timeline-divider">Intervalo</div>'; }
            const icon = ev.isGoal ? '⚽' : (ev.isRed ? '🟥' : (ev.isYellow ? '🟨' : (ev.isSub ? '⇄' : (ev.isVar ? 'VAR' : '•'))));
            return `${divider}<div class="timeline-item"><div class="row-gap-12"><span class="badge-muted tabular">${escapeHtml(ev.displayClock)}</span><span>${icon}</span><div class="stack-sm"><strong>${escapeHtml(ev.player)} ${ev.partialScore ? `(${escapeHtml(ev.partialScore)})` : ''}</strong><span class="meta-text">${escapeHtml(ev.typeText)}</span></div></div>${ev.clip ? `<button type="button" class="btn btn-primary btn-sm" data-jump-clip="${escapeHtml(ev.clip.id)}">▶ Ver</button>` : ''}</div>`;
          }).join('')}
        </div>
      </div>
    `
    : '<div class="card"><p class="muted">Ainda sem momentos registados para este encontro.</p></div>';

  return `${activityCard}${timelineHtml}`;
}

function renderStatsTab(model) {
  if (model.statsPairs.length) {
    return `<div class="card">${model.statsPairs.map((s) => `<div class="stat-row"><div class="row-between"><strong class="tabular">${escapeHtml(s.homeText)}</strong><span class="meta-text">${escapeHtml(s.label)}</span><strong class="tabular">${escapeHtml(s.awayText)}</strong></div><div class="stat-bars"><div class="stat-track stat-track-home"><div class="stat-bar-home" style="width:${s.homePct}%"></div></div><div class="stat-track"><div class="stat-bar-away" style="width:${s.awayPct}%"></div></div></div></div>`).join('')}</div>`;
  }
  return renderPreMatchCards(model.match, model.h2h);
}

function renderFormBadges(formStr) {
  const chars = String(formStr || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5).split('');
  if (!chars.length) return '<span class="meta-text">—</span>';
  const map = { W: ['V', 'form-w'], D: ['E', 'form-d'], L: ['D', 'form-l'] };
  return chars.map((c) => `<span class="form-badge ${map[c][1]}">${map[c][0]}</span>`).join('');
}

function renderPreMatchCards(match, h2h) {
  const h2hEvents = h2h[0]?.events || [];
  return `
    <div class="card stack-md">
      <h3 class="section-title">Registo na Época e Forma Recente</h3>
      <div class="row-between">
        <div class="stack-sm"><strong>${escapeHtml(match.home.shortName)}</strong><span class="meta-text">Registo: ${escapeHtml(match.home.record || '—')}</span><div class="row-gap-8">${renderFormBadges(match.home.form)}</div></div>
        <div class="stack-sm" style="align-items:flex-end"><strong>${escapeHtml(match.away.shortName)}</strong><span class="meta-text">Registo: ${escapeHtml(match.away.record || '—')}</span><div class="row-gap-8">${renderFormBadges(match.away.form)}</div></div>
      </div>
    </div>
    <div class="card stack-sm">
      <h3 class="section-title">Confronto Direto (H2H)</h3>
      ${h2hEvents.length ? h2hEvents.slice(0, 5).map((g) => `<div class="timeline-item"><span class="meta-text">${escapeHtml(new Date(g.gameDate).toLocaleDateString('pt-PT'))}</span><strong>${escapeHtml(g.atVs || '')} ${escapeHtml(g.score || '')}</strong></div>`).join('') : '<p class="muted">Sem histórico direto recente devolvido pela API.</p>'}
    </div>
  `;
}

function renderPlayerNode(p, coords) {
  const badges = [];
  if (p.goals > 0) badges.push(p.goals > 1 ? `⚽${p.goals}` : '⚽');
  if (p.ownGoals > 0) badges.push('AG');
  if (p.assists > 0) badges.push('A');
  if (p.red) badges.push('🟥'); else if (p.yellow) badges.push('🟨');
  const avatarHtml = p.primaryImg
    ? `<img class="player-avatar" src="${escapeHtml(p.primaryImg)}" alt="${escapeHtml(p.shortName)}" data-img-fallback="cascade" data-fallback-url="${escapeHtml(p.secondaryImg)}" data-fallback-num="${escapeHtml(p.jersey)}" data-fallback-color="${escapeHtml(p.teamColor)}">`
    : `<span class="player-fallback-num" style="background-color:${escapeHtml(p.teamColor)}">${escapeHtml(p.jersey)}</span>`;
  return `
    <div class="player-node" style="left:${coords.x}%; top:${coords.y}%;" title="${escapeHtml(p.name)}${p.subOut ? ` (Saiu ${p.subOut}')` : ''}">
      <div class="player-avatar-wrap">${avatarHtml}${badges.length ? `<span class="player-badge">${escapeHtml(badges.join(' '))}</span>` : ''}${p.subOut ? `<span class="player-sub-badge">↓${escapeHtml(p.subOut)}'</span>` : ''}</div>
      <span class="player-label">${escapeHtml(p.jersey)} ${escapeHtml(p.shortName)}</span>
    </div>
  `;
}

function renderLineupsTab(model) {
  const { rosters, match } = model;
  if (!rosters) return '<div class="card"><p class="muted">11 Inicial indisponível.</p></div>';
  const activeSides = pitchMode === 'home' ? [rosters.home] : (pitchMode === 'away' ? [rosters.away] : [rosters.home, rosters.away]);
  const nodesHtml = activeSides.flatMap((sideData) =>
    sideData.starters.map((p, idx) => renderPlayerNode(p, getPlayerCoords(sideData.formation, p.formationPlace || idx + 1, { mode: pitchMode, side: sideData.side, invertX: sideData.invertX })))
  ).join('');
  const benchList = activeSides.flatMap((s) => s.bench.map((p) => ({ ...p, teamName: s.side === 'home' ? match.home.shortName : match.away.shortName })));

  return `
    <div class="segmented">
      <button type="button" class="seg-btn ${pitchMode === 'full' ? 'is-active' : ''}" data-pitch-mode="full">Campo inteiro</button>
      <button type="button" class="seg-btn ${pitchMode === 'home' ? 'is-active' : ''}" data-pitch-mode="home">${escapeHtml(match.home.shortName)} (${escapeHtml(rosters.home.formation)})</button>
      <button type="button" class="seg-btn ${pitchMode === 'away' ? 'is-active' : ''}" data-pitch-mode="away">${escapeHtml(match.away.shortName)} (${escapeHtml(rosters.away.formation)})</button>
    </div>
    <div class="pitch-box">
      <svg class="pitch-svg" viewBox="0 0 800 500" preserveAspectRatio="none" aria-hidden="true">
        <rect x="16" y="16" width="768" height="468" fill="none" stroke="rgba(245,247,250,0.28)" stroke-width="2"/>
        <line x1="400" y1="16" x2="400" y2="484" stroke="rgba(245,247,250,0.28)" stroke-width="2"/>
        <circle cx="400" cy="250" r="64" fill="none" stroke="rgba(245,247,250,0.28)" stroke-width="2"/>
        <rect x="16" y="130" width="110" height="240" fill="none" stroke="rgba(245,247,250,0.28)" stroke-width="2"/>
        <rect x="674" y="130" width="110" height="240" fill="none" stroke="rgba(245,247,250,0.28)" stroke-width="2"/>
      </svg>
      ${nodesHtml}
    </div>
    <div class="card stack-sm">
      <h3 class="section-title">Banco de Suplentes</h3>
      <div class="bench-grid">
        ${benchList.map((p) => `<div class="bench-item"><span class="player-fallback-num" style="background-color:${escapeHtml(p.teamColor)};width:32px;height:32px;">${escapeHtml(p.jersey)}</span><div class="stack-sm"><strong class="truncate">${escapeHtml(p.name)}</strong><span class="meta-text">${escapeHtml(p.teamName)}${p.subIn ? ` · ↑ ${escapeHtml(p.subIn)}' · Substituído` : ''}</span></div></div>`).join('')}
      </div>
    </div>
  `;
}

function renderVideosTab(model) {
  return `
    <div class="video-grid">
      ${model.videos.map((v, idx) => `
        <article class="video-card">
          <div class="video-stage">
            ${v.thumbnail ? `<img class="video-thumb" src="${escapeHtml(v.thumbnail)}" alt="" data-img-fallback="remove">` : ''}
            <div class="video-play-overlay"><button type="button" class="btn btn-primary" data-load-video-idx="${idx}">▶ Reproduzir</button></div>
          </div>
          <div class="video-meta">
            <div class="stack-sm">
              <span class="${v.kind === 'goal' ? 'badge-live' : 'badge-muted'}">${v.kind === 'goal' ? `Golo${v.minute ? ` · ${v.minute}'` : ''}` : 'Resumo Oficial'}</span>
              <strong class="truncate">${escapeHtml(v.title)}</strong>
              <span class="meta-text">${escapeHtml(v.source)}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-open-external="${escapeHtml(v.externalUrl)}">Abrir</button>
          </div>
        </article>
      `).join('')}
    </div>
  `;
}

function renderInfoTab(model) {
  const { info, match, h2h } = model;
  return `
    <div class="card stack-sm">
      <h3 class="section-title">Informações da Partida</h3>
      <div class="timeline-item"><span class="meta-text">Estádio</span><strong>${escapeHtml(info.venue)}</strong></div>
      <div class="timeline-item"><span class="meta-text">Cidade</span><strong>${escapeHtml(info.city || '—')}</strong></div>
      <div class="timeline-item"><span class="meta-text">Árbitro</span><strong>${escapeHtml(info.referee)}</strong></div>
      <div class="timeline-item"><span class="meta-text">Assistência</span><strong>${escapeHtml(info.attendance)}</strong></div>
      <div class="timeline-item"><span class="meta-text">Data e Hora</span><strong>${escapeHtml(info.dateLabel)}</strong></div>
    </div>
    ${renderPreMatchCards(match, h2h)}
  `;
}
