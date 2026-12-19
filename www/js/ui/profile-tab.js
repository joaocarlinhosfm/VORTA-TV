import { saveProfile, getEpgMap } from '../core/db.js';
import { syncEpgXmltv } from '../services/iptv-client.js';
import { checkForOtaUpdate, installOtaUpdate } from '../services/ota-service.js';
import { NativeBridge } from '../core/bridge.js';
import { getDiagnosticLogs, clearDiagnosticLogs } from '../core/logger.js';
import { APP_VERSION, escapeHtml, getInitials } from '../core/utils.js';
import { state, applyTheme, showConfirmModal, showLoading, hideLoading, showToast } from './ui-state.js';
import { openSportsWizard } from './matches.js';

let activeSubview = 'root';
let wgStatusCache = { connected: false, endpoint: '', splitTunnel: true };

export function setProfileSubview(sub) {
  activeSubview = sub || 'root';
}

function profileTypeName(type) {
  if (type === 'xtream') return 'Xtream Codes';
  if (type === 'm3u_url') return 'Link M3U';
  return 'Ficheiro M3U';
}

export async function renderProfileTab(container, callbacks) {
  const { onSwitchProfile, onRefreshSports } = callbacks;
  const prof = state.activeProfile;
  if (!prof) return;

  if (activeSubview === 'vpn') wgStatusCache = await NativeBridge.getWireGuardStatus().catch(() => wgStatusCache);
  if (activeSubview === 'cinema') { renderCinemaSubview(container, prof, callbacks); return; }
  if (activeSubview === 'epg') { renderEpgSubview(container, prof, callbacks); return; }
  if (activeSubview === 'playback') { renderPlaybackSubview(container, prof, callbacks); return; }
  if (activeSubview === 'vpn') { renderVpnSubview(container, prof, callbacks); return; }
  if (activeSubview === 'updates') { renderUpdatesSubview(container, prof, callbacks); return; }

  const theme = prof.preferences?.theme || 'auto';
  const sports = prof.preferences?.sports || { clubs: [], competitions: [] };
  const epgOffset = Number(prof.preferences?.epgOffsetHours || 0);
  const fmt = prof.preferences?.streamFormat === 'ts' ? 'MPEG-TS (.ts)' : 'HLS (.m3u8)';
  const net = prof.network || {};
  const netSummary = wgStatusCache.connected
    ? `WireGuard ligado · ${wgStatusCache.endpoint || 'túnel ativo'}`
    : (net.proxyType && net.proxyType !== 'off' ? `Proxy ${net.proxyType.toUpperCase()} ativo` : 'Ligação direta (DNS 1.1.1.1 + Anti-DPI)');

  container.innerHTML = `
    <div class="stack-md">
      <h1 class="page-title">Perfil</h1>
      <div class="profile-item">
        <div class="row-gap-12">
          <span class="avatar-circle">${escapeHtml(getInitials(prof.name))}</span>
          <div class="settings-row-text"><strong class="settings-row-title">${escapeHtml(prof.name)}</strong><span class="settings-row-sub">${escapeHtml(profileTypeName(prof.type))} · ${state.channels.length} canais</span></div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-pf-act="switch-profile">Trocar perfil</button>
      </div>
      <div class="card row-between">
        <div class="settings-row-text"><strong class="settings-row-title">Tema</strong><span class="settings-row-sub">Aparência visual da aplicação</span></div>
        <div class="segmented">
          <button type="button" class="seg-btn ${theme === 'auto' ? 'is-active' : ''}" data-pf-theme="auto">Automático</button>
          <button type="button" class="seg-btn ${theme === 'light' ? 'is-active' : ''}" data-pf-theme="light">Claro</button>
          <button type="button" class="seg-btn ${theme === 'dark' ? 'is-active' : ''}" data-pf-theme="dark">Escuro</button>
        </div>
      </div>
      <h2 class="section-title">Definições</h2>
      <div class="settings-list">
        <button type="button" class="settings-row" data-pf-open="sports"><span class="settings-row-text"><span class="settings-row-title">O Meu Futebol</span><span class="settings-row-sub">${(sports.competitions || []).length} ligas · ${(sports.clubs || []).length} equipas</span></span><span class="meta-text">&gt;</span></button>
        <button type="button" class="settings-row" data-pf-open="cinema"><span class="settings-row-text"><span class="settings-row-title">Cinema e Séries</span><span class="settings-row-sub">${prof.tmdbToken ? 'TMDB configurado' : 'Por configurar'} · ${(prof.rdAddons || []).length} addons RD</span></span><span class="meta-text">&gt;</span></button>
        <button type="button" class="settings-row" data-pf-open="epg"><span class="settings-row-text"><span class="settings-row-title">Guia EPG (XMLTV)</span><span class="settings-row-sub">${prof.epgUrl ? 'URL ativo' : 'Sem URL'} · Fuso ${epgOffset === 0 ? 'Automático (0h)' : `${epgOffset > 0 ? '+' : ''}${epgOffset}h`}</span></span><span class="meta-text">&gt;</span></button>
        <button type="button" class="settings-row" data-pf-open="playback"><span class="settings-row-text"><span class="settings-row-title">Reprodução em direto</span><span class="settings-row-sub">${escapeHtml(fmt)}</span></span><span class="meta-text">&gt;</span></button>
        <button type="button" class="settings-row" data-pf-open="vpn"><span class="settings-row-text"><span class="settings-row-title">VPN e Proxy</span><span class="settings-row-sub">${escapeHtml(netSummary)}</span></span><span class="meta-text">&gt;</span></button>
        <button type="button" class="settings-row" data-pf-open="updates"><span class="settings-row-text"><span class="settings-row-title">Atualizações da app</span><span class="settings-row-sub">v${escapeHtml(APP_VERSION)} · OTA GitHub Releases</span></span><span class="meta-text">&gt;</span></button>
      </div>
    </div>
  `;

  container.onclick = async (ev) => {
    if (ev.target.closest('[data-pf-act="switch-profile"]') && onSwitchProfile) { onSwitchProfile(); return; }
    const newTheme = ev.target.closest('[data-pf-theme]')?.dataset.pfTheme;
    if (newTheme) { prof.preferences = prof.preferences || {}; prof.preferences.theme = newTheme; applyTheme(newTheme); await saveProfile(prof); renderProfileTab(container, callbacks); return; }
    const sub = ev.target.closest('[data-pf-open]')?.dataset.pfOpen;
    if (sub === 'sports') openSportsWizard(() => { if (onRefreshSports) onRefreshSports(); renderProfileTab(container, callbacks); });
    else if (sub) { activeSubview = sub; renderProfileTab(container, callbacks); }
  };
}

