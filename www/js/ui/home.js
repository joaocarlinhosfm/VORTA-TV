import { getCurrentAndNextProgram } from '../services/iptv-client.js';
import { matchChannelsForFixture } from '../services/sports-matcher.js';
import { FALLBACK_STADIUM_BG, getStadiumImageForTeam } from '../services/sports-stadiums.js';
import { escapeHtml, formatTime, isAdultCategory, normalizeText } from '../core/utils.js';
import { state, showMatchChannelModal, showToast } from './ui-state.js';
import { playChannelOrStream } from './player-overlay.js';

let activeHeroIndex = 0;
let refreshInterval = null;

function selectHeroMatches() {
  const now = Date.now();
  const h48 = now + 48 * 3600 * 1000;
  const d10 = now + 10 * 24 * 3600 * 1000;
  let pool = state.matches.filter((m) => m.live || (m.timestamp >= now - 2 * 3600 * 1000 && m.timestamp <= h48));
  if (!pool.length) pool = state.matches.filter((m) => !m.finished && m.timestamp <= d10);
  return pool.slice(0, 6);
}

function getCuratedCategoryRails() {
  const regionKeywords = [
    { label: 'Portugal em Destaque', re: /\b(pt|portugal|desporto|sport|nacional)\b/i },
    { label: 'Brasil', re: /\b(br|brasil|brazil)\b/i },
    { label: 'Reino Unido', re: /\b(uk|united kingdom|sky|tnt)\b/i },
    { label: 'Espanha', re: /\b(es|espana|spain|movistar|dazn es)\b/i }
  ];
  const rails = [];
  for (const r of regionKeywords) {
    const matchedCats = state.categories.filter((c) => !isAdultCategory(c.name) && r.re.test(normalizeText(c.name)));
    const catIds = new Set(matchedCats.map((c) => c.id));
    const list = state.channels.filter((ch) => catIds.has(ch.categoryId)).slice(0, 14);
    if (list.length) rails.push({ title: r.label, categoryId: matchedCats[0].id, channels: list });
  }
  return rails;
}

function renderChannelTile(ch) {
  const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
  return `
    <button type="button" class="channel-tile" data-home-play-ch="${escapeHtml(ch.id)}" data-focusable="true">
      <span class="row-between">
        <span class="badge-live">AO VIVO</span>
        <span class="meta-text">${escapeHtml(ch.num || '')}</span>
      </span>
      <span class="channel-tile-center">
        ${ch.logo ? `<img class="channel-logo" src="${escapeHtml(ch.logo)}" alt="" data-img-fallback="next">` : ''}
        <span class="truncate">${escapeHtml(ch.name)}</span>
      </span>
      <span class="channel-epg">${escapeHtml(epg.current?.title || ch.categoryName || 'Emissão em direto')}</span>
      <span class="tile-bar"><span class="tile-bar-fill" style="transform: scaleX(${epg.progress || 0})"></span></span>
    </button>
  `;
}

