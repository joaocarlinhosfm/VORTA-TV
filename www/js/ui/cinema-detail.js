import { fetchCinemaDetail, fetchPortugueseSubtitles, fetchRealDebridStreams, fetchSeasonEpisodes } from '../services/cinema-service.js';
import { getCinemaState, setCinemaState } from '../core/db.js';
import { NativeBridge } from '../core/bridge.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { escapeHtml } from '../core/utils.js';
import { state, showToast } from './ui-state.js';
import { playChannelOrStream } from './player-overlay.js';

let currentFilter = 'all';
let selectedSeason = 1;
let selectedEpisode = 1;

export function closeCinemaDetail() {
  const el = document.getElementById('ws-cinema-detail');
  if (!el) return;
  el.classList.add('hidden');
  el.innerHTML = '';
  clearFocusTrap();
}

export async function openCinemaDetail(item, onListMutated) {
  const el = document.getElementById('ws-cinema-detail');
  if (!el || !state.activeProfile?.tmdbToken) return;
  currentFilter = 'all';
  selectedSeason = 1;
  selectedEpisode = 1;

  el.classList.remove('hidden');
  el.innerHTML = '<div class="detail-shell"><button type="button" class="btn btn-ghost btn-sm" data-cd-act="back">&lt; Voltar</button><div class="card-xl row-gap-12"><span class="spinner"></span><span>A carregar detalhes...</span></div></div>';
  setFocusTrap(el);

  try {
    const detail = await fetchCinemaDetail(state.activeProfile.tmdbToken, item.mediaType, item.id);
    const myList = (await getCinemaState('my_list', [])) || [];
    let episodes = [];
    if (detail.mediaType === 'tv' && detail.seasons.length) {
      selectedSeason = detail.seasons[0].season_number;
      episodes = await fetchSeasonEpisodes(state.activeProfile.tmdbToken, detail.id, selectedSeason).catch(() => []);
      selectedEpisode = episodes[0]?.episodeNumber || 1;
    }

    const loadStreams = async () => fetchRealDebridStreams(
      state.activeProfile.rdAddons || [],
      detail.mediaType,
      detail.imdbId,
      detail.mediaType === 'tv' ? selectedSeason : null,
      detail.mediaType === 'tv' ? selectedEpisode : null
    );
    let streams = await loadStreams();

    const render = () => {
      const inList = myList.some((x) => x.id === detail.id && x.mediaType === detail.mediaType);
      const filteredStreams = streams.filter((s) => {
        if (currentFilter === '4k') return s.quality === '4K';
        if (currentFilter === '1080p') return s.quality === '1080p';
        if (currentFilter === 'pt') return s.hasPt;
        return true;
      });
      el.innerHTML = `
        <div class="detail-shell">
          <div class="row-between"><button type="button" class="btn btn-ghost btn-sm" data-cd-act="back">&lt; Voltar</button><span class="meta-text">${detail.mediaType === 'tv' ? 'Série' : 'Filme'}</span></div>
          <div class="cinema-detail-head">
            ${detail.backdrop ? `<img class="vod-hero-bg" src="${escapeHtml(detail.backdrop)}" alt="" data-img-fallback="remove">` : ''}
            <div class="hero-vignette"></div>
            <div class="cinema-detail-grid">
              <img class="cinema-detail-poster" src="${escapeHtml(detail.poster || 'assets/cinema-placeholder.webp')}" alt="" data-img-fallback="remove">
              <div class="stack-sm" style="flex:1;min-width:220px;">
                <h1 class="page-title">${escapeHtml(detail.title)}</h1>
                <span class="meta-text">${escapeHtml([detail.year, `★ ${detail.rating}`, detail.runtime, detail.genres.join(', ')].filter(Boolean).join(' · '))}</span>
                <p class="muted">${escapeHtml(detail.overview || 'Sem sinopse disponível.')}</p>
                <div class="row-gap-8">
                  <button type="button" class="btn btn-primary" data-cd-act="play-best">Ver melhor fonte</button>
                  <button type="button" class="btn btn-secondary" data-cd-act="toggle-list" aria-pressed="${inList}">${inList ? 'Na Minha Lista' : 'A Minha Lista'}</button>
                  ${detail.trailerUrl ? '<button type="button" class="btn btn-secondary" data-cd-act="trailer">Trailer</button>' : ''}
                </div>
              </div>
            </div>
          </div>
          ${detail.mediaType === 'tv' && detail.seasons.length ? `
            <div class="stack-sm">
              <div class="tabs-strip">${detail.seasons.map((s) => `<button type="button" class="chip ${selectedSeason === s.season_number ? 'is-active' : ''}" data-cd-season="${s.season_number}">Temporada ${s.season_number}</button>`).join('')}</div>
              <div class="episodes-grid">${episodes.map((ep) => `<button type="button" class="episode-card ${selectedEpisode === ep.episodeNumber ? 'is-active' : ''}" data-cd-ep="${ep.episodeNumber}"><span class="meta-text">T${selectedSeason}:E${ep.episodeNumber}</span><span class="truncate">${escapeHtml(ep.name)}</span></button>`).join('')}</div>
            </div>
          ` : ''}
          <div class="card stack-md">
            <div class="row-between">
              <h3 class="section-title">Fontes Real-Debrid (RD+)</h3>
              <div class="segmented">
                <button type="button" class="seg-btn ${currentFilter === 'all' ? 'is-active' : ''}" data-rd-filter="all">Todas</button>
                <button type="button" class="seg-btn ${currentFilter === '4k' ? 'is-active' : ''}" data-rd-filter="4k">4K</button>
                <button type="button" class="seg-btn ${currentFilter === '1080p' ? 'is-active' : ''}" data-rd-filter="1080p">1080p</button>
                <button type="button" class="seg-btn ${currentFilter === 'pt' ? 'is-active' : ''}" data-rd-filter="pt">PT</button>
              </div>
            </div>
            <div class="stack-sm">
              ${filteredStreams.length ? filteredStreams.map((s, idx) => `<button type="button" class="stream-card" data-rd-play="${idx}"><span class="stack-sm" style="min-width:0;flex:1;"><span class="truncate">${escapeHtml(s.fileName)}</span><span class="meta-text">${escapeHtml([s.quality, s.hdr, s.audio, s.size, s.hasPt ? 'PT' : ''].filter(Boolean).join(' · '))}</span></span><span class="${s.cached ? 'badge-accent' : 'badge-muted'}">${s.cached ? 'RD+' : 'RD'}</span></button>`).join('') : '<p class="muted">Sem fontes Real-Debrid disponíveis para este filtro.</p>'}
            </div>
          </div>
        </div>
      `;

      el.onclick = async (ev) => {
        const act = ev.target.closest('[data-cd-act]')?.dataset.cdAct;
        if (act === 'back') { closeCinemaDetail(); return; }
        if (act === 'trailer' && detail.trailerUrl) { NativeBridge.openExternal(detail.trailerUrl).catch(() => {}); return; }
        if (act === 'toggle-list') {
          const idx = myList.findIndex((x) => x.id === detail.id && x.mediaType === detail.mediaType);
          if (idx >= 0) myList.splice(idx, 1); else myList.unshift(item);
          await setCinemaState('my_list', myList);
          if (onListMutated) onListMutated();
          render();
          return;
        }
        if (act === 'play-best') {
          const best = filteredStreams[0] || streams[0];
          if (!best) { showToast('Sem fonte disponível.'); return; }
          await launchVodStream(detail, best);
          return;
        }
        const f = ev.target.closest('[data-rd-filter]')?.dataset.rdFilter;
        if (f) { currentFilter = f; render(); return; }
        const sNum = ev.target.closest('[data-cd-season]')?.dataset.cdSeason;
        if (sNum) {
          selectedSeason = Number(sNum);
          episodes = await fetchSeasonEpisodes(state.activeProfile.tmdbToken, detail.id, selectedSeason).catch(() => []);
          selectedEpisode = episodes[0]?.episodeNumber || 1;
          streams = await loadStreams();
          render();
          return;
        }
        const eNum = ev.target.closest('[data-cd-ep]')?.dataset.cdEp;
        if (eNum) { selectedEpisode = Number(eNum); streams = await loadStreams(); render(); return; }
        const playIdx = ev.target.closest('[data-rd-play]')?.dataset.rdPlay;
        if (playIdx !== undefined) { const chosen = filteredStreams[Number(playIdx)]; if (chosen) await launchVodStream(detail, chosen); }
      };
    };
    render();
  } catch (err) {
    showToast(err.message || 'Erro ao carregar detalhe Cinema.');
    closeCinemaDetail();
  }
}

async function launchVodStream(detail, stream) {
  const subs = await fetchPortugueseSubtitles(detail.mediaType, detail.imdbId, detail.mediaType === 'tv' ? selectedSeason : null, detail.mediaType === 'tv' ? selectedEpisode : null);
  const subtitleUrl = subs[0]?.url || '';
  const cw = (await getCinemaState('continue_watching', [])) || [];
  const label = detail.mediaType === 'tv' ? `T${selectedSeason}:E${selectedEpisode}` : '';
  await setCinemaState('continue_watching', [
    { id: detail.id, mediaType: detail.mediaType, title: detail.title, poster: detail.poster, rating: detail.rating, epLabel: label, progress: 0.15 },
    ...cw.filter((x) => !(x.id === detail.id && x.mediaType === detail.mediaType))
  ].slice(0, 15));
  await playChannelOrStream({ id: `vod_${detail.id}`, title: label ? `${detail.title} (${label})` : detail.title, url: stream.url }, { isVod: true, subtitleUrl });
}
