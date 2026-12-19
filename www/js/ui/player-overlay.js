import { NativeBridge, isNativeAndroid } from '../core/bridge.js';
import { buildXtreamStreamUrl, getCurrentAndNextProgram } from '../services/iptv-client.js';
import { setUserState } from '../core/db.js';
import { escapeHtml } from '../core/utils.js';
import { setFocusTrap, clearFocusTrap } from '../core/focus.js';
import { state, showToast } from './ui-state.js';

let osdTimer = null;
let currentFormatOverride = null;

function resolveStreamUrl(item) {
  if (item.url) return item.url;
  if (item.streamType === 'xtream' && state.activeProfile) {
    return buildXtreamStreamUrl(state.activeProfile, item.streamId || item.id, currentFormatOverride);
  }
  return '';
}

async function recordRecentChannel(channel) {
  if (!channel || !channel.id || !state.activeProfile) return;
  if (state.currentChannel && state.currentChannel.id !== channel.id) {
    state.lastChannelId = state.currentChannel.id;
  }
  state.currentChannel = channel;
  state.recentChannelIds = [channel.id, ...state.recentChannelIds.filter((id) => id !== channel.id)].slice(0, 30);
  await setUserState(`recents:${state.activeProfile.id}`, state.recentChannelIds).catch(() => {});
}

export async function playChannelOrStream(item, options = {}) {
  const { isVod = false, subtitleUrl = '', onFavoriteToggle = null } = options;
  currentFormatOverride = null;
  const streamUrl = resolveStreamUrl(item);
  if (!streamUrl) {
    showToast('URL de transmissao indisponivel.');
    return;
  }

  if (!isVod) await recordRecentChannel(item);

  const programs = !isVod && item.epgId ? state.epgMap.get(item.epgId) : null;
  const epg = getCurrentAndNextProgram(programs);
  const liveMatches = state.matches.filter((m) => m.live).slice(0, 12).map((m) => ({
    id: m.id,
    title: `${m.home.shortName} ${m.home.score}-${m.away.score} ${m.away.shortName}`,
    league: m.competitionName,
    clock: m.clock || m.statusShort
  }));

  if (isNativeAndroid()) {
    const channelList = !isVod ? state.channels.slice(0, 400).map((c) => ({
      id: c.id,
      name: c.name,
      logo: c.logo || '',
      url: resolveStreamUrl(c),
      epgNow: getCurrentAndNextProgram(state.epgMap.get(c.epgId)).current?.title || ''
    })) : [];

    const result = await NativeBridge.play({
      url: streamUrl,
      title: item.name || item.title || 'VORTA TV',
      channelId: item.id || '',
      isLive: !isVod,
      isFavorite: state.favorites.has(item.id),
      streamFormat: state.activeProfile?.preferences?.streamFormat || 'm3u8',
      epgNow: epg.current?.title || '',
      epgNext: epg.next?.title || '',
      epgProgress: Math.round((epg.progress || 0) * 100),
      subtitleUrl,
      channelsJson: JSON.stringify(channelList),
      liveMatchesJson: JSON.stringify(liveMatches),
      lastChannelId: state.lastChannelId || ''
    });

    if (result && result.toggledFavorite && onFavoriteToggle) onFavoriteToggle(item.id);
    return;
  }

  openWebPlayerFallback(item, streamUrl, epg, isVod);
}

