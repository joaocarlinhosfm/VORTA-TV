import { NativeBridge } from '../core/bridge.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { escapeHtml } from '../core/utils.js';

export const state = {
  isTv: false,
  profiles: [],
  activeProfile: null,
  categories: [],
  channels: [],
  epgMap: new Map(),
  favorites: new Set(),
  recentChannelIds: [],
  lastChannelId: null,
  currentChannel: null,
  matches: [],
  matchesLoadedAt: 0,
  activeTab: 'home',
  selectedCategoryId: 'all',
  channelFilterMode: 'category'
};

let toastTimer = null;

export function showToast(message, durationMs = 2800) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = String(message || '');
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
    toastTimer = null;
  }, durationMs);
}

export function showLoading(title, detail = '', pct = 0) {
  const overlay = document.getElementById('loading-overlay');
  const titleEl = document.getElementById('loading-title');
  const detailEl = document.getElementById('loading-detail');
  const barEl = document.getElementById('loading-bar');
  const pctEl = document.getElementById('loading-pct');
  if (!overlay) return;
  if (titleEl) titleEl.textContent = title || 'A carregar...';
  if (detailEl) detailEl.textContent = detail || '';
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  if (barEl) barEl.style.transform = `scaleX(${safePct / 100})`;
  if (pctEl) pctEl.textContent = `${safePct}%`;
  overlay.classList.remove('hidden');
  setFocusTrap(overlay);
}

export function hideLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) overlay.classList.add('hidden');
  clearFocusTrap();
}

export function applyTheme(theme = 'auto') {
  const mode = theme === 'light' || theme === 'dark' ? theme : 'auto';
  document.documentElement.setAttribute('data-theme', mode);
  const resolved = mode === 'light'
    ? 'light'
    : (mode === 'dark' || document.body.classList.contains('tv-layout')
      ? 'dark'
      : (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f3f4f6' : '#07090c');
  NativeBridge.setSystemBarsTheme(resolved).catch(() => {});
}

export function showConfirmModal({
  title,
  description = '',
  bodyHtml = '',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm = null,
  extraButton = null
}) {
  const modal = document.getElementById('confirm-modal');
  if (!modal) return;

  modal.innerHTML = `
    <div class="modal-card">
      <h3 class="modal-title">${escapeHtml(title)}</h3>
      ${description ? `<p class="modal-desc">${escapeHtml(description)}</p>` : ''}
      ${bodyHtml}
      <div class="row-between">
        <div class="row-gap-8">
          ${extraButton ? `<button type="button" class="btn btn-secondary btn-sm" data-modal-action="extra">${escapeHtml(extraButton.label)}</button>` : ''}
        </div>
        <div class="row-gap-8">
          <button type="button" class="btn btn-secondary" data-modal-action="cancel">${escapeHtml(cancelLabel)}</button>
          ${onConfirm ? `<button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-modal-action="confirm">${escapeHtml(confirmLabel)}</button>` : ''}
        </div>
      </div>
    </div>
  `;

  const close = () => {
    modal.classList.add('hidden');
    modal.innerHTML = '';
    clearFocusTrap();
  };

  modal.onclick = (ev) => {
    if (ev.target === modal) { close(); return; }
    const btn = ev.target.closest('[data-modal-action]');
    if (!btn) return;
    const act = btn.dataset.modalAction;
    if (act === 'cancel') close();
    else if (act === 'confirm') { close(); if (onConfirm) onConfirm(); }
    else if (act === 'extra' && extraButton?.onClick) extraButton.onClick(close);
  };

  modal.classList.remove('hidden');
  setFocusTrap(modal);
}

export function showMatchChannelModal(matchTitle, channels, onSelect) {
  const modal = document.getElementById('match-channel-modal');
  if (!modal) return;

  const listHtml = channels.map((ch, idx) => `
    <button type="button" class="stream-card" data-ch-idx="${idx}">
      <span class="row-gap-12">
        ${ch.logo ? `<img class="team-crest" src="${escapeHtml(ch.logo)}" alt="" data-img-fallback="remove">` : ''}
        <span class="truncate">${escapeHtml(ch.name)}</span>
      </span>
      <span class="badge-accent">Ver</span>
    </button>
  `).join('');

  modal.innerHTML = `
    <div class="modal-card">
      <div class="row-between">
        <h3 class="modal-title">${escapeHtml(matchTitle)}</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-close-ch-modal="true">Fechar</button>
      </div>
      <div class="stack-sm">${listHtml}</div>
    </div>
  `;

  const close = () => {
    modal.classList.add('hidden');
    modal.innerHTML = '';
    clearFocusTrap();
  };

  modal.onclick = (ev) => {
    if (ev.target === modal || ev.target.closest('[data-close-ch-modal]')) { close(); return; }
    const row = ev.target.closest('[data-ch-idx]');
    if (row) {
      const ch = channels[Number(row.dataset.chIdx)];
      close();
      if (ch && onSelect) onSelect(ch);
    }
  };

  modal.classList.remove('hidden');
  setFocusTrap(modal);
}
