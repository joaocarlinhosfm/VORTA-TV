import { COMPETITIONS, DEFAULT_COMPETITION_IDS, FEATURED_CLUBS } from '../services/sports-artwork.js';
import { groupMatchesByCompetition, matchChannelsForFixture } from '../services/sports-matcher.js';
import { saveProfile } from '../core/db.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { escapeHtml, formatDayKey, formatFullDatePt, formatShortDatePt, formatTime, normalizeText } from '../core/utils.js';
import { state, showMatchChannelModal, showToast } from './ui-state.js';
import { playChannelOrStream } from './player-overlay.js';
import { openMatchDetail } from './match-detail.js';

let selectedDaySlot = 'today';
let onlyLive = false;
let onlyMyTeams = false;
const collapsedCompetitions = new Set();

function buildDaySlots() {
  const now = new Date();
  const makeDate = (d) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
  const d2 = makeDate(2);
  const d3 = makeDate(3);
  return [
    { id: 'yesterday', label: 'Ontem', date: makeDate(-1), key: formatDayKey(makeDate(-1)) },
    { id: 'today', label: 'Hoje', date: makeDate(0), key: formatDayKey(makeDate(0)) },
    { id: 'tomorrow', label: 'Amanhã', date: makeDate(1), key: formatDayKey(makeDate(1)) },
    { id: 'day2', label: formatShortDatePt(d2), date: d2, key: formatDayKey(d2) },
    { id: 'day3', label: formatShortDatePt(d3), date: d3, key: formatDayKey(d3) },
    { id: 'upcoming', label: 'Próximos dias', date: makeDate(0), key: 'upcoming' }
  ];
}

function getSportsPrefs() {
  return state.activeProfile?.preferences?.sports || { version: 2, clubs: [], competitions: DEFAULT_COMPETITION_IDS, customTopics: [] };
}

function filterMatchesByPrefs(matches) {
  if (!onlyMyTeams) return matches;
  const prefs = getSportsPrefs();
  const names = FEATURED_CLUBS.filter((c) => prefs.clubs.includes(c.id)).map((c) => normalizeText(c.name));
  const needles = [...names, ...(prefs.customTopics || []).map((t) => normalizeText(t))].filter(Boolean);
  if (!needles.length) return matches;
  return matches.filter((m) => needles.some((n) => normalizeText(`${m.home.name} ${m.away.name} ${m.competitionName}`).includes(n)));
}

