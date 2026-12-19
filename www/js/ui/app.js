import { NativeBridge } from '../core/bridge.js';
import { getProfiles, getCategories, getChannels, getEpgMap, getUserState, setUserState, pruneLegacyArtworkCache } from '../core/db.js';
import { initFocusEngine, setFocusTab, restoreTabFocus } from '../core/focus.js';
import { logInfo } from '../core/logger.js';
import { DEFAULT_COMPETITION_IDS, fetchScoreboardForCompetitions } from '../services/sports-artwork.js';
import { FALLBACK_STADIUM_BG } from '../services/sports-stadiums.js';
import { formatTime } from '../core/utils.js';
import { state, applyTheme, showToast } from './ui-state.js';
import { renderOnboarding } from './onboarding.js';
import { renderProfilesScreen } from './profiles.js';
import { renderHomeTab } from './home.js';
import { renderMatchesTab, closeSportsWizard } from './matches.js';
import { openMatchDetail, closeMatchDetail } from './match-detail.js';
import { renderCinemaTab } from './cinema.js';
import { closeCinemaDetail } from './cinema-detail.js';
import { renderChannelsWorkspace } from './workspace.js';
import { openCategoryDrawer, closeCategoryDrawer } from './channels-panel.js';
import { renderSearchTab, setUnifiedSearchQuery } from './search-tab.js';
import { renderProfileTab, setProfileSubview } from './profile-tab.js';
import { closeWebPlayer } from './player-overlay.js';

function setupGlobalImageFallback() {
  document.addEventListener('error', (ev) => {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG') return;
    const mode = img.dataset.imgFallback;
    if (!mode) return;
    if (mode === 'remove' || mode === 'next') {
      img.classList.add('hidden');
      img.removeAttribute('data-img-fallback');
    } else if (mode === 'stadium') {
      img.removeAttribute('data-img-fallback');
      img.src = FALLBACK_STADIUM_BG;
    } else if (mode === 'cascade') {
      const secondary = img.dataset.fallbackUrl || '';
      if (secondary && img.src !== secondary) {
        img.dataset.fallbackUrl = '';
        img.src = secondary;
        return;
      }
      const badge = document.createElement('span');
      badge.className = 'player-fallback-num';
      badge.style.backgroundColor = img.dataset.fallbackColor || '#181d24';
      badge.textContent = img.dataset.fallbackNum || '?';
      img.replaceWith(badge);
    }
  }, true);
}

function startTvClock() {
  const clockEl = document.getElementById('tv-clock');
  if (!clockEl) return;
  const tick = () => { clockEl.textContent = formatTime(new Date()); };
  tick();
  setInterval(tick, 30000);
}

function updateLiveNavDot() {
  const dot = document.getElementById('nav-games-dot');
  if (dot) dot.classList.toggle('hidden', !state.matches.some((m) => m.live));
}

async function loadSportsData(force = false) {
  if (!force && state.matches.length && Date.now() - state.matchesLoadedAt < 5 * 60 * 1000) return;
  const comps = state.activeProfile?.preferences?.sports?.competitions || DEFAULT_COMPETITION_IDS;
  try {
    state.matches = await fetchScoreboardForCompetitions(comps);
    state.matchesLoadedAt = Date.now();
    updateLiveNavDot();
  } catch {
    // keep cached matches
  }
}

async function toggleFavoriteChannel(channelId) {
  if (!channelId || !state.activeProfile) return;
  if (state.favorites.has(channelId)) { state.favorites.delete(channelId); showToast('Removido dos favoritos.'); }
  else { state.favorites.add(channelId); showToast('Adicionado aos favoritos.'); }
  await setUserState(`favorites:${state.activeProfile.id}`, Array.from(state.favorites)).catch(() => {});
}

