import { COMPETITIONS, DEFAULT_COMPETITION_IDS, FEATURED_CLUBS } from '../services/sports-artwork.js';
import { authenticateXtream, syncXtreamProfile, syncM3uUrlProfile, syncM3uTextProfile } from '../services/iptv-client.js';
import { saveProfile } from '../core/db.js';
import { APP_NAME, debounce, escapeHtml, normalizeText, uid } from '../core/utils.js';
import { showLoading, hideLoading, showToast } from './ui-state.js';

let activeCleanup = () => {};

export function renderOnboarding(container, options = {}) {
  const { startStep = 1, hasExistingProfiles = false, onCancelToProfiles = null, onProfileCreated = null } = options;
  activeCleanup();

  const draft = {
    step: startStep,
    clubs: new Set(),
    competitions: new Set(DEFAULT_COMPETITION_IDS),
    method: 'xtream',
    query: '',
    localFile: null,
    localText: ''
  };

  const renderStep = () => {
    activeCleanup();
    const dotsHtml = [1, 2, 3, 4].map((n) => `<span class="onb-dot ${draft.step >= n ? 'is-active' : ''}"></span>`).join('');

    if (draft.step === 1) {
      const qNorm = normalizeText(draft.query);
      const list = FEATURED_CLUBS.filter((c) => !qNorm || normalizeText(`${c.name} ${c.country}`).includes(qNorm));
      container.innerHTML = `
        <div class="onb-shell">
          <div class="onb-dots">${dotsHtml}</div>
          <div class="row-between">
            <span class="meta-text">Passo 1 de 4</span>
            <button type="button" class="btn btn-ghost btn-sm" data-onb-act="skip-1">Saltar</button>
          </div>
          <h1 class="page-title">Escolhe o teu clube</h1>
          <input id="onb-club-search" class="input-field" type="search" placeholder="Encontra o teu clube" value="${escapeHtml(draft.query)}">
          <div class="onb-grid">
            ${list.map((c) => `
              <button type="button" class="pick-card ${draft.clubs.has(c.id) ? 'is-selected' : ''}" data-pick-club="${c.id}">
                <img class="pick-logo" src="${escapeHtml(c.logo)}" alt="" data-img-fallback="remove">
                <span class="pick-meta">
                  <span class="pick-name">${escapeHtml(c.name)}</span>
                  <span class="pick-sub">${escapeHtml(c.country)}</span>
                </span>
                <span class="pick-check" aria-hidden="true"></span>
              </button>
            `).join('')}
          </div>
          <div class="onb-footer">
            <button type="button" class="btn btn-primary" data-onb-act="next-1">Continuar (${draft.clubs.size})</button>
          </div>
        </div>
      `;
      const input = container.querySelector('#onb-club-search');
      const onSearch = debounce((val) => {
        draft.query = val;
        renderStep();
        const fresh = container.querySelector('#onb-club-search');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
      }, 120);
      input.addEventListener('input', (ev) => onSearch(ev.target.value));
      activeCleanup = () => onSearch.cancel();
    } else if (draft.step === 2) {
      const qNorm = normalizeText(draft.query);
      const list = COMPETITIONS.filter((c) => !qNorm || normalizeText(`${c.name} ${c.country}`).includes(qNorm));
      container.innerHTML = `
        <div class="onb-shell">
          <div class="onb-dots">${dotsHtml}</div>
          <div class="row-between">
            <button type="button" class="btn btn-ghost btn-sm" data-onb-act="back-2">&lt; Clubes</button>
            <button type="button" class="btn btn-ghost btn-sm" data-onb-act="skip-2">Saltar</button>
          </div>
          <h1 class="page-title">Competições favoritas</h1>
          <div class="row-gap-8">
            <input id="onb-comp-search" class="input-field" type="search" placeholder="Encontra uma competição" value="${escapeHtml(draft.query)}">
            <button type="button" class="btn btn-secondary" data-onb-act="preset-main">Principais</button>
          </div>
          <div class="onb-grid">
            ${list.map((c) => `
              <button type="button" class="pick-card ${draft.competitions.has(c.id) ? 'is-selected' : ''}" data-pick-comp="${c.id}">
                <img class="pick-logo" src="${escapeHtml(c.logo)}" alt="" data-img-fallback="remove">
                <span class="pick-meta">
                  <span class="pick-name">${escapeHtml(c.name)}</span>
                  <span class="pick-sub">${escapeHtml(c.country)}</span>
                </span>
                <span class="pick-check" aria-hidden="true"></span>
              </button>
            `).join('')}
          </div>
          <div class="onb-footer">
            <button type="button" class="btn btn-primary" data-onb-act="next-2">Continuar (${draft.competitions.size})</button>
          </div>
        </div>
      `;
      const input = container.querySelector('#onb-comp-search');
      const onSearch = debounce((val) => {
        draft.query = val;
        renderStep();
        const fresh = container.querySelector('#onb-comp-search');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
      }, 120);
      input.addEventListener('input', (ev) => onSearch(ev.target.value));
      activeCleanup = () => onSearch.cancel();
    } else if (draft.step === 3) {
      container.innerHTML = `
        <div class="onb-shell">
          <div class="onb-dots">${dotsHtml}</div>
          <div class="row-between">
            <button type="button" class="btn btn-ghost btn-sm" data-onb-act="back-3">
              ${hasExistingProfiles ? '&lt; Voltar aos perfis' : '&lt; Competições'}
            </button>
            <span class="brand-wordmark"><img class="brand-mark" src="assets/vorta-logo.svg" alt="" width="28" height="28">${escapeHtml(APP_NAME)}</span>
          </div>
          <div class="stack-sm">
            <h1 class="page-title">Como queres ligar a tua TV?</h1>
            <p class="muted">Escolhe o formato da tua lista IPTV. As credenciais são cifradas localmente com AndroidKeyStore.</p>
          </div>
          <div class="method-grid">
            <button type="button" class="method-card" data-choose-method="xtream">
              <span class="row-between">
                <span class="section-title">Xtream Codes</span>
                <span class="badge-accent">Recomendado</span>
              </span>
              <span class="muted">Servidor, utilizador, palavra-passe e guia EPG automático.</span>
            </button>
            <button type="button" class="method-card" data-choose-method="m3u_url">
              <span class="section-title">Link M3U</span>
              <span class="muted">Endereço .m3u ou .m3u8 com guia EPG opcional.</span>
            </button>
            <button type="button" class="method-card" data-choose-method="m3u_file">
              <span class="section-title">Ficheiro local</span>
              <span class="muted">Importar lista do telemóvel, memória interna ou pen USB.</span>
            </button>
          </div>
        </div>
      `;
    } else if (draft.step === 4) {
      container.innerHTML = renderMethodForm(draft, dotsHtml);
      bindMethodForm(container, draft, hasExistingProfiles, onProfileCreated, renderStep);
    }
  };

  container.onclick = (ev) => {
    const clubBtn = ev.target.closest('[data-pick-club]');
    if (clubBtn) {
      const id = clubBtn.dataset.pickClub;
      if (draft.clubs.has(id)) draft.clubs.delete(id); else draft.clubs.add(id);
      renderStep();
      return;
    }
    const compBtn = ev.target.closest('[data-pick-comp]');
    if (compBtn) {
      const id = compBtn.dataset.pickComp;
      if (draft.competitions.has(id)) draft.competitions.delete(id); else draft.competitions.add(id);
      renderStep();
      return;
    }
    const methodBtn = ev.target.closest('[data-choose-method]');
    if (methodBtn) {
      draft.method = methodBtn.dataset.chooseMethod;
      draft.step = 4;
      renderStep();
      return;
    }
    const act = ev.target.closest('[data-onb-act]')?.dataset.onbAct;
    if (!act) return;
    if (act === 'next-1' || act === 'skip-1') {
      draft.query = '';
      if (draft.clubs.size) {
        const autoComps = new Set(DEFAULT_COMPETITION_IDS);
        FEATURED_CLUBS.filter((c) => draft.clubs.has(c.id)).forEach((c) => c.leagues.forEach((l) => autoComps.add(l)));
        draft.competitions = autoComps;
      }
      draft.step = 2;
      renderStep();
    } else if (act === 'back-2') { draft.query = ''; draft.step = 1; renderStep(); }
    else if (act === 'preset-main') { draft.competitions = new Set(DEFAULT_COMPETITION_IDS); renderStep(); }
    else if (act === 'next-2' || act === 'skip-2') { draft.query = ''; draft.step = 3; renderStep(); }
    else if (act === 'back-3') {
      if (hasExistingProfiles && onCancelToProfiles) { activeCleanup(); onCancelToProfiles(); }
      else { draft.step = 2; renderStep(); }
    } else if (act === 'back-4') { draft.step = 3; renderStep(); }
  };

  renderStep();
}