function renderCinemaSubview(container, prof, callbacks) {
  container.innerHTML = `<div class="stack-md"><button type="button" class="btn btn-ghost btn-sm" data-sub-back="true">&lt; Voltar</button><h1 class="page-title">Cinema e Séries</h1><form id="pf-cinema-form" class="card-xl stack-md"><div class="field-group"><label class="field-label" for="pf-tmdb-token">TMDB Read Access Token (Bearer)</label><input id="pf-tmdb-token" class="input-field" type="password" value="${escapeHtml(prof.tmdbToken || '')}" placeholder="eyJhbGciOi..."></div><div class="field-group"><label class="field-label" for="pf-rd-addons">URLs dos Addons Real-Debrid (1 por linha)</label><textarea id="pf-rd-addons" class="textarea-field" placeholder="stremio://torrentio.strem.fun/.../manifest.json">${escapeHtml((prof.rdAddons || []).join('\n'))}</textarea></div><button type="submit" class="btn btn-primary">Guardar</button></form></div>`;
  container.onclick = (ev) => { if (ev.target.closest('[data-sub-back]')) { activeSubview = 'root'; renderProfileTab(container, callbacks); } };
  container.querySelector('#pf-cinema-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    prof.tmdbToken = container.querySelector('#pf-tmdb-token').value.trim();
    prof.rdAddons = container.querySelector('#pf-rd-addons').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    await saveProfile(prof);
    showToast('Definições de Cinema guardadas.');
  });
}