function switchTab(tabId) {
  setFocusTab(tabId);
  state.activeTab = tabId;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => panel.classList.toggle('is-active', panel.id === `tab-${tabId}`));
  const catBtn = document.getElementById('btn-mobile-cats');
  const headerCtx = document.getElementById('header-context');
  if (catBtn) catBtn.classList.toggle('hidden', tabId !== 'channels' || state.isTv);
  if (headerCtx && tabId !== 'channels') headerCtx.classList.add('hidden');
  renderActiveTab();
  restoreTabFocus(tabId, document.getElementById(`tab-${tabId}`));
}

function renderActiveTab() {
  const tab = state.activeTab;
  if (tab === 'home') {
    renderHomeTab(document.getElementById('tab-home'), {
      onOpenMatches: () => switchTab('matches'),
      onOpenMatchDetail: (m) => openMatchDetail(m),
      onOpenChannelsCategory: (catId) => { state.selectedCategoryId = catId; state.channelFilterMode = catId === 'favorites' ? 'favorites' : 'category'; switchTab('channels'); },
      onToggleFavorite: toggleFavoriteChannel
    });
  } else if (tab === 'matches') {
    renderMatchesTab(document.getElementById('tab-matches'), { onRefreshMatches: async (force) => { await loadSportsData(force); renderActiveTab(); } });
  } else if (tab === 'cinema') {
    renderCinemaTab(document.getElementById('tab-cinema'), { onOpenCinemaSettings: () => { setProfileSubview('cinema'); switchTab('profile'); } });
  } else if (tab === 'channels') {
    renderChannelsWorkspace(document.getElementById('tab-channels'), { onToggleFavorite: toggleFavoriteChannel, onOpenSearch: () => switchTab('search') });
  } else if (tab === 'search') {
    renderSearchTab(document.getElementById('tab-search'));
  } else if (tab === 'profile') {
    renderProfileTab(document.getElementById('tab-profile'), { onSwitchProfile: () => showProfilesView(), onRefreshSports: async () => { await loadSportsData(true); } });
  }
}

async function activateProfile(profile) {
  state.activeProfile = profile;
  await setUserState('last_profile_id', profile.id).catch(() => {});
  applyTheme(profile.preferences?.theme || 'auto');

  const [categories, channels, epgMap, favs, recents] = await Promise.all([
    getCategories(profile.id), getChannels(profile.id), getEpgMap(profile.id),
    getUserState(`favorites:${profile.id}`, []), getUserState(`recents:${profile.id}`, [])
  ]);
  state.categories = categories;
  state.channels = channels;
  state.epgMap = epgMap;
  state.favorites = new Set(favs || []);
  state.recentChannelIds = recents || [];
  state.selectedCategoryId = 'all';
  state.channelFilterMode = 'category';

  if (profile.network && profile.network.proxyType && profile.network.proxyType !== 'off') {
    NativeBridge.setProxyConfig(profile.network).catch(() => {});
  }

  document.getElementById('view-onboarding').classList.add('hidden');
  document.getElementById('view-profiles').classList.add('hidden');
  document.getElementById('app-header').classList.remove('hidden');
  document.getElementById('app-main').classList.remove('hidden');
  switchTab('home');
  loadSportsData(true).then(() => { if (state.activeTab === 'home' || state.activeTab === 'matches') renderActiveTab(); });
}

function showOnboardingView(startStep = 1, hasExisting = false) {
  document.getElementById('app-header').classList.add('hidden');
  document.getElementById('app-main').classList.add('hidden');
  document.getElementById('view-profiles').classList.add('hidden');
  const el = document.getElementById('view-onboarding');
  el.classList.remove('hidden');
  renderOnboarding(el, {
    startStep, hasExistingProfiles: hasExisting,
    onCancelToProfiles: () => showProfilesView(),
    onProfileCreated: async (profile) => { state.profiles = await getProfiles(); await activateProfile(profile); }
  });
}

