(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const cfg = window.SESG_CONFIG || {};
  const DEFAULT_SLUG = String(cfg.TENANT_SLUG || 'mgrp').toLowerCase();

  const UF_OPTIONS = [
    { code: '11', sigla: 'RO', name: 'Rondônia' },
    { code: '12', sigla: 'AC', name: 'Acre' },
    { code: '13', sigla: 'AM', name: 'Amazonas' },
    { code: '14', sigla: 'RR', name: 'Roraima' },
    { code: '15', sigla: 'PA', name: 'Pará' },
    { code: '16', sigla: 'AP', name: 'Amapá' },
    { code: '17', sigla: 'TO', name: 'Tocantins' },
    { code: '21', sigla: 'MA', name: 'Maranhão' },
    { code: '22', sigla: 'PI', name: 'Piauí' },
    { code: '23', sigla: 'CE', name: 'Ceará' },
    { code: '24', sigla: 'RN', name: 'Rio Grande do Norte' },
    { code: '25', sigla: 'PB', name: 'Paraíba' },
    { code: '26', sigla: 'PE', name: 'Pernambuco' },
    { code: '27', sigla: 'AL', name: 'Alagoas' },
    { code: '28', sigla: 'SE', name: 'Sergipe' },
    { code: '29', sigla: 'BA', name: 'Bahia' },
    { code: '31', sigla: 'MG', name: 'Minas Gerais' },
    { code: '32', sigla: 'ES', name: 'Espírito Santo' },
    { code: '33', sigla: 'RJ', name: 'Rio de Janeiro' },
    { code: '35', sigla: 'SP', name: 'São Paulo' },
    { code: '41', sigla: 'PR', name: 'Paraná' },
    { code: '42', sigla: 'SC', name: 'Santa Catarina' },
    { code: '43', sigla: 'RS', name: 'Rio Grande do Sul' },
    { code: '50', sigla: 'MS', name: 'Mato Grosso do Sul' },
    { code: '51', sigla: 'MT', name: 'Mato Grosso' },
    { code: '52', sigla: 'GO', name: 'Goiás' },
    { code: '53', sigla: 'DF', name: 'Distrito Federal' }
  ];

  const SCOPE_LABELS = {
    brazil_states: 'Eleições presidenciais (Brasil · Estados)',
    president: 'Eleições presidenciais (Brasil · Estados)',
    state_municipalities: 'Governador (Estado · Municípios)',
    governor: 'Governador (Estado · Municípios)',
    municipality: 'Municipais (Município)',
    municipal: 'Municipais (Município)'
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  let sb = null;
  let user = null;
  let slug = DEFAULT_SLUG;
  let developer = false;
  let tenantAdmin = false;
  let elections = [];
  let offices = [];
  let booting = false;
  let currentAssignments = null;
  let currentBroadcastRow = null;

  // ESTADO DA VOTAÇÃO ASSISTIDA
  let assistedStatus = null;
  let assistedCandidates = [];
  let assistedReceipt = null;
  let assistedBusy = false;

  const say = message => {
    if ($('status')) $('status').textContent = message;
  };

  const show = (id, visible) => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !visible);
  };

  const setCardVisible = (formId, visible) => {
    const form = $(formId);
    const card = form?.closest('.card');
    if (card) card.classList.toggle('hidden', !visible);
  };

  const errorMessage = error => {
    const message = error?.message || error?.details || String(error || 'Erro desconhecido');
    say('Erro: ' + message);
    console.error('[SES-G]', error);
    alert(message);
  };

  async function rpc(name, args = {}) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }

  function userName() {
    return user?.user_metadata?.global_name ||
      user?.user_metadata?.full_name ||
      user?.user_metadata?.name ||
      user?.email ||
      user?.id ||
      'Usuário';
  }

  function clearTenantView(message = 'Selecione uma comunidade.') {
    if ($('tenantTitle')) $('tenantTitle').textContent = '';
    if ($('tenantStats')) $('tenantStats').textContent = '';

    if ($('electionSelect')) {
      $('electionSelect').innerHTML = '<option value="">Selecione</option>';
    }

    if ($('candidateOffice')) $('candidateOffice').innerHTML = '';
    if ($('candidateList')) $('candidateList').innerHTML = '';
    if ($('electionDetail')) $('electionDetail').textContent = message;
    if ($('results')) $('results').textContent = '';
    show('broadcastSettingsCard', false);
    currentBroadcastRow = null;
    currentAssignments = null;

    clearAssistedVoting();
  }

  function ufLabel(code) {
    const found = UF_OPTIONS.find(u => String(u.code) === String(code));
    return found ? `${found.sigla} — ${found.name}` : String(code || '—');
  }

  function officeLabel(officeId) {
    if (!officeId) return 'Ordem padrão do cargo';
    const found = offices.find(o => String(o.id) === String(officeId));
    return found ? `${found.display_order}. ${found.name}` : String(officeId);
  }

  function renderBroadcastSummary(row) {
    const box = $('bcastConfigSummary');
    const delBtn = $('deleteBroadcastSettingsBtn');
    if (!box) return;

    if (!row || (!row.map_scope && row.map_enabled === undefined && !row.state_code && !row.municipality_code && !row.start_office_id)) {
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="color:#f79009;">Nenhuma configuração salva para esta eleição</strong>
          <span style="font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(247,144,9,.16);color:#f79009;font-weight:700;">PADRÃO</span>
        </div>
        <div style="opacity:.8;margin-top:4px;font-size:12px;">A transmissão usará mapa habilitado (Brasil · Estados) e ordem padrão dos cargos até você salvar.</div>
      `;
      if (delBtn) delBtn.disabled = true;
      return;
    }

    const enabled = row.map_enabled !== false;
    const scope = row.map_scope || 'brazil_states';
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <strong style="color:#12b76a;">Configuração salva na eleição</strong>
        <span style="font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(18,183,106,.16);color:#12b76a;font-weight:700;">SALVA</span>
      </div>
      <div style="font-size:13px;line-height:1.55;">
        <div><b>Mapa:</b> ${enabled ? 'Habilitado' : 'Desabilitado'}</div>
        <div><b>Território:</b> ${esc(SCOPE_LABELS[scope] || scope)}</div>
        <div><b>Estado (UF):</b> ${row.state_code ? esc(ufLabel(row.state_code)) : '—'}</div>
        <div><b>Código IBGE:</b> ${row.municipality_code ? esc(row.municipality_code) : '—'}</div>
        <div><b>Cargo inicial:</b> ${esc(officeLabel(row.start_office_id))}</div>
      </div>
    `;
    if (delBtn) delBtn.disabled = false;
  }

  function fillBroadcastFields(row) {
    if ($('bcastMapEnabled')) $('bcastMapEnabled').value = row?.map_enabled === false ? 'false' : 'true';
    if ($('bcastMapScope')) {
      const scope = row?.map_scope || 'brazil_states';
      $('bcastMapScope').value = ['brazil_states', 'state_municipalities', 'municipality'].includes(scope)
        ? scope
        : 'brazil_states';
    }
    if ($('bcastStateCode')) $('bcastStateCode').value = row?.state_code || '';
    if ($('bcastMunicipalityCode')) $('bcastMunicipalityCode').value = row?.municipality_code || '';
    if ($('bcastStartOffice')) $('bcastStartOffice').value = row?.start_office_id || '';
  }

  function ensureBroadcastSettingsCard() {
    if ($('broadcastSettingsCard')) return;
    const electionSelect = $('electionSelect');
    const card = electionSelect?.closest('.card');
    if (!card) return;

    const section = document.createElement('section');
    section.id = 'broadcastSettingsCard';
    section.className = 'hidden';
    section.style.cssText = `
      margin:20px 0;
      padding:18px;
      border:1px solid #cbd5e1;
      border-radius:12px;
      background:rgba(16,43,73,0.04);
    `;

    section.innerHTML = `
      <h3 style="margin-top:0;">Configurações da transmissão (apuracao.html)</h3>
      <div id="bcastConfigSummary" style="margin-bottom:14px;padding:12px 14px;border-radius:10px;border:1px solid #cbd5e1;background:rgba(15,23,42,0.04);">
        Verificando configuração salva...
      </div>
      <div class="formgrid">
        <label>
          Mapa eleitoral
          <select id="bcastMapEnabled">
            <option value="true">Habilitado</option>
            <option value="false">Desabilitado</option>
          </select>
        </label>
        <label>
          Tipo de território (IBGE)
          <select id="bcastMapScope">
            <option value="brazil_states">Eleições presidenciais (Brasil · Estados)</option>
            <option value="state_municipalities">Governador (Estado · Municípios)</option>
            <option value="municipality">Municipais (Município)</option>
          </select>
        </label>
        <label>
          Estado (UF)
          <select id="bcastStateCode">
            <option value="">Selecione o estado</option>
            ${UF_OPTIONS.map(u => `<option value="${u.code}">${u.sigla} — ${u.name}</option>`).join('')}
          </select>
        </label>
        <label>
          Código IBGE do município (quando aplicável)
          <input id="bcastMunicipalityCode" placeholder="Ex.: 3106200">
        </label>
        <label>
          Cargo inicial da transmissão
          <select id="bcastStartOffice">
            <option value="">Ordem padrão do cargo</option>
          </select>
        </label>
      </div>
      <small style="display:block;opacity:.75;margin-top:8px;">
        Duração fixa: 120 segundos por cargo. Mapa ilustrativo e proporcional aos votos (não representa localização real).
      </small>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
        <button type="button" id="saveBroadcastSettingsBtn">Salvar configurações da transmissão</button>
        <button type="button" id="editBroadcastSettingsBtn" class="secondary">Editar / recarregar</button>
        <button type="button" id="deleteBroadcastSettingsBtn" class="danger" disabled>Excluir configuração</button>
      </div>
    `;

    const actions = card.querySelector('.actions');
    if (actions) {
      actions.insertAdjacentElement('beforebegin', section);
    } else {
      card.appendChild(section);
    }

    $('saveBroadcastSettingsBtn')?.addEventListener('click', saveBroadcastSettings);
    $('editBroadcastSettingsBtn')?.addEventListener('click', () => {
      const electionId = $('electionSelect')?.value;
      if (!electionId) return;
      loadBroadcastSettings(electionId).then(() => {
        $('bcastMapScope')?.focus();
        say('Campos carregados para edição.');
      });
    });
    $('deleteBroadcastSettingsBtn')?.addEventListener('click', deleteBroadcastSettings);
  }

  async function loadBroadcastSettings(electionId) {
    ensureBroadcastSettingsCard();
    const mayManage = developer || tenantAdmin;
    show('broadcastSettingsCard', Boolean(electionId && mayManage));
    if (!electionId || !mayManage) return;

    currentAssignments = null;
    currentBroadcastRow = null;

    if ($('bcastStartOffice')) {
      $('bcastStartOffice').innerHTML =
        '<option value="">Ordem padrão do cargo</option>' +
        offices.map(o => `<option value="${esc(o.id)}">${esc(o.display_order)}. ${esc(o.name)}</option>`).join('');
    }

    let row = null;
    try {
      const data = await rpc('sesg_get_broadcast_settings', { p_election: electionId });
      row = Array.isArray(data) ? data[0] : data;
    } catch {
      row = null;
    }

    currentBroadcastRow = row && typeof row === 'object' ? row : null;
    if (currentBroadcastRow?.territory_assignments) {
      currentAssignments = currentBroadcastRow.territory_assignments;
    }

    fillBroadcastFields(currentBroadcastRow);
    renderBroadcastSummary(currentBroadcastRow);
  }

  async function saveBroadcastSettings() {
    const electionId = $('electionSelect')?.value;
    if (!electionId) return alert('Selecione uma eleição.');

    const btn = $('saveBroadcastSettingsBtn');
    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Salvando...';
      }

      const payload = {
        p_election: electionId,
        p_map_enabled: $('bcastMapEnabled')?.value !== 'false',
        p_map_scope: $('bcastMapScope')?.value || 'brazil_states',
        p_state_code: $('bcastStateCode')?.value || null,
        p_municipality_code: $('bcastMunicipalityCode')?.value.trim() || null,
        p_start_office: $('bcastStartOffice')?.value || null,
        p_assignments: currentAssignments || {}
      };

      await rpc('sesg_save_broadcast_settings', payload);

      await loadBroadcastSettings(electionId);
      alert('Configurações da transmissão salvas com sucesso!');
      say('Configurações da transmissão atualizadas.');
    } catch (error) {
      errorMessage(error);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Salvar configurações da transmissão';
      }
    }
  }

  async function deleteBroadcastSettings() {
    const electionId = $('electionSelect')?.value;
    if (!electionId) return alert('Selecione uma eleição.');
    if (!confirm('Deseja realmente excluir a configuração salva da transmissão desta eleição?\n\nEla voltará ao padrão automático.')) return;

    const btn = $('deleteBroadcastSettingsBtn');
    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Excluindo...';
      }

      let deleted = false;
      try {
        await rpc('sesg_delete_broadcast_settings', { p_election: electionId });
        deleted = true;
      } catch {
        const { error } = await sb
          .from('broadcast_settings')
          .delete()
          .eq('election_id', electionId);
        if (error) throw error;
        deleted = true;
      }

      if (deleted) {
        currentAssignments = null;
        currentBroadcastRow = null;
        await loadBroadcastSettings(electionId);
        alert('Configuração da transmissão excluída com sucesso!');
        say('Configuração da transmissão removida.');
      }
    } catch (error) {
      errorMessage(error);
    } finally {
      if (btn) {
        btn.textContent = 'Excluir configuração';
        btn.disabled = !currentBroadcastRow;
      }
    }
  }

  async function checkAccess() {
    developer = !!(await rpc('sesg_is_developer'));

    if (developer) {
      tenantAdmin = true;
      return;
    }

    slug = DEFAULT_SLUG;

    const tenant = await rpc('sesg_panel_tenant', { p_slug: slug });
    if (!tenant) {
      throw new Error('Comunidade não encontrada ou sem permissão de gestão.');
    }

    const { data: tenantRow, error } = await sb
      .from('tenants')
      .select('id,name,slug')
      .eq('slug', slug)
      .single();

    if (error) throw error;

    tenantAdmin = !!(await rpc('sesg_is_admin', { p_tenant: tenantRow.id }));

    if ($('tenantSelect')) {
      $('tenantSelect').innerHTML =
        `<option value="${esc(slug)}">${esc(tenantRow.name)}</option>`;
      $('tenantSelect').value = slug;
      $('tenantSelect').disabled = true;
    }

    if ($('tenantTitle')) $('tenantTitle').textContent = `${tenantRow.name} · ${tenantRow.slug}`;
    if ($('tenantStats')) {
      $('tenantStats').textContent = `${tenant.elections ?? 0} eleição(ões) · ${tenant.members ?? 0} membro(s)`;
    }
  }

  async function loadTenants() {
    const rows = await rpc('sesg_list_tenants');
    const list = rows || [];

    if ($('tenantList')) {
      $('tenantList').innerHTML = list.map(t =>
        `<div class="resultrow"><b>${esc(t.name)}</b> · ${esc(t.slug)} · ${t.active ? 'Ativo' : 'Inativo'}</div>`
      ).join('') || 'Nenhuma comunidade cadastrada.';
    }

    if ($('tenantSelect')) {
      $('tenantSelect').innerHTML = list.map(t =>
        `<option value="${esc(t.slug)}">${esc(t.name)}</option>`
      ).join('');

      if (list.some(t => t.slug === slug)) {
        $('tenantSelect').value = slug;
      } else if (list.length) {
        slug = list[0].slug;
        $('tenantSelect').value = slug;
      }
    }
  }

  async function loadTenant() {
    if (developer) {
      slug = $('tenantSelect')?.value || slug || DEFAULT_SLUG;
    }

    const tenant = await rpc('sesg_panel_tenant', { p_slug: slug });

    if ($('tenantTitle')) $('tenantTitle').textContent = `${tenant.name} · ${tenant.slug}`;
    if ($('tenantStats')) {
      $('tenantStats').textContent = `${tenant.elections ?? 0} eleição(ões) · ${tenant.members ?? 0} membro(s)`;
    }

    await loadElections();
  }

  async function loadElections(keepId = null) {
    elections = (await rpc('sesg_list_elections', { p_slug: slug })) || [];

    const select = $('electionSelect');
    if (!select) return;

    select.innerHTML =
      '<option value="">Selecione uma eleição</option>' +
      elections.map(e =>
        `<option value="${esc(e.id)}">${esc(e.name)} — ${esc(e.status)}</option>`
      ).join('');

    const selected = keepId && elections.some(e => e.id === keepId)
      ? keepId
      : (elections[0]?.id || '');

    select.value = selected;

    if (selected) {
      await loadElection();
    } else {
      clearTenantView('Nenhuma eleição cadastrada nesta comunidade.');
    }
  }

  async function loadElection() {
    const id = $('electionSelect')?.value;
    clearAssistedVoting();

    if (!id) {
      clearTenantView('Selecione uma eleição.');
      return;
    }

    const { data, error } = await sb
      .from('election_offices')
      .select('id,name,display_order,seats,active')
      .eq('election_id', id)
      .eq('active', true)
      .order('display_order');

    if (error) throw error;
    offices = data || [];

    if ($('candidateOffice')) {
      $('candidateOffice').innerHTML = offices.map(o =>
        `<option value="${esc(o.id)}">${esc(o.name)}</option>`
      ).join('');
    }

    if ($('electionDetail')) {
      const mayDeleteOffice = developer || tenantAdmin;
      $('electionDetail').innerHTML = offices.map(o =>
        `<div class="resultrow">
          <b>${Number(o.display_order)}. ${esc(o.name)}</b> · ${Number(o.seats)} vaga(s)
          ${mayDeleteOffice ? `
            <button type="button" data-delete-office="${esc(o.id)}" data-office-name="${esc(o.name)}"
              style="margin-left:12px;background:#b42318;color:white;border:0;padding:6px 10px;border-radius:5px;cursor:pointer;">
              🗑️ Excluir cargo
            </button>` : ''}
        </div>`
      ).join('') || 'Adicione cargos à eleição.';
    }

    document.querySelectorAll('[data-delete-office]').forEach(button => {
      button.addEventListener('click', async () => {
        const officeId = button.dataset.deleteOffice;
        const officeName = button.dataset.officeName;
        const electionId = $('electionSelect')?.value;
        if (!confirm(`Deseja realmente excluir o cargo "${officeName}"?\n\nOs candidatos cadastrados neste cargo também serão excluídos.`)) return;

        try {
          button.disabled = true;
          button.textContent = 'Excluindo...';
          await rpc('sesg_delete_office', { p_election: electionId, p_office: officeId });
          alert('Cargo excluído com sucesso!');
          await loadElection();
          say('Cargo removido da eleição.');
        } catch (error) {
          errorMessage(error);
          button.disabled = false;
          button.textContent = '🗑️ Excluir cargo';
        }
      });
    });

    await loadCandidates();
    await loadBroadcastSettings(id);

    const election = elections.find(e => e.id === id);
    const status = election?.status;
    const mayManage = developer || tenantAdmin;

    let broadcastButton = $('broadcastButton');
    if (!broadcastButton && $('electionSelect')) {
      broadcastButton = document.createElement('button');
      broadcastButton.id = 'broadcastButton';
      broadcastButton.type = 'button';
      broadcastButton.textContent = '📺 APURAR VOTAÇÃO';
      broadcastButton.style.cssText = 'margin:12px 8px;padding:13px 20px;background:#1570ef;color:white;border:0;border-radius:8px;font-weight:bold;cursor:pointer;';
      $('electionSelect').insertAdjacentElement('afterend', broadcastButton);
    }

    if (broadcastButton) {
      broadcastButton.classList.toggle('hidden', !(mayManage && ['voting_closed', 'published'].includes(status)));
      broadcastButton.onclick = async () => {
        const electionId = $('electionSelect').value;
        if (!electionId) return;
        const url = new URL('apuracao.html', location.href);
        url.searchParams.set('id', electionId);
        window.open(url.toString(), '_blank');
        try {
          await navigator.clipboard.writeText(url.toString());
          alert('Transmissão aberta! Link público copiado.');
        } catch {
          prompt('Copie o link público da apuração:', url.toString());
        }
      };
    }

    let runoffButton = $('createRunoffButton');
    if (!runoffButton && $('electionSelect')) {
      runoffButton = document.createElement('button');
      runoffButton.id = 'createRunoffButton';
      runoffButton.type = 'button';
      runoffButton.textContent = '⚔️ Criar 2º turno';
      runoffButton.style.cssText = 'margin:12px 8px;padding:13px 20px;background:#b58b35;color:#101827;border:0;border-radius:8px;font-weight:bold;cursor:pointer;';
      $('electionSelect').insertAdjacentElement('afterend', runoffButton);

      runoffButton.addEventListener('click', async () => {
        const electionId = $('electionSelect')?.value;
        if (!electionId) return;
        const currentElection = elections.find(e => e.id === electionId);
        const suggested = (currentElection?.name || 'Eleição') + ' — 2º Turno';
        const customName = prompt(
          'Nome da eleição do 2º turno:\n\n(Ela será criada como RASCUNHO e NÃO abrirá automaticamente para os eleitores.)',
          suggested
        );
        if (customName === null) return;

        try {
          runoffButton.disabled = true;
          runoffButton.textContent = 'Criando 2º turno...';
          const result = await rpc('sesg_create_runoff_election', {
            p_source_election: electionId,
            p_name: customName.trim() || null
          });
          alert(
            `2º turno criado em RASCUNHO com sucesso!\n\n` +
            `${result.offices ?? 0} cargo(s) e ${result.candidates ?? 0} candidato(s) copiados.\n` +
            `Quando chegar a data da votação, clique em "Abrir votação".`
          );
          await loadElections(result.election_id || null);
          say('2º turno criado em rascunho.');
        } catch (error) {
          errorMessage(error);
        } finally {
          runoffButton.disabled = false;
          runoffButton.textContent = '⚔️ Criar 2º turno';
        }
      });
    }

    if (runoffButton) {
      runoffButton.classList.toggle('hidden', !(mayManage && ['voting_closed', 'published'].includes(status)));
    }

    setCardVisible('officeForm', mayManage);
    setCardVisible('candidateForm', mayManage);

    const allowed = {
      draft: ['open'],
      scheduled: ['open'],
      open: ['paused', 'voting_closed'],
      paused: ['open', 'voting_closed'],
      voting_closed: ['published'],
      published: []
    };

    document.querySelectorAll('[data-state]').forEach(button => {
      button.classList.toggle('hidden', !mayManage);
      const target = button.dataset.state;
      button.disabled = !(allowed[status] || []).includes(target);
    });

    let reopenButton = $('reopenElectionButton');
    if (!reopenButton && $('electionSelect')) {
      reopenButton = document.createElement('button');
      reopenButton.id = 'reopenElectionButton';
      reopenButton.type = 'button';
      reopenButton.textContent = 'REABRIR ELEIÇÃO';
      reopenButton.style.marginTop = '12px';
      $('electionSelect').insertAdjacentElement('afterend', reopenButton);

      reopenButton.addEventListener('click', async () => {
        const electionId = $('electionSelect')?.value;
        if (!electionId) return;
        if (!confirm('Deseja realmente reabrir esta eleição?\n\nOs votos anteriores serão preservados.')) return;
        try {
          await rpc('sesg_reopen_election', { p_election: electionId });
          alert('Eleição reaberta com sucesso!');
          await loadElections(electionId);
          say('Eleição reaberta.');
        } catch (error) {
          errorMessage(error);
        }
      });
    }

    if (reopenButton) {
      reopenButton.classList.toggle('hidden', !(mayManage && ['voting_closed', 'published'].includes(status)));
    }

    if (['voting_closed', 'published'].includes(status)) {
      try {
        const rows = await rpc('sesg_results', { p_election: id });
        renderResults(rows || []);
      } catch {
        if ($('results')) $('results').textContent = 'Apuração indisponível para este perfil.';
      }
    } else if ($('results')) {
      $('results').textContent = 'A apuração será liberada conforme as regras de fechamento e publicação.';
    }

    if (developer) updateAssistedElection();
  }

  function renderResults(rows) {
    if (!$('results')) return;
    if (!rows.length) {
      $('results').innerHTML = '<h3>Apuração</h3><p>Nenhum voto registrado.</p>';
      return;
    }

    const groups = new Map();
    rows.forEach(row => {
      const key = row.office_id || row.office_name;
      if (!groups.has(key)) groups.set(key, { name: row.office_name, rows: [] });
      groups.get(key).rows.push(row);
    });

    $('results').innerHTML = '<h3>Apuração</h3>' + [...groups.values()].map(group =>
      `<section class="resultrow"><b>${esc(group.name)}</b>` +
      group.rows.map(row => `<div>${esc(row.candidate_name || 'Votos brancos/nulos')} — ${Number(row.votes || 0)} voto(s)</div>`).join('') +
      '</section>'
    ).join('');
  }

  async function loadCandidates() {
    const ids = offices.map(o => o.id);
    if (!$('candidateList')) return;
    if (!ids.length) {
      $('candidateList').innerHTML = '<p>Nenhum cargo cadastrado nesta eleição.</p>';
      return;
    }

    const { data, error } = await sb
      .from('candidates')
      .select('id,office_id,number,name,party,photo_url,active')
      .in('office_id', ids)
      .eq('active', true)
      .order('number');

    if (error) throw error;
    const rows = data || [];
    const grouped = offices.map(office => ({
      office,
      candidates: rows.filter(candidate => candidate.office_id === office.id)
    }));

    $('candidateList').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin:15px 0;">
        <h3 style="margin:0;">Candidatos da eleição</h3>
        <span class="badge">${rows.length} candidato(s) cadastrado(s)</span>
      </div>
      ${grouped.map(({ office, candidates }) => `
        <section style="margin:18px 0;padding:18px;border:1px solid #d0d5dd;border-radius:12px;background:rgba(128,128,128,0.04);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid #d0d5dd;">
            <div>
              <span style="font-size:11px;font-weight:bold;letter-spacing:1px;opacity:.7;">CARGO EM DISPUTA</span>
              <h3 style="margin:4px 0;">${esc(office.name)}</h3>
            </div>
            <span class="badge">${candidates.length} candidato(s)</span>
          </div>
          ${candidates.length ? candidates.map(c => `
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px;margin:10px 0;background:rgba(128,128,128,0.08);border-radius:9px;">
              ${c.photo_url
                ? `<img src="${esc(c.photo_url)}" alt="Foto de ${esc(c.name)}" style="width:65px;height:65px;object-fit:cover;border-radius:9px;" onerror="this.style.display='none'">`
                : `<div style="width:65px;height:65px;display:flex;align-items:center;justify-content:center;border-radius:9px;background:rgba(128,128,128,0.15);font-size:11px;font-weight:bold;">SEM FOTO</div>`}
              <div style="flex:1;min-width:160px;">
                <strong style="font-size:17px;">${esc(c.number)} — ${esc(c.name)}</strong>
                <div style="margin-top:5px;">${esc(c.party || 'Partido não informado')}</div>
                <small style="opacity:.7;">Concorrendo a: ${esc(office.name)}</small>
              </div>
              ${(developer || tenantAdmin)
                ? `<button type="button" data-delete-candidate="${esc(c.id)}" style="background:#b42318;color:white;border:0;padding:9px 13px;border-radius:7px;cursor:pointer;">Excluir</button>`
                : ''}
            </div>
          `).join('') : '<p style="opacity:.7;">Nenhum candidato cadastrado para este cargo.</p>'}
        </section>
      `).join('')}
    `;

    document.querySelectorAll('[data-delete-candidate]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Deseja realmente excluir este candidato?')) return;
        try {
          button.disabled = true;
          button.textContent = 'Excluindo...';
          await rpc('sesg_delete_candidate', { p_candidate: button.dataset.deleteCandidate });
          await loadCandidates();
          say('Candidato excluído com sucesso.');
        } catch (error) {
          errorMessage(error);
          button.disabled = false;
          button.textContent = 'Excluir';
        }
      });
    });
  }

  // VOTAÇÃO ASSISTIDA
  function setupAssistedVoting() {
    if (!developer || !$('developerArea') || $('assistedVotingCard')) return;
    const card = document.createElement('section');
    card.id = 'assistedVotingCard';
    card.style.cssText = 'margin:22px 0;padding:22px;border:2px solid #b58b35;border-radius:14px;background:linear-gradient(145deg,#101b2b,#18283b);color:#fff;';
    card.innerHTML = `
      <h2 style="margin:5px 0;">🗳️ Votação assistida</h2>
      <div id="assistedNotice" style="margin-top:12px;padding:12px;border-left:3px solid #d9b76b;background:rgba(255,255,255,.07);font-size:13px;">
        Utilize esta ferramenta somente com a autorização expressa do eleitor.
      </div>
      <label for="assistedTitle">Número do título eleitoral</label>
      <input id="assistedTitle" type="text" inputmode="numeric" placeholder="Digite o número do título" autocomplete="off">
      <button id="assistedSearchButton" type="button" style="margin-top:12px;background:#b58b35;color:#101b2b;">🔎 PESQUISAR ELEITOR</button>
      <div id="assistedStatus" style="display:none;margin-top:12px;"></div>
      <div id="assistedVotingArea" style="display:none;margin-top:12px;">
        <label for="assistedOffice">Selecione o cargo</label>
        <select id="assistedOffice"><option value="">Selecione um cargo</option></select>
        <div id="assistedOfficeStatus"></div>
        <div id="assistedChoiceArea" style="display:none;">
          <label for="assistedChoice">Escolha informada pelo eleitor</label>
          <select id="assistedChoice"><option value="">Selecione o candidato</option></select>
          <button id="assistedConfirmButton" type="button" style="margin-top:12px;background:#b58b35;color:#101b2b;">CONFIRMAR E REGISTRAR VOTO</button>
        </div>
      </div>
      <div id="assistedReceipt" style="display:none;margin-top:16px;padding:16px;background:#fff;color:#101828;border-radius:9px;"></div>
    `;
    $('developerArea').appendChild(card);

    $('assistedSearchButton').addEventListener('click', searchAssistedVoter);
    $('assistedTitle').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); searchAssistedVoter(); }
    });
    $('assistedOffice').addEventListener('change', loadAssistedOffice);
    $('assistedConfirmButton').addEventListener('click', confirmAssistedVote);
  }

  function clearAssistedVoting() {
    assistedStatus = null;
    assistedCandidates = [];
    assistedReceipt = null;
    assistedBusy = false;
    if ($('assistedTitle')) $('assistedTitle').value = '';
    if ($('assistedStatus')) { $('assistedStatus').innerHTML = ''; $('assistedStatus').style.display = 'none'; }
    if ($('assistedVotingArea')) $('assistedVotingArea').style.display = 'none';
    if ($('assistedOffice')) $('assistedOffice').innerHTML = '<option value="">Selecione um cargo</option>';
    if ($('assistedOfficeStatus')) $('assistedOfficeStatus').innerHTML = '';
    if ($('assistedChoiceArea')) $('assistedChoiceArea').style.display = 'none';
    if ($('assistedChoice')) $('assistedChoice').innerHTML = '<option value="">Selecione o candidato</option>';
    if ($('assistedReceipt')) { $('assistedReceipt').innerHTML = ''; $('assistedReceipt').style.display = 'none'; }
  }

  function updateAssistedElection() {
    if (!developer || !$('assistedVotingCard')) return;
    const electionId = $('electionSelect')?.value;
    const election = elections.find(e => e.id === electionId);
    const isOpen = election?.status === 'open';
    if ($('assistedNotice')) {
      $('assistedNotice').textContent = isOpen
        ? 'Utilize esta ferramenta somente com a autorização expressa do eleitor.'
        : 'Esta eleição não está aberta. A votação assistida só funciona quando o estado for ABERTA.';
    }
    if ($('assistedTitle')) $('assistedTitle').disabled = !isOpen;
    if ($('assistedSearchButton')) $('assistedSearchButton').disabled = !isOpen;
  }

  async function searchAssistedVoter() {
    if (!developer) return alert('Acesso exclusivo ao desenvolvedor.');
    const electionId = $('electionSelect')?.value;
    const titleNumber = $('assistedTitle')?.value.trim();
    if (!electionId || !titleNumber) return alert('Selecione uma eleição e informe o título.');

    try {
      $('assistedSearchButton').disabled = true;
      const result = await rpc('sesg_assisted_voter_status', { p_election: electionId, p_title_number: titleNumber });
      if (!result || result.ok === false) throw new Error(result?.message || 'Eleitor não encontrado.');
      assistedStatus = result;
      const voterOffices = Array.isArray(result.offices) ? result.offices : [];

      $('assistedStatus').style.display = 'block';
      $('assistedStatus').innerHTML = `<b>${esc(result.display_name || 'Eleitor')}</b> · Título: ${esc(result.title_number || titleNumber)}`;
      $('assistedVotingArea').style.display = 'block';
      $('assistedOffice').innerHTML = '<option value="">Selecione um cargo</option>' + voterOffices.map(o =>
        `<option value="${esc(o.office_id)}">${esc(o.office_name || o.name)}${o.voted ? ' — JÁ VOTOU' : ' — PENDENTE'}</option>`
      ).join('');
    } catch (error) {
      errorMessage(error);
    } finally {
      $('assistedSearchButton').disabled = false;
    }
  }

  async function loadAssistedOffice() {
    const officeId = $('assistedOffice')?.value;
    $('assistedChoiceArea').style.display = 'none';
    $('assistedOfficeStatus').innerHTML = '';
    if (!officeId || !assistedStatus) return;

    const office = assistedStatus.offices?.find(o => o.office_id === officeId);
    if (!office) return;
    if (office.voted) {
      $('assistedOfficeStatus').textContent = 'Este eleitor já votou neste cargo.';
      return;
    }

    const { data, error } = await sb.from('candidates').select('id,number,name,party,active').eq('office_id', officeId).eq('active', true).order('number');
    if (error) return errorMessage(error);
    assistedCandidates = data || [];
    $('assistedChoice').innerHTML =
      '<option value="">Selecione o candidato</option>' +
      assistedCandidates.map(c => `<option value="${esc(c.number)}">${esc(c.number)} — ${esc(c.name)}</option>`).join('') +
      '<option value="BRANCO">VOTO EM BRANCO</option>';
    $('assistedChoiceArea').style.display = 'block';
  }

  async function confirmAssistedVote() {
    if (!developer || assistedBusy) return;
    const electionId = $('electionSelect')?.value;
    const titleNumber = $('assistedTitle')?.value.trim();
    const officeId = $('assistedOffice')?.value;
    const choice = $('assistedChoice')?.value;
    if (!electionId || !titleNumber || !officeId || !choice) return alert('Preencha todos os campos.');

    const office = assistedStatus?.offices?.find(o => o.office_id === officeId);
    if (!office || office.voted) return alert('Cargo inválido ou já votado.');
    if (!confirm('Confirmar e registrar voto assistido?')) return;

    try {
      assistedBusy = true;
      const result = await rpc('sesg_assisted_cast_one', { p_election: electionId, p_title_number: titleNumber, p_office: officeId, p_choice: choice });
      if (!result || result.ok === false) throw new Error(result?.message || 'Falha ao registrar voto.');
      office.voted = true;
      $('assistedChoiceArea').style.display = 'none';
      $('assistedReceipt').style.display = 'block';
      $('assistedReceipt').innerHTML = `<b>COMPROVANTE REGISTRADO</b><p>Cargo: ${esc(office.office_name || office.name)} · Escolha: ${esc(choice)}</p>`;
      say('Voto assistido registrado.');
    } catch (error) {
      errorMessage(error);
    } finally {
      assistedBusy = false;
    }
  }

  function bindForms() {
    $('tenantSelect')?.addEventListener('change', () => loadTenant().catch(errorMessage));

    $('tenantForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        await rpc('sesg_create_tenant', {
          p_name: $('tenantName').value.trim(),
          p_slug: $('tenantSlug').value.toLowerCase().trim()
        });
        $('tenantForm').reset();
        await loadTenants();
        await loadTenant();
        say('Comunidade cadastrada.');
      } catch (error) { errorMessage(error); }
    });

    $('memberForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        await rpc('sesg_set_member_by_discord', {
          p_slug: slug,
          p_discord_id: $('memberUid').value.trim(),
          p_role: $('memberRole').value,
          p_permissions: {}
        });
        $('memberForm').reset();
        alert('Acesso atualizado com sucesso.');
      } catch (error) { errorMessage(error); }
    });

    $('searchVoters')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        const term = $('voterTerm').value.trim();
        if (!term) throw new Error('Digite um número de título, nome ou UID.');
        const rows = await rpc('sesg_search_voters', { p_slug: slug, p_term: term });
        $('voterResults').innerHTML = (rows || []).map(row =>
          `<div class="resultrow"><b>${esc(row.title_number)} — ${esc(row.display_name)}</b><br>UID: ${esc(row.discord_user_id)}</div>`
        ).join('') || 'Nenhum eleitor encontrado.';
      } catch (error) { errorMessage(error); }
    });

    $('electionForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        await rpc('sesg_create_election', {
          p_slug: slug,
          p_name: $('electionName').value.trim(),
          p_description: $('electionDescription').value.trim()
        });
        $('electionForm').reset();
        await loadElections();
        say('Eleição criada.');
      } catch (error) { errorMessage(error); }
    });

    $('electionSelect')?.addEventListener('change', () => loadElection().catch(errorMessage));

    $('officeForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        const electionId = $('electionSelect').value;
        if (!electionId) throw new Error('Selecione uma eleição.');
        await rpc('sesg_add_office', {
          p_election: electionId,
          p_name: $('officeName').value.trim(),
          p_order: Number($('officeOrder').value),
          p_seats: Number($('officeSeats').value)
        });
        $('officeForm').reset();
        await loadElection();
        say('Cargo adicionado.');
      } catch (error) { errorMessage(error); }
    });

    $('candidateForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      try {
        const officeId = $('candidateOffice').value;
        if (!officeId) throw new Error('Cadastre ou selecione um cargo.');

        let photo = $('candidatePhoto')?.value.trim() || null;
        const file = $('candidateFile')?.files?.[0];
        if (file) {
          const allowed = ['image/jpeg', 'image/png', 'image/webp'];
          if (!allowed.includes(file.type)) throw new Error('A foto deve ser JPG, PNG ou WEBP.');
          if (file.size > 5 * 1024 * 1024) throw new Error('A foto deve ter no máximo 5 MB.');
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const path = `${slug}/${$('electionSelect').value}/${crypto.randomUUID()}-${safeName}`;
          const { error } = await sb.storage.from('sesg-candidate-photos').upload(path, file, { contentType: file.type, upsert: false });
          if (error) throw error;
          photo = sb.storage.from('sesg-candidate-photos').getPublicUrl(path).data.publicUrl;
        }

        await rpc('sesg_add_candidate', {
          p_office: officeId,
          p_number: $('candidateNumber').value.trim(),
          p_name: $('candidateName').value.trim(),
          p_party: $('candidateParty').value.trim() || null,
          p_photo: photo,
          p_running_mate: null
        });
        $('candidateForm').reset();
        await loadCandidates();
        say('Candidato cadastrado.');
      } catch (error) { errorMessage(error); }
    });

    document.querySelectorAll('[data-state]').forEach(button => {
      button.addEventListener('click', async () => {
        const electionId = $('electionSelect')?.value;
        if (!electionId) return alert('Selecione uma eleição.');
        if (!confirm(`Confirma alterar o estado para "${button.dataset.state}"?`)) return;
        try {
          await rpc('sesg_set_election_status', { p_election: electionId, p_status: button.dataset.state });
          await loadElections(electionId);
          say('Situação da eleição atualizada.');
        } catch (error) { errorMessage(error); }
      });
    });
  }

  function setupDeleteElectionButton() {
    const electionSelect = $('electionSelect');
    if (!electionSelect || $('deleteElectionButton')) return;
    const deleteButton = document.createElement('button');
    deleteButton.id = 'deleteElectionButton';
    deleteButton.type = 'button';
    deleteButton.textContent = '🗑️ Excluir eleição';
    deleteButton.style.cssText = 'margin:10px 0;padding:11px 18px;border:none;border-radius:7px;background:#b42318;color:white;font-weight:bold;cursor:pointer;';
    electionSelect.insertAdjacentElement('afterend', deleteButton);

    deleteButton.addEventListener('click', async () => {
      const electionId = electionSelect.value;
      if (!electionId) return alert('Selecione uma eleição primeiro.');
      if (!confirm('ATENÇÃO: excluir definitivamente esta eleição e seus dados?')) return;
      try {
        deleteButton.disabled = true;
        await rpc('sesg_delete_election', { p_slug: slug, p_election: electionId });
        alert('Eleição excluída com sucesso!');
        await loadElections();
      } catch (error) {
        errorMessage(error);
      } finally {
        deleteButton.disabled = false;
      }
    });
  }

  async function boot() {
    if (booting) return;
    booting = true;

    try {
      if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
        say('Configuração do Supabase ausente. Confira o config.js.');
        return;
      }

      if (!sb) {
        sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
          auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
        });

        sb.auth.onAuthStateChange((_event, session) => {
          user = session?.user || null;
          if (user) {
            boot();
          } else {
            show('panel', false);
            show('login', true);
            show('logout', false);
            say('Entre com sua conta Discord.');
          }
        });
      }

      const { data: sessionData, error: sessionError } = await sb.auth.getSession();
      if (sessionError) throw sessionError;
      user = sessionData.session?.user || null;

      if (!user) {
        show('login', true);
        show('logout', false);
        show('panel', false);
        say('Entre com sua conta Discord.');
        return;
      }

      show('login', false);
      show('logout', true);
      if ($('who')) $('who').textContent = userName();
      say('Verificando suas permissões...');

      await checkAccess();

      show('panel', true);
      show('developerArea', developer);

      if ($('roleTitle')) {
        $('roleTitle').textContent = developer ? 'Console do Desenvolvedor' : (tenantAdmin ? 'Painel do Administrador' : 'Painel de Gestão');
      }
      if ($('roleBadge')) {
        $('roleBadge').textContent = developer ? 'DESENVOLVEDOR' : (tenantAdmin ? 'ADMINISTRADOR' : 'AUXILIAR');
      }

      setCardVisible('tenantForm', developer);
      setCardVisible('memberForm', developer);
      setCardVisible('electionForm', developer || tenantAdmin);

      if (developer) {
        setupAssistedVoting();
        await loadTenants();
        if ($('tenantSelect')) $('tenantSelect').disabled = false;
      }

      await loadTenant();
      say('Painel carregado com sucesso.');
    } catch (error) {
      show('panel', false);
      say('Não foi possível abrir o painel: ' + (error?.message || error));
      console.error('[SES-G boot]', error);
    } finally {
      booting = false;
    }
  }

  $('login')?.addEventListener('click', async () => {
    try {
      if (!sb) throw new Error('O sistema ainda está inicializando. Atualize a página.');
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'discord',
        options: { redirectTo: location.origin + location.pathname }
      });
      if (error) throw error;
    } catch (error) { errorMessage(error); }
  });

  $('logout')?.addEventListener('click', async () => {
    try {
      if (sb) await sb.auth.signOut();
      location.reload();
    } catch (error) { errorMessage(error); }
  });

  bindForms();
  setupDeleteElectionButton();

  function setupAdminTabsAndDiplomacy() {
    const panel = $('panel');
    if (!panel || $('diplomacyAdminCard')) return;

    const devArea = $('developerArea');
    const panels = {
      gestao: [...panel.querySelectorAll(':scope > .card'), ...(devArea ? [...devArea.querySelectorAll(':scope > .card')] : [])],
      diplomacao: [],
      assistida: []
    };

    const dipCard = document.createElement('section');
    dipCard.id = 'diplomacyAdminCard';
    dipCard.className = 'card hidden';
    dipCard.innerHTML = `
      <h2>🎓 Diplomação (Cadastro Manual)</h2>
      <form id="diplomaForm" class="formgrid">
        <label>Código (uso ilimitado)<input id="dipCode" placeholder="Ex: DIP-2026-EDU" required></label>
        <label>Nome do eleito<input id="dipName" placeholder="Eduardo Almeida" required></label>
        <label>Cargo<input id="dipOffice" placeholder="Prefeito de Belo Horizonte - MG" required></label>
        <label>Eleição<input id="dipElection" value="Eleição 04/2026"></label>
        <label>Imagem do diploma (JPG/PNG/WEBP)<input id="dipFile" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <label>Ou URL pública da imagem<input id="dipUrl" type="url" placeholder="https://..."></label>
        <button type="submit">Gerar / Salvar diploma</button>
      </form>
      <div id="diplomaAdminFeedback" style="margin-top:12px;"></div>
    `;
    panel.appendChild(dipCard);
    panels.diplomacao.push(dipCard);

    const bindTabs = () => {
      const assistedCard = $('assistedVotingCard');
      panels.assistida = assistedCard ? [assistedCard] : [];

      document.querySelectorAll('[data-admin-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.adminTab;
          if ((target === 'diplomacao' || target === 'assistida') && !developer) {
            return alert('Aba restrita ao desenvolvedor.');
          }
          document.querySelectorAll('[data-admin-tab]').forEach(b => b.classList.toggle('active', b === btn));

          panels.gestao.forEach(el => el.classList.toggle('hidden', target !== 'gestao'));
          panels.diplomacao.forEach(el => el.classList.toggle('hidden', target !== 'diplomacao'));
          panels.assistida.forEach(el => el.classList.toggle('hidden', target !== 'assistida'));

          if (target === 'gestao') {
            show('developerArea', developer);
          }
        });
      });
    };

    const origBoot = boot;
    setTimeout(bindTabs, 300);

    $('diplomaForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      if (!developer) return alert('Apenas desenvolvedor.');

      try {
        let imageUrl = $('dipUrl')?.value.trim() || '';
        const file = $('dipFile')?.files?.[0];

        if (file) {
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const path = `diplomas/${Date.now()}-${safeName}`;
          const { error } = await sb.storage.from('sesg-diplomas').upload(path, file, {
            contentType: file.type,
            upsert: true
          });
          if (error) throw error;
          imageUrl = sb.storage.from('sesg-diplomas').getPublicUrl(path).data.publicUrl;
        }

        if (!imageUrl) throw new Error('Envie uma imagem ou informe a URL pública.');

        const saved = await rpc('sesg_create_diploma', {
          p_code: $('dipCode').value.trim().toUpperCase(),
          p_candidate_name: $('dipName').value.trim(),
          p_office: $('dipOffice').value.trim(),
          p_image_url: imageUrl,
          p_election_label: $('dipElection').value.trim() || 'Eleição 04/2026'
        });

        $('diplomaAdminFeedback').innerHTML = `
          <div class="resultrow">
            <b>Diploma salvo!</b> Código: <code>${esc(saved.code)}</code> — ${esc(saved.candidate_name)}
          </div>
        `;
        $('diplomaForm').reset();
        $('dipElection').value = 'Eleição 04/2026';
      } catch (error) {
        errorMessage(error);
      }
    });
  }

  setupAdminTabsAndDiplomacy();
  boot();
})();