function renderMethodForm(draft, dotsHtml) {
  if (draft.method === 'xtream') {
    return `
      <div class="onb-shell">
        <div class="onb-dots">${dotsHtml}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-onb-act="back-4">&lt; Voltar</button>
        <h1 class="page-title">Ligar via Xtream Codes</h1>
        <form id="onb-source-form" class="card-xl stack-md">
          <div class="field-group">
            <label class="field-label" for="xt-name">Nome do perfil</label>
            <input id="xt-name" class="input-field" type="text" required value="Casa">
          </div>
          <div class="field-group">
            <label class="field-label" for="xt-server">URL do servidor</label>
            <input id="xt-server" class="input-field" type="url" required placeholder="http://servidor:8080">
          </div>
          <div class="field-group">
            <label class="field-label" for="xt-user">Utilizador</label>
            <input id="xt-user" class="input-field" type="text" required autocomplete="username">
          </div>
          <div class="field-group">
            <label class="field-label" for="xt-pass">Palavra-passe</label>
            <div class="password-wrap">
              <input id="xt-pass" class="input-field" type="password" required autocomplete="current-password">
              <button type="button" class="password-toggle" id="xt-pass-eye" aria-label="Mostrar palavra-passe">👁</button>
            </div>
          </div>
          <button type="submit" class="btn btn-primary">Ligar</button>
        </form>
      </div>
    `;
  }
  if (draft.method === 'm3u_url') {
    return `
      <div class="onb-shell">
        <div class="onb-dots">${dotsHtml}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-onb-act="back-4">&lt; Voltar</button>
        <h1 class="page-title">Importar Link M3U</h1>
        <form id="onb-source-form" class="card-xl stack-md">
          <div class="field-group">
            <label class="field-label" for="m3u-name">Nome do perfil</label>
            <input id="m3u-name" class="input-field" type="text" required value="Lista M3U">
          </div>
          <div class="field-group">
            <label class="field-label" for="m3u-url">Link da lista (.m3u / .m3u8)</label>
            <input id="m3u-url" class="input-field" type="url" required placeholder="https://exemplo.com/lista.m3u">
          </div>
          <div class="field-group">
            <label class="field-label" for="m3u-epg">URL do guia EPG (opcional)</label>
            <input id="m3u-epg" class="input-field" type="url" placeholder="https://exemplo.com/epg.xml">
          </div>
          <button type="submit" class="btn btn-primary">Importar</button>
        </form>
      </div>
    `;
  }
  const fileLabel = draft.localFile
    ? `${draft.localFile.name} (${(draft.localFile.size / (1024 * 1024)).toFixed(2)} MB)`
    : 'Tocar para escolher ficheiro (.m3u / .m3u8)';
  return `
    <div class="onb-shell">
      <div class="onb-dots">${dotsHtml}</div>
      <button type="button" class="btn btn-ghost btn-sm" data-onb-act="back-4">&lt; Voltar</button>
      <h1 class="page-title">Importar Ficheiro Local</h1>
      <form id="onb-source-form" class="card-xl stack-md">
        <div class="field-group">
          <label class="field-label" for="file-name">Nome do perfil</label>
          <input id="file-name" class="input-field" type="text" required value="Ficheiro M3U">
        </div>
        <label class="dropzone" for="file-picker">
          <span>${escapeHtml(fileLabel)}</span>
          <input id="file-picker" class="hidden" type="file" accept=".m3u,.m3u8,text/plain">
        </label>
        <div class="field-group">
          <label class="field-label" for="file-epg">URL do guia EPG (opcional)</label>
          <input id="file-epg" class="input-field" type="url" placeholder="https://exemplo.com/epg.xml">
        </div>
        <button type="submit" class="btn btn-primary">Importar</button>
      </form>
    </div>
  `;
}

