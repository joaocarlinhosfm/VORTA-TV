import { NativeBridge } from './bridge.js';

const tabMemory = new Map();
let activeTrap = null;
let editingInput = null;
let currentTabId = 'home';

function isVisible(el) {
  if (!el || el.disabled) return false;
  if (el.closest('.hidden')) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getFocusables(root = document) {
  const selector = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex="0"], [data-focusable="true"]';
  return Array.from(root.querySelectorAll(selector)).filter(isVisible);
}

function findNextInDirection(current, candidates, dir) {
  const cr = current.getBoundingClientRect();
  const cx = cr.left + cr.width / 2;
  const cy = cr.top + cr.height / 2;
  let best = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;

    if (dir === 'right' && dx <= 4) continue;
    if (dir === 'left' && dx >= -4) continue;
    if (dir === 'down' && dy <= 4) continue;
    if (dir === 'up' && dy >= -4) continue;

    const primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
    const secondary = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export function setFocusTab(tabId) {
  const prev = document.activeElement;
  if (prev && prev !== document.body) {
    tabMemory.set(currentTabId, prev);
  }
  currentTabId = tabId;
}

export function restoreTabFocus(tabId, container) {
  if (!document.body.classList.contains('tv-layout')) return;
  const remembered = tabMemory.get(tabId);
  if (remembered && document.contains(remembered) && isVisible(remembered)) {
    remembered.focus({ preventScroll: false });
    return;
  }
  const first = getFocusables(container || document)[0];
  if (first) first.focus({ preventScroll: false });
}

export function setFocusTrap(container) {
  activeTrap = container || null;
  if (activeTrap && document.body.classList.contains('tv-layout')) {
    const first = getFocusables(activeTrap)[0];
    if (first) first.focus();
  }
}

export function clearFocusTrap() {
  activeTrap = null;
}

export function initFocusEngine({ onBack }) {
  document.addEventListener('keydown', (ev) => {
    const isTv = document.body.classList.contains('tv-layout');
    if (ev.key === 'Escape' || ev.key === 'Backspace' || ev.key === 'GoBack') {
      if (editingInput) {
        ev.preventDefault();
        editingInput.dataset.tvEditing = 'false';
        editingInput.readOnly = true;
        editingInput = null;
        NativeBridge.hideKeyboard().catch(() => {});
        return;
      }
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
        if (ev.key === 'Backspace') return;
      }
      if (typeof onBack === 'function' && onBack()) {
        ev.preventDefault();
      }
      return;
    }

    if (!isTv) return;

    const current = document.activeElement;
    if (ev.key === 'Enter' || ev.key === ' ') {
      if (current && (current.tagName === 'INPUT' || current.tagName === 'TEXTAREA')) {
        if (current.dataset.tvEditing !== 'true') {
          ev.preventDefault();
          current.readOnly = false;
          current.dataset.tvEditing = 'true';
          editingInput = current;
          NativeBridge.showKeyboard().catch(() => {});
        }
        return;
      }
      if (current && current.dataset.focusGroup === 'true') {
        const inner = getFocusables(current)[0];
        if (inner) {
          ev.preventDefault();
          inner.focus();
        }
      }
      return;
    }

    const dirMap = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const dir = dirMap[ev.key];
    if (!dir) return;
    if (editingInput && (dir === 'left' || dir === 'right')) return;

    const root = activeTrap || document.getElementById('app-shell') || document;
    const candidates = getFocusables(root);
    if (!candidates.length) return;

    if (!current || !root.contains(current) || current === document.body) {
      ev.preventDefault();
      candidates[0].focus();
      return;
    }

    const next = findNextInDirection(current, candidates, dir);
    if (next) {
      ev.preventDefault();
      next.focus();
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
}