function renderEpgSubview(container, prof, callbacks) {
  let offset = Number(prof.preferences?.epgOffsetHours || 0);
  const draw = () => {
    container.innerHTML = `<div class="stack-md"><button type="button" class="btn btn-ghost btn-sm" data-sub-back="true">&lt; Voltar</button><h1 class="page-title">Guia EPG (XMLTV)</h1><div class="card-xl stack-md"><div class="field-group"><label class="field-label" for="pf-epg-url">URL XMLTV</label><input id="pf-epg-url" class="input-field" type="url" value="${escapeHtml(prof.epgUrl || '')}" placeholder="https://servidor/xmltv.xml"></div><div class="row-between"><span class="field-label">Ajuste de fuso horário</span><div class="stepper"><button type="button" class="btn btn-ghost btn-sm" data-epg-step="-1">-</button><strong class="tabular">${offset === 0 ? 'Automático (0h)' : `${offset > 0 ? '+' : ''}${offset}h`}</strong><button type="button" class="btn btn-ghost btn-sm" data-epg-step="1">+</button></div></div><div class="row-gap-8"><button type="button" class="btn btn-primary" data-epg-act="save">Guardar</button><button type="button" class="btn btn-secondary" id="btn-sync-epg" data-epg-act="sync" aria-busy="false">Sincronizar EPG agora</button></div></div></div>`;
  };
  draw();
  container.onclick = async (ev) => {
    if (ev.target.closest('[data-sub-back]')) { activeSubview = 'root'; renderProfileTab(container, callbacks); return; }
    const step = ev.target.closest('[data-epg-step]')?.dataset.epgStep;
    if (step) { offset = Math.max(-6, Math.min(6, offset + Number(step))); draw(); return; }
    const act = ev.target.closest('[data-epg-act]')?.dataset.epgAct;
    if (act === 'save') { prof.epgUrl = container.querySelector('#pf-epg-url').value.trim(); prof.preferences = prof.preferences || {}; prof.preferences.epgOffsetHours = offset; await saveProfile(prof); showToast('Definições EPG guardadas.'); }
    else if (act === 'sync') {
      const btn = container.querySelector('#btn-sync-epg');
      try {
        prof.epgUrl = container.querySelector('#pf-epg-url').value.trim();
        prof.preferences = prof.preferences || {};
        prof.preferences.epgOffsetHours = offset;
        await saveProfile(prof);
        btn.setAttribute('aria-busy', 'true');
        showLoading('A sincronizar EPG', 'A transferir XMLTV', 15);
        const count = await syncEpgXmltv(prof, (msg, pct) => showLoading('A sincronizar EPG', msg, pct));
        state.epgMap = await getEpgMap(prof.id);
        hideLoading();
        showToast(`EPG sincronizado (${count} canais).`);
      } catch (err) { hideLoading(); showToast(err.message || 'Falha na sincronização EPG.'); }
      finally { btn.setAttribute('aria-busy', 'false'); }
    }
  };
}

function renderPlaybackSubview(container, prof, callbacks) {
  let fmt = prof.preferences?.streamFormat === 'ts' ? 'ts' : 'm3u8';
  const draw = () => {
    container.innerHTML = `<div class="stack-md"><button type="button" class="btn btn-ghost btn-sm" data-sub-back="true">&lt; Voltar</button><h1 class="page-title">Reprodução em direto</h1><div class="card-xl stack-md"><p class="muted">Formato de stream preferido para contas Xtream Codes.</p><div class="segmented"><button type="button" class="seg-btn ${fmt === 'm3u8' ? 'is-active' : ''}" data-fmt-pick="m3u8">HLS (.m3u8)</button><button type="button" class="seg-btn ${fmt === 'ts' ? 'is-active' : ''}" data-fmt-pick="ts">MPEG-TS (.ts)</button></div><div><button type="button" class="btn btn-primary" data-fmt-save="true">Guardar</button></div></div></div>`;
  };
  draw();
  container.onclick = async (ev) => {
    if (ev.target.closest('[data-sub-back]')) { activeSubview = 'root'; renderProfileTab(container, callbacks); return; }
    const pick = ev.target.closest('[data-fmt-pick]')?.dataset.fmtPick;
    if (pick) { fmt = pick; draw(); return; }
    if (ev.target.closest('[data-fmt-save]')) { prof.preferences = prof.preferences || {}; prof.preferences.streamFormat = fmt; await saveProfile(prof); showToast('Formato de reprodução guardado.'); }
  };
}

