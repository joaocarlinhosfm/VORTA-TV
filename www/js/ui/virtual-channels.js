import { getCurrentAndNextProgram } from '../services/iptv-client.js';
import { escapeHtml, formatTime, getInitials } from '../core/utils.js';
import { state } from './ui-state.js';

export function mountVirtualChannels(viewport, channels, options = {}) {
  const { onPlay, onToggleFav, onFocusChannel } = options;
  const isGrid = window.innerWidth >= 860 || document.body.classList.contains('tv-layout');
  const rowHeight = isGrid ? 140 : 76;
  const cols = isGrid ? Math.max(3, Math.min(5, Math.floor((viewport.clientWidth || 900) / 212))) : 1;
  const totalRows = Math.ceil(channels.length / cols);

  viewport.innerHTML = `<div class="virtual-spacer" style="height:${Math.max(rowHeight, totalRows * rowHeight)}px"></div>`;
  const spacer = viewport.firstElementChild;
  let rafId = null;

  const renderVisible = () => {
    rafId = null;
    const scrollTop = viewport.scrollTop;
    const viewH = viewport.clientHeight || 540;
    const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
    const endRow = Math.min(totalRows - 1, Math.ceil((scrollTop + viewH) / rowHeight) + 2);

    if (!channels.length) {
      spacer.innerHTML = '<div class="card"><p class="muted">Sem canais nesta vista.</p></div>';
      return;
    }

    const fragments = [];
    for (let r = startRow; r <= endRow; r += 1) {
      const top = r * rowHeight;
      if (!isGrid) {
        const ch = channels[r];
        if (!ch) continue;
        const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
        const isFav = state.favorites.has(ch.id);
        const isCur = state.currentChannel?.id === ch.id;
        const timeRange = epg.current ? `${formatTime(epg.current.start)}–${formatTime(epg.current.stop)}` : '';
        fragments.push(`
          <div class="virtual-row ${isCur ? 'is-active' : ''}" style="top:${top}px" data-vch-id="${escapeHtml(ch.id)}">
            <span class="ch-num tabular">${escapeHtml(ch.num || r + 1)}</span>
            <button type="button" class="row-gap-12" style="flex:1;min-width:0;" data-vch-play="${escapeHtml(ch.id)}">
              <span class="ch-avatar">${ch.logo ? `<img class="channel-logo" src="${escapeHtml(ch.logo)}" alt="" data-img-fallback="next">` : ''}<span>${escapeHtml(getInitials(ch.name))}</span></span>
              <span class="ch-row-main">
                <span class="row-gap-8"><span class="live-dot"></span><span class="truncate">${escapeHtml(epg.current?.title || ch.name)}</span></span>
                <span class="meta-text truncate">${escapeHtml(ch.name)}${timeRange ? ` · ${timeRange}` : ''}</span>
                <span class="progress-track"><span class="progress-fill" style="transform:scaleX(${epg.progress || 0})"></span></span>
              </span>
            </button>
            <button type="button" class="icon-btn ${isFav ? 'is-fav' : ''}" data-vch-fav="${escapeHtml(ch.id)}" aria-label="Favorito" aria-pressed="${isFav}">★</button>
          </div>
        `);
      } else {
        const rowSlice = channels.slice(r * cols, (r + 1) * cols);
        fragments.push(`
          <div class="tv-grid-row" style="top:${top}px;grid-template-columns:repeat(${cols}, 1fr);">
            ${rowSlice.map((ch) => {
              const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
              const isFav = state.favorites.has(ch.id);
              const isCur = state.currentChannel?.id === ch.id;
              return `
                <button type="button" class="tv-grid-card ${isCur ? 'is-active' : ''}" data-vch-play="${escapeHtml(ch.id)}" data-vch-focus="${escapeHtml(ch.id)}" data-focusable="true">
                  <span class="row-between"><span class="badge-live">AO VIVO</span><span class="meta-text">${isFav ? '★' : escapeHtml(ch.num || '')}</span></span>
                  <span class="channel-tile-center">${ch.logo ? `<img class="channel-logo" src="${escapeHtml(ch.logo)}" alt="" data-img-fallback="next">` : ''}<span class="truncate">${escapeHtml(ch.name)}</span></span>
                  <span class="channel-epg">${escapeHtml(epg.current?.title || 'Em direto')}</span>
                  <span class="tile-bar"><span class="tile-bar-fill" style="transform:scaleX(${epg.progress || 0})"></span></span>
                </button>
              `;
            }).join('')}
          </div>
        `);
      }
    }
    spacer.innerHTML = fragments.join('');
  };

  viewport.onscroll = () => { if (!rafId) rafId = requestAnimationFrame(renderVisible); };
  viewport.onclick = (ev) => {
    const favId = ev.target.closest('[data-vch-fav]')?.dataset.vchFav;
    if (favId && onToggleFav) { onToggleFav(favId); renderVisible(); return; }
    const playId = ev.target.closest('[data-vch-play]')?.dataset.vchPlay;
    if (playId && onPlay) { const ch = channels.find((c) => c.id === playId); if (ch) onPlay(ch); }
  };
  viewport.onfocusin = (ev) => {
    const focusId = ev.target.closest('[data-vch-focus]')?.dataset.vchFocus;
    if (focusId && onFocusChannel) { const ch = channels.find((c) => c.id === focusId); if (ch) onFocusChannel(ch); }
  };
  renderVisible();
}
