import { getCurrentAndNextProgram } from '../services/iptv-client.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { escapeHtml, formatTime } from '../core/utils.js';
import { state } from './ui-state.js';

export function renderCategoriesListHtml(activeId) {
  const fixed = [
    { id: 'all', name: 'Todos os canais', count: state.channels.length },
    { id: 'favorites', name: 'Favoritos', count: state.favorites.size },
    { id: 'recents', name: 'Recentes', count: state.recentChannelIds.length }
  ];
  return [...fixed, ...state.categories].map((c) => `
    <button type="button" class="cat-list-btn ${activeId === c.id ? 'is-active' : ''}" data-cat-pick="${escapeHtml(c.id)}" data-focusable="true">
      <span class="truncate">${escapeHtml(c.name)}</span>
      <span class="meta-text">${c.count ?? ''}</span>
    </button>
  `).join('');
}

export function openCategoryDrawer(onSelectCategory) {
  const drawer = document.getElementById('cat-drawer');
  const backdrop = document.getElementById('cat-drawer-backdrop');
  if (!drawer || !backdrop) return;
  drawer.innerHTML = `<div class="row-between"><h3 class="section-title">Categorias</h3><button type="button" class="btn btn-ghost btn-sm" data-cat-close="true">Fechar</button></div><div class="stack-sm">${renderCategoriesListHtml(state.selectedCategoryId)}</div>`;
  backdrop.onclick = closeCategoryDrawer;
  drawer.onclick = (ev) => {
    if (ev.target.closest('[data-cat-close]')) { closeCategoryDrawer(); return; }
    const id = ev.target.closest('[data-cat-pick]')?.dataset.catPick;
    if (id) { closeCategoryDrawer(); if (onSelectCategory) onSelectCategory(id); }
  };
  backdrop.classList.remove('hidden');
  drawer.classList.remove('hidden');
  setFocusTrap(drawer);
}

export function closeCategoryDrawer() {
  document.getElementById('cat-drawer')?.classList.add('hidden');
  document.getElementById('cat-drawer-backdrop')?.classList.add('hidden');
  clearFocusTrap();
}

export function updateTvEpgBar(barEl, channel) {
  if (!barEl) return;
  if (!channel) { barEl.innerHTML = '<span class="meta-text">Seleciona um canal para ver o guia EPG.</span>'; return; }
  const epg = getCurrentAndNextProgram(channel.epgId ? state.epgMap.get(channel.epgId) : null);
  const nowTxt = epg.current ? `Agora (${formatTime(epg.current.start)}–${formatTime(epg.current.stop)}): ${epg.current.title}` : `${channel.name} · Em direto`;
  const nextTxt = epg.next ? `A seguir: ${epg.next.title}` : '';
  barEl.innerHTML = `<span class="truncate"><strong>${escapeHtml(channel.name)}</strong> · ${escapeHtml(nowTxt)}</span><span class="meta-text truncate">${escapeHtml(nextTxt)}</span>`;
}