function renderVpnSubview(container, prof, callbacks) {
  prof.network = prof.network || { wgConfig: '', wgSplitTunnel: true, proxyType: 'off', proxyHost: '', proxyPort: '', proxyUser: '', proxyPass: '' };
  const net = prof.network;
  const statusText = wgStatusCache.connected ? `WireGuard ligado · ${wgStatusCache.endpoint || 'ativo'}` : (net.proxyType !== 'off' ? `Proxy ${net.proxyType.toUpperCase()} ativo (${net.proxyHost}:${net.proxyPort})` : 'Ligação direta (DNS 1.1.1.1 + Anti-DPI)');

  container.innerHTML = `
    <div class="stack-md">
      <button type="button" class="btn btn-ghost btn-sm" data-sub-back="true">&lt; Voltar</button>
      <h1 class="page-title">VPN e Proxy</h1>
      <div class="card row-between"><span class="meta-text">Estado atual</span><span class="badge-accent">${escapeHtml(statusText)}</span></div>
      <div class="card-xl stack-md">
        <h2 class="section-title">Túnel WireGuard (.conf)</h2>
        <label class="dropzone" for="wg-file-input"><span>Importar ficheiro .conf WireGuard</span><input id="wg-file-input" class="hidden" type="file" accept=".conf,text/plain"></label>
        <textarea id="wg-conf-text" class="textarea-field" placeholder="[Interface]\nPrivateKey = ...">${escapeHtml(net.wgConfig || '')}</textarea>
        <div class="segmented"><button type="button" class="seg-btn ${net.wgSplitTunnel !== false ? 'is-active' : ''}" data-wg-mode="split">Só esta app (Split-Tunnel)</button><button type="button" class="seg-btn ${net.wgSplitTunnel === false ? 'is-active' : ''}" data-wg-mode="full">Todo o dispositivo</button></div>
        <div class="row-gap-8"><button type="button" class="btn btn-primary" data-vpn-act="wg-toggle">${wgStatusCache.connected ? 'Desligar' : 'Ligar'}</button><button type="button" class="btn btn-secondary" data-vpn-act="wg-clear">Limpar</button></div>
      </div>
      <div class="card-xl stack-md">
        <h2 class="section-title">Proxy SOCKS5 / HTTP</h2>
        <div class="segmented"><button type="button" class="seg-btn ${net.proxyType === 'off' ? 'is-active' : ''}" data-px-type="off">Desligado</button><button type="button" class="seg-btn ${net.proxyType === 'socks5' ? 'is-active' : ''}" data-px-type="socks5">SOCKS5</button><button type="button" class="seg-btn ${net.proxyType === 'http' ? 'is-active' : ''}" data-px-type="http">HTTP</button></div>
        ${net.proxyType !== 'off' ? `
          <div class="field-group"><label class="field-label" for="px-host">Servidor (IP ou domínio)</label><input id="px-host" class="input-field" type="text" value="${escapeHtml(net.proxyHost || '')}" placeholder="proxy.exemplo.com"></div>
          <div class="field-group"><label class="field-label" for="px-port">Porta (1–65535)</label><input id="px-port" class="input-field" type="number" min="1" max="65535" value="${escapeHtml(net.proxyPort || '')}" placeholder="1080"></div>
          <div class="field-group"><label class="field-label" for="px-user">Utilizador (opcional)</label><input id="px-user" class="input-field" type="text" value="${escapeHtml(net.proxyUser || '')}"></div>
          <div class="field-group"><label class="field-label" for="px-pass">Palavra-passe (opcional)</label><div class="password-wrap"><input id="px-pass" class="input-field" type="password" value="${escapeHtml(net.proxyPass || '')}"><button type="button" class="password-toggle" id="px-pass-eye" aria-label="Mostrar palavra-passe">👁</button></div></div>
        ` : ''}
        <div class="row-gap-8"><button type="button" class="btn btn-primary" data-vpn-act="px-save">Guardar proxy</button><button type="button" class="btn btn-secondary" data-vpn-act="net-test">Testar ligação</button></div>
      </div>
    </div>
  `;

  container.querySelector('#wg-file-input')?.addEventListener('change', async (ev) => { const f = ev.target.files?.[0]; if (f) { net.wgConfig = await f.text(); renderVpnSubview(container, prof, callbacks); } });
  container.querySelector('#px-pass-eye')?.addEventListener('click', () => { const inp = container.querySelector('#px-pass'); if (inp) inp.type = inp.type === 'password' ? 'text' : 'password'; });

  container.onclick = async (ev) => {
    if (ev.target.closest('[data-sub-back]')) { activeSubview = 'root'; renderProfileTab(container, callbacks); return; }
    const wgMode = ev.target.closest('[data-wg-mode]')?.dataset.wgMode;
    if (wgMode) { net.wgSplitTunnel = wgMode === 'split'; renderVpnSubview(container, prof, callbacks); return; }
    const pxType = ev.target.closest('[data-px-type]')?.dataset.pxType;
    if (pxType) { net.proxyType = pxType; renderVpnSubview(container, prof, callbacks); return; }
    const act = ev.target.closest('[data-vpn-act]')?.dataset.vpnAct;
    if (act === 'wg-clear') { net.wgConfig = ''; await saveProfile(prof); await NativeBridge.disconnectWireGuard().catch(() => {}); wgStatusCache = { connected: false, endpoint: '', splitTunnel: net.wgSplitTunnel }; renderVpnSubview(container, prof, callbacks); }
    else if (act === 'wg-toggle') {
      net.wgConfig = container.querySelector('#wg-conf-text').value.trim();
      await saveProfile(prof);
      try {
        if (wgStatusCache.connected) { wgStatusCache = await NativeBridge.disconnectWireGuard(); showToast('WireGuard desligado.'); }
        else { if (!net.wgConfig) { showToast('Cola ou importa um ficheiro .conf primeiro.'); return; } wgStatusCache = await NativeBridge.connectWireGuard({ config: net.wgConfig, splitTunnel: net.wgSplitTunnel }); showToast('WireGuard ligado.'); }
        renderVpnSubview(container, prof, callbacks);
      } catch (err) { showToast(err.message || 'Erro WireGuard.'); }
    } else if (act === 'px-save') {
      if (net.proxyType !== 'off') {
        const port = parseInt(container.querySelector('#px-port').value, 10);
        if (!port || port < 1 || port > 65535) { showToast('Porta inválida (1–65535).'); return; }
        net.proxyHost = container.querySelector('#px-host').value.trim();
        net.proxyPort = String(port);
        net.proxyUser = container.querySelector('#px-user').value.trim();
        net.proxyPass = container.querySelector('#px-pass').value;
      }
      await saveProfile(prof);
      await NativeBridge.setProxyConfig(net).catch(() => {});
      showToast('Configuração de proxy guardada.');
      renderVpnSubview(container, prof, callbacks);
    } else if (act === 'net-test') {
      showToast('A testar ligação...');
      const res = await NativeBridge.testNetworkConnection();
      showToast(res.ok ? `Ligação OK · IP ${res.ip} · ${res.latencyMs} ms` : `Falha de rede: ${res.error || 'sem resposta'}`);
    }
  };
}

