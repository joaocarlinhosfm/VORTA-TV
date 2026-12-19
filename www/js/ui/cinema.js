import { fetchCinemaCatalog, searchCinemaTmdb } from '../services/cinema-service.js';
import { getCinemaState, setCinemaState } from '../core/db.js';
import { debounce, escapeHtml } from '../core/utils.js';
import { state } from './ui-state.js';
import { openCinemaDetail } from './cinema-detail.js';

let cinemaFilter = 'all';
let searchQuery = '';
let cachedCatalog = null;

function renderPosterCard(item) {
  return `
    <button type="button" class="poster-card" data-cinema-open="${item.mediaType}:${item.id}" data-focusable="true">
      <span class="poster-img-wrap">
        <img class="poster-img" src="${escapeHtml(item.poster || 'assets/cinema-placeholder.webp')}" alt="" data-img-fallback="remove">
        <span class="poster-rating">★ ${escapeHtml(item.rating || '—')}</span>
        <span class="poster-type">${item.epLabel ? escapeHtml(item.epLabel) : (item.mediaType === 'tv' ? 'SÉRIE' : 'FILME')}</span>
        ${item.progress ? `<span class="tile-bar"><span class="tile-bar-fill" style="transform:scaleX(${item.progress})"></span></span>` : ''}
      </span>
      <span class="poster-title">${escapeHtml(item.title)}</span>
    </button>
  `;
}