export function renderMatchesTab(container, { onRefreshMatches }) {
  const slots = buildDaySlots();
  const baseMatches = filterMatchesByPrefs(state.matches);
  const liveCount = state.matches.filter((m) => m.live).length;

  if (selectedDaySlot === 'today' && !onlyLive) {
    const todayKey = slots[1].key;
    if (!baseMatches.some((m) => formatDayKey(m.timestamp) === todayKey)) {
      const firstPop = slots.find((s) => s.key !== 'upcoming' && baseMatches.some((m) => formatDayKey(m.timestamp) === s.key));
      if (firstPop) selectedDaySlot = firstPop.id;
      else if (baseMatches.length) selectedDaySlot = 'upcoming';
    }
  }

  const activeSlot = slots.find((s) => s.id === selectedDaySlot) || slots[1];
  const visibleMatches = onlyLive
    ? baseMatches.filter((m) => m.live)
    : (activeSlot.key === 'upcoming'
      ? baseMatches.filter((m) => m.timestamp >= Date.now() - 3 * 3600 * 1000)
      : baseMatches.filter((m) => formatDayKey(m.timestamp) === activeSlot.key));

  const grouped = groupMatchesByCompetition(visibleMatches);

  container.innerHTML = `
    <div class="matches-head">
      <div class="stack-sm">
        <h1 class="page-title">${escapeHtml(onlyLive ? 'Ao vivo' : activeSlot.label)}</h1>
        <span class="meta-text">${escapeHtml(formatFullDatePt(activeSlot.date))}</span>
      </div>
      <div class="row-gap-8">
        <button type="button" class="chip chip-live ${onlyLive ? 'is-active' : ''}" data-m-act="toggle-live"><span class="live-dot"></span><span>Ao vivo (${liveCount})</span></button>
        <button type="button" class="btn btn-secondary btn-sm" data-m-act="refresh">Atualizar</button>
        <button type="button" class="btn btn-primary btn-sm" data-m-act="wizard">Gerir equipas e ligas</button>
      </div>
    </div>

    <div class="day-tabs">
      ${slots.map((s) => `<button type="button" class="chip ${!onlyLive && selectedDaySlot === s.id ? 'is-active' : ''}" data-m-day="${s.id}">${escapeHtml(s.label)}</button>`).join('')}
      <button type="button" class="chip ${onlyMyTeams ? 'is-active' : ''}" data-m-act="toggle-my-teams">As minhas equipas</button>
    </div>

    <div class="stack-sm">
      ${grouped.length ? grouped.map((dayGroup) => `
        ${activeSlot.key === 'upcoming' ? `<div class="day-divider">${escapeHtml(formatShortDatePt(new Date(`${dayGroup.dayKey}T12:00:00`)))}</div>` : ''}
        ${dayGroup.competitions.map((comp) => {
          const collapseKey = `${dayGroup.dayKey}::${comp.competitionId}`;
          const isCollapsed = collapsedCompetitions.has(collapseKey);
          return `
            <section class="comp-card ${isCollapsed ? 'is-collapsed' : ''}">
              <button type="button" class="comp-head" data-comp-toggle="${escapeHtml(collapseKey)}" aria-expanded="${!isCollapsed}">
                <span class="comp-head-left">
                  ${comp.competitionLogo ? `<img class="comp-logo" src="${escapeHtml(comp.competitionLogo)}" alt="" data-img-fallback="remove">` : ''}
                  <span class="comp-name">${escapeHtml(comp.competitionName)}</span>
                  <span class="badge-muted">${comp.matches.length}</span>
                </span>
                <span class="comp-chevron" aria-hidden="true">▾</span>
              </button>
              <div class="comp-body">${comp.matches.map((m) => renderMatchRow(m)).join('')}</div>
            </section>
          `;
        }).join('')}
      `).join('') : '<div class="card"><p class="muted">Sem jogos encontrados para este filtro.</p></div>'}
    </div>
  `;

  container.onclick = (ev) => {
    const dayId = ev.target.closest('[data-m-day]')?.dataset.mDay;
    if (dayId) { onlyLive = false; selectedDaySlot = dayId; renderMatchesTab(container, { onRefreshMatches }); return; }
    const act = ev.target.closest('[data-m-act]')?.dataset.mAct;
    if (act === 'toggle-live') { onlyLive = !onlyLive; renderMatchesTab(container, { onRefreshMatches }); return; }
    if (act === 'toggle-my-teams') { onlyMyTeams = !onlyMyTeams; renderMatchesTab(container, { onRefreshMatches }); return; }
    if (act === 'refresh' && onRefreshMatches) { onRefreshMatches(true); return; }
    if (act === 'wizard') { openSportsWizard(() => onRefreshMatches && onRefreshMatches(true)); return; }
    const toggleKey = ev.target.closest('[data-comp-toggle]')?.dataset.compToggle;
    if (toggleKey) {
      if (collapsedCompetitions.has(toggleKey)) collapsedCompetitions.delete(toggleKey); else collapsedCompetitions.add(toggleKey);
      renderMatchesTab(container, { onRefreshMatches });
      return;
    }
    const playMatchId = ev.target.closest('[data-match-play]')?.dataset.matchPlay;
    if (playMatchId) { const m = state.matches.find((item) => item.id === playMatchId); if (m) launchDirectChannel(m); return; }
    const openMatchId = ev.target.closest('[data-match-open]')?.dataset.matchOpen;
    if (openMatchId) { const m = state.matches.find((item) => item.id === openMatchId); if (m) openMatchDetail(m); }
  };
}

function renderMatchRow(m) {
  const matched = matchChannelsForFixture(m, state.channels, state.epgMap);
  const centerTop = m.live || m.finished ? `${m.home.score} - ${m.away.score}` : formatTime(m.timestamp);
  const centerSub = m.live ? (m.clock || m.statusShort) : (matched[0]?.name || m.statusShort);
  return `
    <div class="match-row">
      <button type="button" class="match-row-main" data-match-open="${escapeHtml(m.id)}" data-focusable="true">
        <span class="team-side team-side-home">
          ${m.home.redCards > 0 ? '<span class="red-card-pip"></span>' : ''}
          <span class="team-name">${escapeHtml(m.home.shortName)}</span>
          ${m.home.logo ? `<img class="team-crest" src="${escapeHtml(m.home.logo)}" alt="" data-img-fallback="remove">` : ''}
        </span>
        <span class="match-center">
          <span class="match-score ${m.live ? 'is-live' : ''}">${escapeHtml(centerTop)}</span>
          <span class="match-meta">${escapeHtml(centerSub)}</span>
        </span>
        <span class="team-side team-side-away">
          ${m.away.logo ? `<img class="team-crest" src="${escapeHtml(m.away.logo)}" alt="" data-img-fallback="remove">` : ''}
          <span class="team-name">${escapeHtml(m.away.shortName)}</span>
          ${m.away.redCards > 0 ? '<span class="red-card-pip"></span>' : ''}
        </span>
      </button>
      <button type="button" class="play-circle-btn" data-match-play="${escapeHtml(m.id)}" aria-label="Abrir canal do jogo">▶</button>
    </div>
  `;
}