export function renderHomeTab(container, callbacks) {
  const { onOpenMatches, onOpenMatchDetail, onOpenChannelsCategory, onToggleFavorite } = callbacks;
  const heroMatches = selectHeroMatches();
  if (activeHeroIndex >= heroMatches.length) activeHeroIndex = 0;

  const todayMatches = state.matches.slice(0, 12);
  const recentChannels = state.recentChannelIds.map((id) => state.channels.find((c) => c.id === id)).filter(Boolean);
  const continueChannels = recentChannels.length ? recentChannels.slice(0, 14) : state.channels.slice(0, 14);
  const favoriteChannels = state.channels.filter((c) => state.favorites.has(c.id)).slice(0, 14);
  const curatedRails = getCuratedCategoryRails();

  const heroHtml = heroMatches.length
    ? `
      <div class="hero-wrap">
        <div id="home-hero-carousel" class="hero-carousel">
          ${heroMatches.map((m, idx) => {
            const matchedCh = matchChannelsForFixture(m, state.channels, state.epgMap);
            const chLabel = matchedCh[0]?.name || 'Canal IPTV';
            const isFav = state.favorites.has(matchedCh[0]?.id);
            const statusText = m.live ? `Em direto · ${m.competitionName}` : `${formatTime(m.timestamp)} · ${m.competitionName}`;
            const headline = m.live || m.finished
              ? `${m.home.shortName} ${m.home.score} - ${m.away.score} ${m.away.shortName}`
              : `${m.home.shortName} vs ${m.away.shortName}`;
            const sub = `${m.live ? (m.clock || m.statusShort) : formatTime(m.timestamp)} · ${chLabel}`;

            return `
              <article class="hero-card" data-hero-idx="${idx}" data-hero-match-id="${escapeHtml(m.id)}">
                <img class="hero-bg-img" src="${FALLBACK_STADIUM_BG}" alt="" data-stadium-team="${escapeHtml(m.home.name)}" data-img-fallback="stadium">
                <svg class="hero-arcs" viewBox="0 0 800 320" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M-40 300 Q 400 80 840 300" fill="none" stroke="#c8ff32" stroke-width="1.5"/>
                  <path d="M40 320 Q 400 130 760 320" fill="none" stroke="#f5f7fa" stroke-width="1"/>
                </svg>
                <div class="hero-vignette"></div>
                <div class="hero-content">
                  <div class="hero-crests">
                    ${m.home.logo ? `<img class="hero-crest" src="${escapeHtml(m.home.logo)}" alt="" data-img-fallback="remove">` : ''}
                    ${m.away.logo ? `<img class="hero-crest hero-crest-away" src="${escapeHtml(m.away.logo)}" alt="" data-img-fallback="remove">` : ''}
                  </div>
                  <div class="hero-status ${m.live ? 'is-live' : ''}">
                    ${m.live ? '<span class="live-dot"></span>' : ''}
                    <span>${escapeHtml(statusText)}</span>
                  </div>
                  <h2 class="hero-title" data-hero-headline="${escapeHtml(m.id)}">${escapeHtml(headline)}</h2>
                  <p class="hero-sub">${escapeHtml(sub)}</p>
                  <div class="hero-actions">
                    <button type="button" class="btn btn-primary" data-hero-watch="${escapeHtml(m.id)}" data-focusable="true">
                      ${m.live ? 'Ver agora' : 'Abrir canal'}
                    </button>
                    <button type="button" class="btn btn-secondary" data-hero-detail="${escapeHtml(m.id)}" data-focusable="true">
                      Centro de jogo
                    </button>
                    <button type="button" class="icon-btn icon-btn-lg ${isFav ? 'is-fav' : ''}" data-hero-fav="${escapeHtml(matchedCh[0]?.id || '')}" aria-label="Favorito" aria-pressed="${isFav ? 'true' : 'false'}" data-focusable="true">★</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
        ${heroMatches.length > 1 ? `
          <div class="hero-dots" id="home-hero-dots">
            ${heroMatches.map((_, idx) => `<button type="button" class="hero-dot ${idx === activeHeroIndex ? 'is-active' : ''}" data-hero-dot="${idx}" aria-label="Destaque ${idx + 1}"></button>`).join('')}
          </div>
          <div class="hero-tv-arrows">
            <button type="button" class="icon-btn" data-hero-step="-1" aria-label="Destaque anterior">←</button>
            <button type="button" class="icon-btn" data-hero-step="1" aria-label="Próximo destaque">→</button>
          </div>
        ` : ''}
      </div>
    `
    : renderFallbackChannelHero(continueChannels[0]);

  container.innerHTML = `
    ${heroHtml}
    ${todayMatches.length ? `
      <section class="rail-section">
        <div class="section-head">
          <h2 class="section-title">Jogos Hoje</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-home-act="all-matches">Ver todos</button>
        </div>
        <div class="h-rail" id="home-today-pills">
          ${todayMatches.map((m) => {
            const isFocus = heroMatches[activeHeroIndex]?.id === m.id;
            const mid = m.live || m.finished ? `${m.home.score}-${m.away.score}` : formatTime(m.timestamp);
            return `
              <button type="button" class="match-pill ${isFocus ? 'is-focus' : ''}" data-pill-match="${escapeHtml(m.id)}" data-focusable="true">
                ${m.home.logo ? `<img class="pill-crest" src="${escapeHtml(m.home.logo)}" alt="" data-img-fallback="remove">` : '<span>●</span>'}
                <span class="pill-score ${m.live ? 'is-live' : ''}" data-pill-score="${escapeHtml(m.id)}">${escapeHtml(mid)}</span>
                ${m.away.logo ? `<img class="pill-crest" src="${escapeHtml(m.away.logo)}" alt="" data-img-fallback="remove">` : '<span>●</span>'}
              </button>
            `;
          }).join('')}
        </div>
      </section>
    ` : ''}

    <section class="rail-section">
      <div class="section-head">
        <h2 class="section-title">${recentChannels.length ? 'Continuar a Ver' : 'Canais em Destaque'}</h2>
        <button type="button" class="btn btn-ghost btn-sm" data-home-open-cat="all">Ver todos</button>
      </div>
      <div class="h-rail">${continueChannels.map(renderChannelTile).join('')}</div>
    </section>

    ${favoriteChannels.length ? `
      <section class="rail-section">
        <div class="section-head">
          <h2 class="section-title">Favoritos</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-home-open-cat="favorites">Ver todos</button>
        </div>
        <div class="h-rail">${favoriteChannels.map(renderChannelTile).join('')}</div>
      </section>
    ` : ''}

    ${curatedRails.map((rail) => `
      <section class="rail-section">
        <div class="section-head">
          <h2 class="section-title">${escapeHtml(rail.title)}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-home-open-cat="${escapeHtml(rail.categoryId)}">Ver todos</button>
        </div>
        <div class="h-rail">${rail.channels.map(renderChannelTile).join('')}</div>
      </section>
    `).join('')}
  `;

  container.querySelectorAll('[data-stadium-team]').forEach((imgEl) => {
    getStadiumImageForTeam(imgEl.dataset.stadiumTeam).then((url) => {
      if (url && document.contains(imgEl)) imgEl.src = url;
    });
  });

  const carousel = container.querySelector('#home-hero-carousel');
  if (carousel) {
    carousel.addEventListener('scroll', () => {
      const idx = Math.round(carousel.scrollLeft / Math.max(1, carousel.clientWidth));
      activeHeroIndex = Math.max(0, Math.min(heroMatches.length - 1, idx));
      container.querySelectorAll('[data-hero-dot]').forEach((d) => {
        d.classList.toggle('is-active', Number(d.dataset.heroDot) === activeHeroIndex);
      });
      const focusId = heroMatches[activeHeroIndex]?.id;
      container.querySelectorAll('[data-pill-match]').forEach((p) => {
        p.classList.toggle('is-focus', p.dataset.pillMatch === focusId);
      });
    }, { passive: true });
  }

  container.onclick = (ev) => {
    const stepBtn = ev.target.closest('[data-hero-step]');
    if (stepBtn && carousel) {
      activeHeroIndex = (activeHeroIndex + Number(stepBtn.dataset.heroStep) + heroMatches.length) % heroMatches.length;
      carousel.scrollTo({ left: activeHeroIndex * carousel.clientWidth, behavior: 'smooth' });
      return;
    }
    const dotBtn = ev.target.closest('[data-hero-dot]');
    if (dotBtn && carousel) {
      activeHeroIndex = Number(dotBtn.dataset.heroDot);
      carousel.scrollTo({ left: activeHeroIndex * carousel.clientWidth, behavior: 'smooth' });
      return;
    }
    const watchId = ev.target.closest('[data-hero-watch]')?.dataset.heroWatch;
    if (watchId) {
      const match = state.matches.find((m) => m.id === watchId);
      if (match) launchMatchChannel(match);
      return;
    }
    const detailId = ev.target.closest('[data-hero-detail]')?.dataset.heroDetail;
    if (detailId) {
      const match = state.matches.find((m) => m.id === detailId);
      if (match && onOpenMatchDetail) onOpenMatchDetail(match);
      return;
    }
    const favChId = ev.target.closest('[data-hero-fav]')?.dataset.heroFav;
    if (favChId && onToggleFavorite) {
      onToggleFavorite(favChId);
      renderHomeTab(container, callbacks);
      return;
    }
    const pillId = ev.target.closest('[data-pill-match]')?.dataset.pillMatch;
    if (pillId) {
      const match = state.matches.find((m) => m.id === pillId);
      if (!match) return;
      if (match.live) launchMatchChannel(match);
      else if (onOpenMatchDetail) onOpenMatchDetail(match);
      return;
    }
    const chId = ev.target.closest('[data-home-play-ch]')?.dataset.homePlayCh;
    if (chId) {
      const ch = state.channels.find((c) => c.id === chId);
      if (ch) playChannelOrStream(ch);
      return;
    }
    if (ev.target.closest('[data-home-act="all-matches"]') && onOpenMatches) { onOpenMatches(); return; }
    const catId = ev.target.closest('[data-home-open-cat]')?.dataset.homeOpenCat;
    if (catId && onOpenChannelsCategory) onOpenChannelsCategory(catId);
  };

  startInPlaceScoreUpdater(container);
}

function renderFallbackChannelHero(ch) {
  if (!ch) {
    return `
      <div class="hero-wrap">
        <div class="card-xl stack-sm">
          <h2 class="page-title">Bem-vindo à VORTA TV</h2>
          <p class="muted">A tua grelha de canais, futebol em direto e cinema num só ecrã.</p>
        </div>
      </div>
    `;
  }
  const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
  return `
    <div class="hero-wrap">
      <article class="hero-card">
        <img class="hero-bg-img" src="${FALLBACK_STADIUM_BG}" alt="">
        <div class="hero-vignette"></div>
        <div class="hero-content">
          <span class="badge-live">AO VIVO</span>
          <h2 class="hero-title">${escapeHtml(ch.name)}</h2>
          <p class="hero-sub">${escapeHtml(epg.current?.title || 'Último canal visto')}</p>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary" data-home-play-ch="${escapeHtml(ch.id)}">Ver agora</button>
          </div>
        </div>
      </article>
    </div>
  `;
}

function launchMatchChannel(match) {
  const candidates = matchChannelsForFixture(match, state.channels, state.epgMap);
  if (!candidates.length) { showToast('Nenhum canal IPTV associado a este jogo.'); return; }
  if (candidates.length === 1) { playChannelOrStream(candidates[0]); return; }
  showMatchChannelModal(`${match.home.shortName} vs ${match.away.shortName}`, candidates, (ch) => playChannelOrStream(ch));
}

function startInPlaceScoreUpdater(container) {
  if (refreshInterval) clearInterval(refreshInterval);
  refreshInterval = setInterval(() => {
    if (state.activeTab !== 'home') return;
    for (const m of state.matches) {
      const head = container.querySelector(`[data-hero-headline="${CSS.escape(m.id)}"]`);
      if (head && (m.live || m.finished)) head.textContent = `${m.home.shortName} ${m.home.score} - ${m.away.score} ${m.away.shortName}`;
      const pill = container.querySelector(`[data-pill-score="${CSS.escape(m.id)}"]`);
      if (pill && (m.live || m.finished)) pill.textContent = `${m.home.score}-${m.away.score}`;
    }
  }, 60000);
}