export async function renderCinemaTab(container, { onOpenCinemaSettings }) {
  const token = state.activeProfile?.tmdbToken || '';
  if (!token) {
    container.innerHTML = `<div class="card-xl stack-md"><h1 class="page-title">Cinema e Séries</h1><p class="muted">Configura o teu TMDB Read Access Token e os addons Real-Debrid para explorar filmes e séries em 4K com legendas PT automáticas.</p><div><button type="button" class="btn btn-primary" data-cin-act="config">Configurar TMDB e Real-Debrid</button></div></div>`;
    container.onclick = (ev) => { if (ev.target.closest('[data-cin-act="config"]') && onOpenCinemaSettings) onOpenCinemaSettings(); };
    return;
  }

  const [myList, continueList] = await Promise.all([getCinemaState('my_list', []), getCinemaState('continue_watching', [])]);
  if (!cachedCatalog) {
    container.innerHTML = '<div class="card-xl row-gap-12"><span class="spinner"></span><span>A carregar catálogo Cinema...</span></div>';
    try { cachedCatalog = await fetchCinemaCatalog(token); }
    catch { container.innerHTML = '<div class="card"><p class="muted">Não foi possível carregar o catálogo TMDB.</p></div>'; return; }
  }

  const searchResults = searchQuery.trim().length >= 2 ? await searchCinemaTmdb(token, searchQuery.trim()).catch(() => []) : null;
  const allItems = [...(continueList || []), ...(myList || []), ...cachedCatalog.trending, ...cachedCatalog.movies, ...cachedCatalog.series, ...cachedCatalog.topRated, ...(searchResults || [])];
  const heroItem = cachedCatalog.trending[0] || cachedCatalog.movies[0];
  const heroInList = heroItem && (myList || []).some((x) => x.id === heroItem.id && x.mediaType === heroItem.mediaType);
  const filterList = (arr) => cinemaFilter === 'movies' ? arr.filter((x) => x.mediaType === 'movie') : (cinemaFilter === 'series' ? arr.filter((x) => x.mediaType === 'tv') : arr);

  container.innerHTML = `
    <div class="cinema-toolbar">
      <div class="segmented">
        <button type="button" class="seg-btn ${cinemaFilter === 'all' ? 'is-active' : ''}" data-cin-filter="all">Tudo</button>
        <button type="button" class="seg-btn ${cinemaFilter === 'movies' ? 'is-active' : ''}" data-cin-filter="movies">Filmes</button>
        <button type="button" class="seg-btn ${cinemaFilter === 'series' ? 'is-active' : ''}" data-cin-filter="series">Séries</button>
        <button type="button" class="seg-btn ${cinemaFilter === 'list' ? 'is-active' : ''}" data-cin-filter="list">A Minha Lista</button>
      </div>
      <div class="cinema-search-wrap">
        <input id="cinema-search-input" class="input-field" type="search" placeholder="Pesquisar filmes ou séries..." value="${escapeHtml(searchQuery)}">
        ${searchQuery ? '<button type="button" class="btn btn-secondary btn-sm" data-cin-act="clear-search">Limpar</button>' : ''}
      </div>
    </div>
    ${searchResults
      ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">Resultados (${searchResults.length})</h2></div><div class="h-rail">${searchResults.map(renderPosterCard).join('') || '<p class="muted">Sem resultados.</p>'}</div></section>`
      : `
        ${heroItem && cinemaFilter !== 'list' ? `<article class="vod-hero">${heroItem.backdrop ? `<img class="vod-hero-bg" src="${escapeHtml(heroItem.backdrop)}" alt="" data-img-fallback="remove">` : ''}<div class="hero-vignette"></div><div class="hero-content"><span class="badge-accent">Destaque Cinema</span><h2 class="hero-title">${escapeHtml(heroItem.title)}</h2><p class="hero-sub">${escapeHtml(heroItem.overview.slice(0, 160))}</p><div class="hero-actions"><button type="button" class="btn btn-primary" data-cinema-open="${heroItem.mediaType}:${heroItem.id}">Ver</button><button type="button" class="btn btn-secondary" data-cin-hero-list="true" aria-pressed="${heroInList}">${heroInList ? 'Na Minha Lista' : 'A Minha Lista'}</button></div></div></article>` : ''}
        ${cinemaFilter === 'list'
          ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">A Minha Lista (${(myList || []).length})</h2></div><div class="h-rail">${(myList || []).map(renderPosterCard).join('') || '<p class="muted">Ainda não guardaste filmes ou séries.</p>'}</div></section>`
          : `
            ${(continueList || []).length ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">Continuar a Ver</h2></div><div class="h-rail">${filterList(continueList).map(renderPosterCard).join('')}</div></section>` : ''}
            <section class="rail-section"><div class="section-head"><h2 class="section-title">Tendências</h2></div><div class="h-rail">${filterList(cachedCatalog.trending).map(renderPosterCard).join('')}</div></section>
            ${cinemaFilter !== 'series' ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">Filmes Populares</h2></div><div class="h-rail">${cachedCatalog.movies.map(renderPosterCard).join('')}</div></section>` : ''}
            ${cinemaFilter !== 'movies' ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">Séries Populares</h2></div><div class="h-rail">${cachedCatalog.series.map(renderPosterCard).join('')}</div></section>` : ''}
            <section class="rail-section"><div class="section-head"><h2 class="section-title">Mais Bem Avaliados</h2></div><div class="h-rail">${filterList(cachedCatalog.topRated).map(renderPosterCard).join('')}</div></section>
            ${(myList || []).length ? `<section class="rail-section"><div class="section-head"><h2 class="section-title">A Minha Lista</h2></div><div class="h-rail">${filterList(myList).map(renderPosterCard).join('')}</div></section>` : ''}
          `}
      `}
  `;

  const searchInp = container.querySelector('#cinema-search-input');
  if (searchInp) {
    const onInput = debounce((val) => { searchQuery = val; renderCinemaTab(container, { onOpenCinemaSettings }); }, 260);
    searchInp.addEventListener('input', (e) => onInput(e.target.value));
  }

  container.onclick = async (ev) => {
    const f = ev.target.closest('[data-cin-filter]')?.dataset.cinFilter;
    if (f) { cinemaFilter = f; renderCinemaTab(container, { onOpenCinemaSettings }); return; }
    if (ev.target.closest('[data-cin-act="clear-search"]')) { searchQuery = ''; renderCinemaTab(container, { onOpenCinemaSettings }); return; }
    if (ev.target.closest('[data-cin-hero-list]') && heroItem) {
      const list = (await getCinemaState('my_list', [])) || [];
      const idx = list.findIndex((x) => x.id === heroItem.id && x.mediaType === heroItem.mediaType);
      if (idx >= 0) list.splice(idx, 1); else list.unshift(heroItem);
      await setCinemaState('my_list', list);
      renderCinemaTab(container, { onOpenCinemaSettings });
      return;
    }
    const key = ev.target.closest('[data-cinema-open]')?.dataset.cinemaOpen;
    if (key) {
      const [mt, idStr] = key.split(':');
      const target = allItems.find((x) => x.mediaType === mt && String(x.id) === idStr);
      if (target) openCinemaDetail(target, () => renderCinemaTab(container, { onOpenCinemaSettings }));
    }
  };
}
