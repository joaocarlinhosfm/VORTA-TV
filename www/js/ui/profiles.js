import { deleteProfile, saveProfile } from '../core/db.js';
import { syncXtreamProfile, syncM3uUrlProfile } from '../services/iptv-client.js';
import { escapeHtml, getInitials } from '../core/utils.js';
import { state, showConfirmModal, showLoading, hideLoading, showToast } from './ui-state.js';

function profileTypeLabel(type) {
  if (type === 'xtream') return 'Xtream Codes';
  if (type === 'm3u_url') return 'Link M3U';
  return 'Ficheiro M3U';
}

export function renderProfilesScreen(container, { onBackToTv, onAddNew, onSelectProfile, onProfilesChanged }) {
  const hasActive = Boolean(state.activeProfile);
  container.innerHTML = `
    <div class="onb-shell">
      <div class="row-between">
        ${hasActive ? '<button type="button" class="btn btn-ghost btn-sm" data-prof-act="back">&lt; Voltar à TV</button>' : '<span></span>'}
        <button type="button" class="btn btn-primary" data-prof-act="add">Adicionar lista</button>
      </div>
      <h1 class="page-title">Perfis</h1>
      <div class="stack-md">
        ${state.profiles.map((p) => {
          const exp = p.stats?.expDate ? ` · Validade ${new Date(p.stats.expDate).toLocaleDateString('pt-PT')}` : '';
          const statsText = `${p.stats?.categories || 0} categorias · ${p.stats?.channels || 0} canais${exp}`;
          return `
            <div class="profile-item" data-profile-card="${escapeHtml(p.id)}">
              <button type="button" class="row-gap-12" data-prof-open="${escapeHtml(p.id)}">
                <span class="avatar-circle">${escapeHtml(getInitials(p.name))}</span>
                <span class="settings-row-text">
                  <span class="settings-row-title">${escapeHtml(p.name)}</span>
                  <span class="settings-row-sub">${escapeHtml(profileTypeLabel(p.type))} · ${escapeHtml(statsText)}</span>
                </span>
              </button>
              <div class="row-gap-8">
                ${p.type !== 'm3u_file' ? `<button type="button" class="btn btn-secondary btn-sm" data-prof-sync="${escapeHtml(p.id)}">Sincronizar</button>` : ''}
                <button type="button" class="btn btn-danger btn-sm" data-prof-del="${escapeHtml(p.id)}">Eliminar</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  container.onclick = async (ev) => {
    const act = ev.target.closest('[data-prof-act]')?.dataset.profAct;
    if (act === 'back' && onBackToTv) { onBackToTv(); return; }
    if (act === 'add' && onAddNew) { onAddNew(); return; }
    const openId = ev.target.closest('[data-prof-open]')?.dataset.profOpen;
    if (openId && onSelectProfile) {
      const target = state.profiles.find((p) => p.id === openId);
      if (target) onSelectProfile(target);
      return;
    }
    const syncId = ev.target.closest('[data-prof-sync]')?.dataset.profSync;
    if (syncId) {
      const target = state.profiles.find((p) => p.id === syncId);
      if (!target) return;
      try {
        showLoading(`A sincronizar ${target.name}`, 'A atualizar lista', 10);
        const res = target.type === 'xtream'
          ? await syncXtreamProfile(target, (m, pct) => showLoading(`A sincronizar ${target.name}`, m, pct))
          : await syncM3uUrlProfile(target, (m, pct) => showLoading(`A sincronizar ${target.name}`, m, pct));
        target.stats = { ...target.stats, categories: res.categoriesCount, channels: res.channelsCount };
        await saveProfile(target);
        hideLoading();
        showToast('Lista sincronizada com sucesso.');
        if (onProfilesChanged) await onProfilesChanged();
      } catch (err) {
        hideLoading();
        showToast(err.message || 'Erro ao sincronizar.');
      }
      return;
    }
    const delId = ev.target.closest('[data-prof-del]')?.dataset.profDel;
    if (delId) {
      const target = state.profiles.find((p) => p.id === delId);
      if (!target) return;
      showConfirmModal({
        title: `Eliminar "${target.name}"?`,
        description: 'Todos os canais, categorias e credenciais cifradas deste perfil serão removidos.',
        confirmLabel: 'Eliminar',
        danger: true,
        onConfirm: async () => {
          await deleteProfile(target.id);
          showToast('Perfil eliminado.');
          if (onProfilesChanged) await onProfilesChanged();
        }
      });
    }
  };
}