function renderUpdatesSubview(container, prof, callbacks) {
  container.innerHTML = `<div class="stack-md"><button type="button" class="btn btn-ghost btn-sm" data-sub-back="true">&lt; Voltar</button><h1 class="page-title">Atualizações da app</h1><div class="card-xl stack-md"><div class="row-between"><span class="meta-text">Versão instalada</span><strong class="display-num">v${escapeHtml(APP_VERSION)}</strong></div><button type="button" class="btn btn-primary" data-upd-act="check">Procurar atualizações</button></div><div class="settings-list"><button type="button" class="settings-row" data-upd-act="logs"><span class="settings-row-text"><span class="settings-row-title">Registos de diagnóstico</span><span class="settings-row-sub">Consultar e limpar logs internos da sessão</span></span><span class="meta-text">&gt;</span></button></div></div>`;
  container.onclick = async (ev) => {
    if (ev.target.closest('[data-sub-back]')) { activeSubview = 'root'; renderProfileTab(container, callbacks); return; }
    const act = ev.target.closest('[data-upd-act]')?.dataset.updAct;
    if (act === 'check') {
      try {
        showLoading('Atualizações OTA', 'A verificar GitHub Releases...', 30);
        const info = await checkForOtaUpdate();
        hideLoading();
        if (!info.hasUpdate) { showToast(`VORTA TV v${info.currentVersion} está atualizada.`); return; }
        showConfirmModal({
          title: `Nova versão v${info.remoteVersion} disponível`,
          description: info.notes || 'Transferir APK verificado por SHA-256 e iniciar instalação?',
          confirmLabel: 'Atualizar agora',
          onConfirm: async () => {
            try { showLoading(`A transferir v${info.remoteVersion}`, 'Verificação SHA-256 ativa', 45); await installOtaUpdate(info); hideLoading(); }
            catch (e) { hideLoading(); showToast(e.message || 'Erro ao instalar atualização.'); }
          }
        });
      } catch (err) { hideLoading(); showToast(err.message || 'Erro ao verificar atualizações.'); }
    } else if (act === 'logs') {
      const logs = getDiagnosticLogs();
      showConfirmModal({
        title: 'Registos de diagnóstico',
        bodyHtml: `<pre class="log-box">${escapeHtml(logs.length ? logs.join('\n') : 'Sem registos nesta sessão.')}</pre>`,
        cancelLabel: 'Fechar',
        extraButton: { label: 'Limpar Logs', onClick: (close) => { clearDiagnosticLogs(); showToast('Logs limpos.'); close(); } }
      });
    }
  };
}