function launchDirectChannel(match) {
  const candidates = matchChannelsForFixture(match, state.channels, state.epgMap);
  if (!candidates.length) { showToast('Sem canal IPTV encontrado para este jogo.'); return; }
  if (candidates.length === 1) { playChannelOrStream(candidates[0]); return; }
  showMatchChannelModal(`${match.home.shortName} vs ${match.away.shortName}`, candidates, (ch) => playChannelOrStream(ch));
}

export function closeSportsWizard() {
  const el = document.getElementById('ws-sports-wizard');
  if (!el) return;
  el.classList.add('hidden');
  el.innerHTML = '';
  clearFocusTrap();
}

export function openSportsWizard(onSaved) {
  const el = document.getElementById('ws-sports-wizard');
  if (!el) return;
  const prefs = getSportsPrefs();
  const draft = { step: 1, clubs: new Set(prefs.clubs || []), competitions: new Set(prefs.competitions || DEFAULT_COMPETITION_IDS), customTopics: [...(prefs.customTopics || [])] };

  const render = () => {
    if (draft.step === 1) {
      el.innerHTML = `
        <div class="onb-shell">
          <div class="row-between">
            <button type="button" class="btn btn-ghost btn-sm" data-wiz-act="close">Fechar</button>
            <button type="button" class="btn btn-ghost btn-sm" data-wiz-act="other-modal">Outras modalidades</button>
          </div>
          <h2 class="page-title">O Meu Futebol · Clubes</h2>
          <div class="onb-grid">
            ${FEATURED_CLUBS.map((c) => `<button type="button" class="pick-card ${draft.clubs.has(c.id) ? 'is-selected' : ''}" data-wiz-club="${c.id}"><img class="pick-logo" src="${escapeHtml(c.logo)}" alt="" data-img-fallback="remove"><span class="pick-meta"><span class="pick-name">${escapeHtml(c.name)}</span><span class="pick-sub">${escapeHtml(c.country)}</span></span><span class="pick-check"></span></button>`).join('')}
          </div>
          <div class="onb-footer"><button type="button" class="btn btn-primary" data-wiz-act="to-step-2">Competições (${draft.clubs.size})</button></div>
        </div>
      `;
    } else {
      el.innerHTML = `
        <div class="onb-shell">
          <div class="row-between">
            <button type="button" class="btn btn-ghost btn-sm" data-wiz-act="to-step-1">&lt; Clubes</button>
            <div class="row-gap-8">
              <button type="button" class="btn btn-secondary btn-sm" data-wiz-act="preset-main">Principais</button>
              <button type="button" class="btn btn-ghost btn-sm" data-wiz-act="other-modal">Outras modalidades</button>
            </div>
          </div>
          <h2 class="page-title">O Meu Futebol · Competições</h2>
          <div class="onb-grid">
            ${COMPETITIONS.map((c) => `<button type="button" class="pick-card ${draft.competitions.has(c.id) ? 'is-selected' : ''}" data-wiz-comp="${c.id}"><img class="pick-logo" src="${escapeHtml(c.logo)}" alt="" data-img-fallback="remove"><span class="pick-meta"><span class="pick-name">${escapeHtml(c.name)}</span><span class="pick-sub">${escapeHtml(c.country)}</span></span><span class="pick-check"></span></button>`).join('')}
          </div>
          <div class="onb-footer"><button type="button" class="btn btn-primary" data-wiz-act="save">Guardar (${draft.competitions.size})</button></div>
        </div>
      `;
    }
  };

  el.onclick = async (ev) => {
    const cid = ev.target.closest('[data-wiz-club]')?.dataset.wizClub;
    if (cid) { if (draft.clubs.has(cid)) draft.clubs.delete(cid); else draft.clubs.add(cid); render(); return; }
    const compId = ev.target.closest('[data-wiz-comp]')?.dataset.wizComp;
    if (compId) { if (draft.competitions.has(compId)) draft.competitions.delete(compId); else draft.competitions.add(compId); render(); return; }
    const act = ev.target.closest('[data-wiz-act]')?.dataset.wizAct;
    if (act === 'close') closeSportsWizard();
    else if (act === 'to-step-2') { draft.step = 2; render(); }
    else if (act === 'to-step-1') { draft.step = 1; render(); }
    else if (act === 'preset-main') { draft.competitions = new Set(DEFAULT_COMPETITION_IDS); render(); }
    else if (act === 'other-modal') openOtherSportsModal(draft, () => render());
    else if (act === 'save') {
      if (state.activeProfile) {
        state.activeProfile.preferences = state.activeProfile.preferences || {};
        state.activeProfile.preferences.sports = { version: 2, clubs: Array.from(draft.clubs), competitions: Array.from(draft.competitions), customTopics: draft.customTopics };
        await saveProfile(state.activeProfile);
      }
      closeSportsWizard();
      showToast('Preferências desportivas guardadas.');
      if (onSaved) onSaved();
    }
  };

  el.classList.remove('hidden');
  render();
  setFocusTrap(el);
}