function openWebPlayerFallback(item, streamUrl, epg, isVod) {
  const overlay = document.getElementById('web-player-overlay');
  if (!overlay) return;

  overlay.innerHTML = `
    <video id="web-player-video" class="player-video" playsinline autoplay controls></video>
    <div id="web-player-osd" class="player-osd">
      <div class="row-between">
        <div class="row-gap-12">
          <button type="button" class="btn btn-secondary btn-sm" data-player-act="close">Voltar</button>
          ${!isVod ? '<span class="badge-live">AO VIVO</span>' : ''}
          <span class="section-title truncate">${escapeHtml(item.name || item.title || 'Leitor')}</span>
        </div>
        <div class="row-gap-8">
          <button type="button" class="btn btn-secondary btn-sm" data-player-act="vlc">VLC</button>
        </div>
      </div>

      <div class="player-center-controls">
        <button type="button" class="player-transport-btn" data-player-act="prev" aria-label="Canal anterior">◀</button>
        <button type="button" class="player-transport-btn player-play-btn" data-player-act="toggle" aria-label="Play ou Pausa">⏯</button>
        <button type="button" class="player-transport-btn" data-player-act="next" aria-label="Canal seguinte">▶</button>
      </div>

      <div class="stack-sm">
        <div class="row-between">
          <span class="truncate">${escapeHtml(epg.current ? `Agora: ${epg.current.title}` : (isVod ? 'Cinema VORTA TV' : 'Transmissão em direto'))}</span>
          <span class="meta-text truncate">${escapeHtml(epg.next ? `A seguir: ${epg.next.title}` : '')}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="transform: scaleX(${epg.progress || 0})"></div>
        </div>
      </div>
    </div>
    <div id="web-player-error" class="player-error-card hidden">
      <h3 class="modal-title">Sem sinal.</h3>
      <p class="modal-desc">O browser não conseguiu descodificar este formato. No Android utiliza o leitor nativo Media3 ExoPlayer + FFmpeg.</p>
      <div class="row-gap-8">
        <button type="button" class="btn btn-primary btn-sm" data-player-act="retry">Tentar</button>
        <button type="button" class="btn btn-secondary btn-sm" data-player-act="swap-fmt">HLS / TS</button>
        <button type="button" class="btn btn-secondary btn-sm" data-player-act="vlc">VLC</button>
      </div>
    </div>
  `;

  const video = overlay.querySelector('#web-player-video');
  const osd = overlay.querySelector('#web-player-osd');
  const errCard = overlay.querySelector('#web-player-error');

  const scheduleHideOsd = () => {
    osd.classList.remove('is-hidden');
    if (osdTimer) clearTimeout(osdTimer);
    osdTimer = setTimeout(() => osd.classList.add('is-hidden'), 4000);
  };

  video.src = streamUrl;
  video.addEventListener('error', () => errCard.classList.remove('hidden'));
  video.play().catch(() => {});
  scheduleHideOsd();

  overlay.onclick = (ev) => {
    scheduleHideOsd();
    const btn = ev.target.closest('[data-player-act]');
    if (!btn) return;
    const act = btn.dataset.playerAct;
    if (act === 'close') closeWebPlayer();
    else if (act === 'toggle') { if (video.paused) video.play().catch(() => {}); else video.pause(); }
    else if (act === 'retry') { errCard.classList.add('hidden'); video.src = resolveStreamUrl(item); video.play().catch(() => {}); }
    else if (act === 'swap-fmt') { currentFormatOverride = currentFormatOverride === 'ts' ? 'm3u8' : 'ts'; errCard.classList.add('hidden'); video.src = resolveStreamUrl(item); video.play().catch(() => {}); }
    else if (act === 'vlc') NativeBridge.openExternal(resolveStreamUrl(item)).catch(() => showToast('Não foi possível abrir externamente.'));
    else if ((act === 'prev' || act === 'next') && !isVod && state.channels.length > 1) {
      const idx = state.channels.findIndex((c) => c.id === item.id);
      const nextIdx = (idx + (act === 'next' ? 1 : -1) + state.channels.length) % state.channels.length;
      playChannelOrStream(state.channels[nextIdx]);
    }
  };

  overlay.classList.remove('hidden');
  setFocusTrap(overlay);
}

export function closeWebPlayer() {
  const overlay = document.getElementById('web-player-overlay');
  if (!overlay) return;
  const video = overlay.querySelector('#web-player-video');
  if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
  if (osdTimer) { clearTimeout(osdTimer); osdTimer = null; }
  overlay.classList.add('hidden');
  overlay.innerHTML = '';
  clearFocusTrap();
}