function showProfilesView() {
  document.getElementById('app-header').classList.add('hidden');
  document.getElementById('app-main').classList.add('hidden');
  document.getElementById('view-onboarding').classList.add('hidden');
  const el = document.getElementById('view-profiles');
  el.classList.remove('hidden');
  renderProfilesScreen(el, {
    onBackToTv: () => { if (state.activeProfile) { el.classList.add('hidden'); document.getElementById('app-header').classList.remove('hidden'); document.getElementById('app-main').classList.remove('hidden'); } },
    onAddNew: () => showOnboardingView(3, true),
    onSelectProfile: (profile) => activateProfile(profile),
    onProfilesChanged: async () => { state.profiles = await getProfiles(); if (!state.profiles.length) { state.activeProfile = null; showOnboardingView(1, false); } else showProfilesView(); }
  });
}

function handleBackNavigation() {
  const checks = [
    ['web-player-overlay', closeWebPlayer],
    ['confirm-modal', () => document.getElementById('confirm-modal').classList.add('hidden')],
    ['match-channel-modal', () => document.getElementById('match-channel-modal').classList.add('hidden')],
    ['sports-modal', () => document.getElementById('sports-modal').classList.add('hidden')],
    ['cat-drawer', closeCategoryDrawer],
    ['ws-cinema-detail', closeCinemaDetail],
    ['ws-sports-wizard', closeSportsWizard],
    ['ws-match-detail', closeMatchDetail]
  ];
  for (const [id, closer] of checks) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains('hidden')) { closer(); return true; }
  }
  if (state.activeTab !== 'home') { switchTab('home'); return true; }
  return false;
}

function bindShellEvents() {
  document.getElementById('app-nav')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-tab]');
    if (!btn) return;
    setProfileSubview('root');
    switchTab(btn.dataset.tab);
  });
  document.getElementById('btn-tv-search')?.addEventListener('click', () => switchTab('search'));

  const mobTrigger = document.getElementById('btn-mobile-search');
  const mobBox = document.getElementById('mobile-quick-search');
  const mobInput = document.getElementById('mobile-search-input');
  const mobClose = document.getElementById('btn-mobile-search-close');
  mobTrigger?.addEventListener('click', () => { mobTrigger.classList.add('hidden'); mobBox.classList.remove('hidden'); mobInput.focus(); });
  mobClose?.addEventListener('click', () => { mobBox.classList.add('hidden'); mobTrigger.classList.remove('hidden'); mobInput.value = ''; });
  mobInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { setUnifiedSearchQuery(mobInput.value.trim()); mobBox.classList.add('hidden'); mobTrigger.classList.remove('hidden'); switchTab('search'); }
  });
  document.getElementById('btn-mobile-cats')?.addEventListener('click', () => {
    openCategoryDrawer((id) => { state.selectedCategoryId = id; state.channelFilterMode = id === 'favorites' ? 'favorites' : (id === 'recents' ? 'recents' : 'category'); renderActiveTab(); });
  });
  if (window.Capacitor?.Plugins?.App?.addListener) {
    window.Capacitor.Plugins.App.addListener('backButton', () => handleBackNavigation());
  }
}

async function bootstrap() {
  setupGlobalImageFallback();
  const device = await NativeBridge.getDeviceInfo().catch(() => ({ isTv: window.innerWidth >= 900 }));
  state.isTv = Boolean(device.isTv || window.innerWidth >= 900);
  if (state.isTv) {
    document.body.classList.add('tv-layout');
    document.getElementById('tv-clock')?.classList.remove('hidden');
    document.getElementById('btn-tv-search')?.classList.remove('hidden');
  }
  startTvClock();
  bindShellEvents();
  initFocusEngine({ onBack: handleBackNavigation });
  pruneLegacyArtworkCache().catch(() => {});

  state.profiles = await getProfiles().catch(() => []);
  logInfo('app', `Arranque VORTA TV (${state.isTv ? 'TV' : 'Mobile'}), perfis=${state.profiles.length}`);
  if (!state.profiles.length) { applyTheme('auto'); showOnboardingView(1, false); return; }
  const lastId = await getUserState('last_profile_id', null).catch(() => null);
  await activateProfile(state.profiles.find((p) => p.id === lastId) || state.profiles[0]);
}

bootstrap();