function openOtherSportsModal(draft, onDone) {
  const modal = document.getElementById('sports-modal');
  if (!modal) return;
  let filter = '';

  const renderModal = () => {
    const norm = normalizeText(filter);
    const comps = COMPETITIONS.filter((c) => !norm || normalizeText(c.name).includes(norm));
    const clubs = FEATURED_CLUBS.filter((c) => !norm || normalizeText(c.name).includes(norm)).slice(0, 16);
    modal.innerHTML = `
      <div class="modal-card">
        <div class="row-between"><h3 class="modal-title">Outras modalidades e filtros</h3><button type="button" class="btn btn-secondary btn-sm" data-sm-act="preset">Principais</button></div>
        <input id="sm-filter" class="input-field" type="search" placeholder="Filtrar ligas ou equipas..." value="${escapeHtml(filter)}">
        <div class="search-chips">${comps.map((c) => `<button type="button" class="chip ${draft.competitions.has(c.id) ? 'is-active' : ''}" data-sm-comp="${c.id}">${escapeHtml(c.name)}</button>`).join('')}</div>
        <div class="search-chips">${clubs.map((c) => `<button type="button" class="chip ${draft.clubs.has(c.id) ? 'is-active' : ''}" data-sm-club="${c.id}">${escapeHtml(c.name)}</button>`).join('')}</div>
        <div class="row-gap-8"><input id="sm-custom-input" class="input-field" type="text" placeholder="Adicionar equipa ou modalidade (ex.: Formula 1, MotoGP)"><button type="button" class="btn btn-secondary" data-sm-act="add-custom">Adicionar</button></div>
        <div class="search-chips">${draft.customTopics.map((t, idx) => `<button type="button" class="chip is-active" data-sm-del-topic="${idx}">${escapeHtml(t)} ×</button>`).join('')}</div>
        <div class="row-between"><button type="button" class="btn btn-secondary" data-sm-act="close">Fechar</button><button type="button" class="btn btn-primary" data-sm-act="save">Guardar</button></div>
      </div>
    `;
    modal.querySelector('#sm-filter')?.addEventListener('input', (e) => {
      filter = e.target.value;
      renderModal();
      const inp = modal.querySelector('#sm-filter');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
  };

  const close = () => { modal.classList.add('hidden'); modal.innerHTML = ''; if (onDone) onDone(); };
  modal.onclick = (ev) => {
    const cid = ev.target.closest('[data-sm-comp]')?.dataset.smComp;
    if (cid) { if (draft.competitions.has(cid)) draft.competitions.delete(cid); else draft.competitions.add(cid); renderModal(); return; }
    const clid = ev.target.closest('[data-sm-club]')?.dataset.smClub;
    if (clid) { if (draft.clubs.has(clid)) draft.clubs.delete(clid); else draft.clubs.add(clid); renderModal(); return; }
    const delIdx = ev.target.closest('[data-sm-del-topic]')?.dataset.smDelTopic;
    if (delIdx !== undefined) { draft.customTopics.splice(Number(delIdx), 1); renderModal(); return; }
    const act = ev.target.closest('[data-sm-act]')?.dataset.smAct;
    if (act === 'preset') { draft.competitions = new Set(DEFAULT_COMPETITION_IDS); renderModal(); }
    else if (act === 'add-custom') {
      const val = modal.querySelector('#sm-custom-input')?.value.trim();
      if (val && !draft.customTopics.includes(val)) { draft.customTopics.push(val); renderModal(); }
    } else if (act === 'close' || act === 'save') close();
  };
  modal.classList.remove('hidden');
  renderModal();
}
