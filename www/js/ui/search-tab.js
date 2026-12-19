import { getCurrentAndNextProgram } from '../services/iptv-client.js';
import { escapeHtml, normalizeText } from '../core/utils.js';
import { state } from './ui-state.js';
import { playChannelOrStream } from './player-overlay.js';

export const QUICK_SEARCH_CHIPS = [
  'Sport TV', 'DAZN', 'Benfica', 'Sporting', 'Porto',
  'RTP', 'SIC', 'TVI', 'Canal 11', 'Cinema', 'Notícias'
];

let query = '';

export function setUnifiedSearchQuery(nextQuery) {
  query = String(nextQuery || '');
}

export function renderSearchTab(container) {
  const norm = normalizeText(query);
  const results = norm
    ? state.channels.filter((ch) => {
        const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
        return normalizeText(`${ch.name} ${ch.categoryName || ''} ${epg.current?.title || ''}`).includes(norm);
      }).slice(0, 60)
    : [];

  container.innerHTML = `
    <div class="stack-md">
      <h1 class="page-title">Pesquisa</h1>
      <div class="row-gap-8">
        <input id="unified-search-input" class="input-field" type="search" placeholder="Pesquisar canais de TV, desporto, filmes..." value="${escapeHtml(query)}">
        <button type="button" class="btn btn-secondary" data-srch-act="clear">Limpar</button>
      </div>
      <div class="search-chips">
        ${QUICK_SEARCH_CHIPS.map((label) => `<button type="button" class="chip ${normalizeText(query) === normalizeText(label) ? 'is-active' : ''}" data-srch-chip="${escapeHtml(label)}" data-focusable="true">${escapeHtml(label)}</button>`).join('')}
      </div>
      ${norm ? `<span class="meta-text">${results.length} resultados encontrados para "${escapeHtml(query)}"</span>` : '<span class="meta-text">Escolhe uma sugestão rápida ou escreve para pesquisar.</span>'}
      <div class="search-grid">
        ${results.map((ch) => {
          const epg = getCurrentAndNextProgram(ch.epgId ? state.epgMap.get(ch.epgId) : null);
          return `<button type="button" class="channel-tile" style="flex:auto;" data-srch-play="${escapeHtml(ch.id)}" data-focusable="true"><span class="row-between"><span class="badge-live">AO VIVO</span><span class="meta-text">${escapeHtml(ch.num || '')}</span></span><span class="channel-tile-center">${ch.logo ? `<img class="channel-logo" src="${escapeHtml(ch.logo)}" alt="" data-img-fallback="next">` : ''}<span class="truncate">${escapeHtml(ch.name)}</span></span><span class="channel-epg">${escapeHtml(epg.current?.title || ch.categoryName || 'Em direto')}</span><span class="tile-bar"><span class="tile-bar-fill" style="transform:scaleX(${epg.progress || 0})"></span></span></button>`;
        }).join('')}
      </div>
    </div>
  `;

  container.querySelector('#unified-search-input')?.addEventListener('input', (ev) => {
    query = ev.target.value;
    renderSearchTab(container);
    const fresh = container.querySelector('#unified-search-input');
    if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
  });

  container.onclick = (ev) => {
    if (ev.target.closest('[data-srch-act="clear"]')) { query = ''; renderSearchTab(container); return; }
    const chip = ev.target.closest('[data-srch-chip]')?.dataset.srchChip;
    if (chip) { query = chip; renderSearchTab(container); return; }
    const playId = ev.target.closest('[data-srch-play]')?.dataset.srchPlay;
    if (playId) { const ch = state.channels.find((c) => c.id === playId); if (ch) playChannelOrStream(ch); }
  };
}
