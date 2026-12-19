import { getCurrentAndNextProgram } from '../services/iptv-client.js';
import { escapeHtml, normalizeText } from '../core/utils.js';
import { state } from './ui-state.js';
import { mountVirtualChannels } from './virtual-channels.js';
import { openCategoryDrawer, renderCategoriesListHtml, updateTvEpgBar } from './channels-panel.js';
import { playChannelOrStream } from './player-overlay.js';

let localSearch = '';

function getFilteredChannels() {
  let list = state.channels;
  if (state.channelFilterMode === 'favorites' || state.selectedCategoryId === 'favorites') {
    list = list.filter((c) => state.favorites.has(c.id));
  } else if (state.channelFilterMode === 'recents' || state.selectedCategoryId === 'recents') {
    const order = new Map(state.recentChannelIds.map((id, i) => [id, i]));
    list = list.filter((c) => order.has(c.id)).sort((a, b) => order.get(a.id) - order.get(b.id));
  } else if (state.selectedCategoryId && state.selectedCategoryId !== 'all') {
    list = list.filter((c) => c.categoryId === state.selectedCategoryId);
  }
  const q = normalizeText(localSearch);
  if (q) {
    list = list.filter((c) => {
      const epg = getCurrentAndNextProgram(c.epgId ? state.epgMap.get(c.epgId) : null);
      return normalizeText(`${c.name} ${epg.current?.title || ''}`).includes(q);
    });
  }
  return list;
}

function getActiveCategoryName() {
  if (state.selectedCategoryId === 'favorites' || state.channelFilterMode === 'favorites') return 'Favoritos';
  if (state.selectedCategoryId === 'recents' || state.channelFilterMode === 'recents') return 'Recentes';
  if (state.selectedCategoryId === 'all') return 'Todos os canais';
  return state.categories.find((c) => c.id === state.selectedCategoryId)?.name || 'Canais';
}

export function renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }) {
  const filtered = getFilteredChannels();
  const activeCh = state.currentChannel || filtered[0] || state.channels[0] || null;
  const activeEpg = activeCh ? getCurrentAndNextProgram(activeCh.epgId ? state.epgMap.get(activeCh.epgId) : null) : null;
  const isFav = activeCh && state.favorites.has(activeCh.id);
  const catName = getActiveCategoryName();

  const headerCtx = document.getElementById('header-context');
  if (headerCtx) { headerCtx.textContent = catName; headerCtx.classList.remove('hidden'); }

  container.innerHTML = `
    <div class="channels-layout">
      <aside class="tv-sidebar" aria-label="Categorias">${renderCategoriesListHtml(state.selectedCategoryId)}</aside>
      <div class="stack-md" style="min-width:0;">
        ${activeCh && !state.isTv ? `
          <div class="card row-between">
            <div class="row-gap-12" style="min-width:0;">
              ${activeCh.logo ? `<img class="channel-logo" src="${escapeHtml(activeCh.logo)}" alt="" data-img-fallback="remove">` : ''}
              <div class="stack-sm" style="min-width:0;"><strong class="truncate">${escapeHtml(activeCh.name)}</strong><span class="meta-text truncate">${escapeHtml(activeEpg?.current?.title || 'Transmissão em direto')}</span></div>
            </div>
            <div class="row-gap-8">
              <button type="button" class="icon-btn ${isFav ? 'is-fav' : ''}" data-ws-fav="${escapeHtml(activeCh.id)}" aria-label="Favorito">★</button>
              <button type="button" class="btn btn-primary btn-sm" data-ws-play-hero="${escapeHtml(activeCh.id)}">Ver agora</button>
            </div>
          </div>
        ` : ''}
        <div class="row-between">
          <div class="row-gap-8" style="flex:1;min-width:0;">
            ${state.isTv
              ? `<h1 class="section-title truncate">${escapeHtml(catName)} (${filtered.length})</h1>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-ws-act="open-cats">Categorias</button><input id="ws-ch-search" class="input-field" type="search" placeholder="Canal ou programa" value="${escapeHtml(localSearch)}">${localSearch ? '<button type="button" class="btn btn-ghost btn-sm" data-ws-act="clear-search">Limpar</button>' : ''}`}
          </div>
          ${state.isTv
            ? '<button type="button" class="btn btn-secondary btn-sm" data-ws-act="open-search">Pesquisar</button>'
            : `<div class="segmented"><button type="button" class="seg-btn ${state.channelFilterMode === 'category' ? 'is-active' : ''}" data-ws-mode="category">Categoria</button><button type="button" class="seg-btn ${state.channelFilterMode === 'favorites' ? 'is-active' : ''}" data-ws-mode="favorites">Favoritos</button><button type="button" class="seg-btn ${state.channelFilterMode === 'recents' ? 'is-active' : ''}" data-ws-mode="recents">Recentes</button></div>`}
        </div>
        <div id="virtual-ch-viewport" class="virtual-viewport"></div>
        <div id="tv-epg-detail-bar" class="tv-epg-bar"></div>
      </div>
    </div>
  `;

  const viewport = container.querySelector('#virtual-ch-viewport');
  const epgBar = container.querySelector('#tv-epg-detail-bar');
  updateTvEpgBar(epgBar, activeCh);

  mountVirtualChannels(viewport, filtered, {
    onPlay: (ch) => { state.currentChannel = ch; playChannelOrStream(ch, { onFavoriteToggle: onToggleFavorite }); },
    onToggleFav: (id) => { if (onToggleFavorite) onToggleFavorite(id); },
    onFocusChannel: (ch) => updateTvEpgBar(epgBar, ch)
  });

  container.querySelector('#ws-ch-search')?.addEventListener('input', (ev) => {
    localSearch = ev.target.value;
    renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch });
    const fresh = container.querySelector('#ws-ch-search');
    if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
  });

  container.onclick = (ev) => {
    const catPick = ev.target.closest('[data-cat-pick]')?.dataset.catPick;
    if (catPick) { state.selectedCategoryId = catPick; state.channelFilterMode = catPick === 'favorites' ? 'favorites' : (catPick === 'recents' ? 'recents' : 'category'); renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }); return; }
    const mode = ev.target.closest('[data-ws-mode]')?.dataset.wsMode;
    if (mode) { state.channelFilterMode = mode; if (mode === 'category' && (state.selectedCategoryId === 'favorites' || state.selectedCategoryId === 'recents')) state.selectedCategoryId = 'all'; renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }); return; }
    const act = ev.target.closest('[data-ws-act]')?.dataset.wsAct;
    if (act === 'open-cats') { openCategoryDrawer((id) => { state.selectedCategoryId = id; state.channelFilterMode = id === 'favorites' ? 'favorites' : (id === 'recents' ? 'recents' : 'category'); renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }); }); return; }
    if (act === 'clear-search') { localSearch = ''; renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }); return; }
    if (act === 'open-search' && onOpenSearch) { onOpenSearch(); return; }
    const favId = ev.target.closest('[data-ws-fav]')?.dataset.wsFav;
    if (favId && onToggleFavorite) { onToggleFavorite(favId); renderChannelsWorkspace(container, { onToggleFavorite, onOpenSearch }); return; }
    const heroId = ev.target.closest('[data-ws-play-hero]')?.dataset.wsPlayHero;
    if (heroId) { const ch = state.channels.find((c) => c.id === heroId); if (ch) playChannelOrStream(ch); }
  };
}