function bindMethodForm(container, draft, hasExistingProfiles, onProfileCreated, rerender) {
  container.querySelector('#xt-pass-eye')?.addEventListener('click', () => {
    const inp = container.querySelector('#xt-pass');
    if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  container.querySelector('#file-picker')?.addEventListener('change', async (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    draft.localFile = f;
    draft.localText = await f.text();
    rerender();
  });
  const form = container.querySelector('#onb-source-form');
  if (!form) return;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const profile = {
        id: uid('prof'),
        name: '',
        type: draft.method,
        createdAt: Date.now(),
        stats: { categories: 0, channels: 0, expDate: null },
        preferences: { theme: 'auto', streamFormat: 'm3u8', epgOffsetHours: 0 },
        tmdbToken: '',
        rdAddons: [],
        network: { wgConfig: '', wgSplitTunnel: true, proxyType: 'off', proxyHost: '', proxyPort: '', proxyUser: '', proxyPass: '' }
      };
      if (!hasExistingProfiles) {
        profile.preferences.sports = { version: 2, clubs: Array.from(draft.clubs), competitions: Array.from(draft.competitions), customTopics: [] };
      }

      if (draft.method === 'xtream') {
        profile.name = container.querySelector('#xt-name').value.trim() || 'Xtream';
        profile.serverUrl = container.querySelector('#xt-server').value.trim();
        profile.username = container.querySelector('#xt-user').value.trim();
        profile.password = container.querySelector('#xt-pass').value;
        showLoading('A ligar ao servidor Xtream...', 'A autenticar conta', 10);
        const auth = await authenticateXtream(profile.serverUrl, profile.username, profile.password);
        profile.epgUrl = auth.epgUrl;
        profile.stats.expDate = auth.expDate;
        await saveProfile(profile);
        const synced = await syncXtreamProfile(profile, (msg, pct) => showLoading('A sincronizar Xtream', msg, pct));
        profile.stats.categories = synced.categoriesCount;
        profile.stats.channels = synced.channelsCount;
        await saveProfile(profile);
      } else if (draft.method === 'm3u_url') {
        profile.name = container.querySelector('#m3u-name').value.trim() || 'Lista M3U';
        profile.m3uUrl = container.querySelector('#m3u-url').value.trim();
        profile.epgUrl = container.querySelector('#m3u-epg').value.trim();
        showLoading('A importar Link M3U...', 'A transferir lista', 10);
        await saveProfile(profile);
        const synced = await syncM3uUrlProfile(profile, (msg, pct) => showLoading('A importar M3U', msg, pct));
        profile.stats.categories = synced.categoriesCount;
        profile.stats.channels = synced.channelsCount;
        await saveProfile(profile);
      } else {
        if (!draft.localText) { showToast('Escolhe um ficheiro .m3u primeiro.'); return; }
        profile.name = container.querySelector('#file-name').value.trim() || 'Ficheiro M3U';
        profile.epgUrl = container.querySelector('#file-epg').value.trim();
        showLoading('A importar ficheiro local...', 'A analisar canais', 15);
        await saveProfile(profile);
        const synced = await syncM3uTextProfile(profile, draft.localText, (msg, pct) => showLoading('A importar ficheiro', msg, pct));
        profile.stats.categories = synced.categoriesCount;
        profile.stats.channels = synced.channelsCount;
        await saveProfile(profile);
      }

      hideLoading();
      showToast(`Perfil "${profile.name}" pronto!`);
      if (onProfileCreated) onProfileCreated(profile);
    } catch (err) {
      hideLoading();
      showToast(err.message || 'Falha ao configurar perfil.');
    }
  });
}
