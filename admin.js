(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const cfg = window.SESG_CONFIG || {};
  const DEFAULT_SLUG = String(cfg.TENANT_SLUG || 'mgrp').toLowerCase();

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

    clearAssistedVoting();
  }

  async function checkAccess() {
    developer = !!(await rpc('sesg_is_developer'));

    if (developer) {
      tenantAdmin = true;
      return;
    }

    slug = DEFAULT_SLUG;

    const tenant = await rpc('sesg_panel_tenant', {
      p_slug: slug
    });

    if (!tenant) {
      throw new Error('Comunidade não encontrada ou sem permissão de gestão.');
    }

    const { data: tenantRow, error } = await sb
      .from('tenants')
      .select('id,name,slug')
      .eq('slug', slug)
      .single();

    if (error) throw error;

    tenantAdmin = !!(await rpc('sesg_is_admin', {
      p_tenant: tenantRow.id
    }));

    if ($('tenantSelect')) {
      $('tenantSelect').innerHTML =
        `<option value="${esc(slug)}">${esc(tenantRow.name)}</option>`;

      $('tenantSelect').value = slug;
      $('tenantSelect').disabled = true;
    }

    if ($('tenantTitle')) {
      $('tenantTitle').textContent = `${tenantRow.name} · ${tenantRow.slug}`;
    }

    if ($('tenantStats')) {
      $('tenantStats').textContent =
        `${tenant.elections ?? 0} eleição(ões) · ${tenant.members ?? 0} membro(s)`;
    }
  }

  async function loadTenants() {
    const rows = await rpc('sesg_list_tenants');
    const list = rows || [];

    if ($('tenantList')) {
      $('tenantList').innerHTML = list.map(t =>
        `<div class="resultrow">
          <b>${esc(t.name)}</b> · ${esc(t.slug)} ·
          ${t.active ? 'Ativo' : 'Inativo'}
        </div>`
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

    const tenant = await rpc('sesg_panel_tenant', {
      p_slug: slug
    });

    if ($('tenantTitle')) {
      $('tenantTitle').textContent = `${tenant.name} · ${tenant.slug}`;
    }

    if ($('tenantStats')) {
      $('tenantStats').textContent =
        `${tenant.elections ?? 0} eleição(ões) · ${tenant.members ?? 0} membro(s)`;
    }

    await loadElections();
  }

  async function loadElections(keepId = null) {
    elections = (await rpc('sesg_list_elections', {
      p_slug: slug
    })) || [];

    const select = $('electionSelect');
    if (!select) return;

    select.innerHTML =
      '<option value="">Selecione uma eleição</option>' +
      elections.map(e =>
        `<option value="${esc(e.id)}">
          ${esc(e.name)} — ${esc(e.status)}
        </option>`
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

    // EXIBIÇÃO DOS CARGOS E BOTÃO DE EXCLUSÃO

    if ($('electionDetail')) {
      const mayDeleteOffice = developer || tenantAdmin;

      $('electionDetail').innerHTML = offices.map(o =>
        `<div class="resultrow">
          <b>${Number(o.display_order)}. ${esc(o.name)}</b> ·
          ${Number(o.seats)} vaga(s)

          ${mayDeleteOffice ? `
            <button
              type="button"
              data-delete-office="${esc(o.id)}"
              data-office-name="${esc(o.name)}"
              style="
                margin-left:12px;
                background:#b42318;
                color:white;
                border:0;
                padding:6px 10px;
                border-radius:5px;
                cursor:pointer;
              ">
              🗑️ Excluir cargo
            </button>
          ` : ''}
        </div>`
      ).join('') || 'Adicione cargos à eleição.';
    }

    document.querySelectorAll('[data-delete-office]').forEach(button => {
      button.addEventListener('click', async () => {
        const officeId = button.dataset.deleteOffice;
        const officeName = button.dataset.officeName;
        const electionId = $('electionSelect')?.value;

        if (!confirm(
          `Deseja realmente excluir o cargo "${officeName}"?\n\n` +
          `Os candidatos cadastrados neste cargo também serão excluídos.\n\n` +
          `Esta operação não poderá ser desfeita.`
        )) {
          return;
        }

        try {
          button.disabled = true;
          button.textContent = 'Excluindo...';

          await rpc('sesg_delete_office', {
            p_election: electionId,
            p_office: officeId
          });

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

    const election = elections.find(e => e.id === id);
    const status = election?.status;
    const mayManage = developer || tenantAdmin;

    // TRANSMISSÃO PÚBLICA DA APURAÇÃO

    let broadcastButton = $('broadcastButton');

    if (!broadcastButton && $('electionSelect')) {
      broadcastButton = document.createElement('button');
      broadcastButton.id = 'broadcastButton';
      broadcastButton.type = 'button';
      broadcastButton.textContent = '📺 APURAR VOTAÇÃO';

      broadcastButton.style.cssText = `
        margin:12px 8px;
        padding:13px 20px;
        background:#1570ef;
        color:white;
        border:0;
        border-radius:8px;
        font-weight:bold;
        cursor:pointer;
      `;

      $('electionSelect').insertAdjacentElement('afterend', broadcastButton);
    }

    if (broadcastButton) {
      broadcastButton.classList.toggle(
        'hidden',
        !(mayManage && ['voting_closed', 'published'].includes(status))
      );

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

    setCardVisible('officeForm', mayManage);
    setCardVisible('candidateForm', mayManage);

    // CONTROLE DOS ESTADOS DA ELEIÇÃO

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

    // BOTÃO DE REABERTURA

    let reopenButton = $('reopenElectionButton');

    if (!reopenButton && $('electionSelect')) {
      reopenButton = document.createElement('button');

      reopenButton.id = 'reopenElectionButton';
      reopenButton.type = 'button';
      reopenButton.textContent = 'REABRIR ELEIÇÃO';
      reopenButton.style.marginTop = '12px';

      $('electionSelect').insertAdjacentElement(
        'afterend',
        reopenButton
      );

      reopenButton.addEventListener('click', async () => {
        const electionId = $('electionSelect')?.value;

        if (!electionId) return;

        if (!confirm(
          'Deseja realmente reabrir esta eleição?\n\n' +
          'Os votos anteriores serão preservados. ' +
          'Eleitores que já votaram em determinado cargo não poderão votar novamente nele.'
        )) {
          return;
        }

        try {
          await rpc('sesg_reopen_election', {
            p_election: electionId
          });

          alert('Eleição reaberta com sucesso!');

          await loadElections(electionId);

          say('Eleição reaberta.');

        } catch (error) {
          errorMessage(error);
        }
      });
    }

    if (reopenButton) {
      reopenButton.classList.toggle(
        'hidden',
        !(mayManage && ['voting_closed', 'published'].includes(status))
      );
    }

    // APURAÇÃO

    if (['voting_closed', 'published'].includes(status)) {
      try {
        const rows = await rpc('sesg_results', {
          p_election: id
        });

        renderResults(rows || []);

      } catch (error) {
        if ($('results')) {
          $('results').textContent = 'Apuração indisponível para este perfil.';
        }
      }

    } else if ($('results')) {
      $('results').textContent =
        'A apuração será liberada conforme as regras de fechamento e publicação.';
    }

    // ATUALIZA O MÓDULO DE VOTAÇÃO ASSISTIDA

    if (developer) {
      updateAssistedElection();
    }
  }

  // RESULTADOS

  function renderResults(rows) {
    if (!$('results')) return;

    if (!rows.length) {
      $('results').innerHTML =
        '<h3>Apuração</h3><p>Nenhum voto registrado.</p>';
      return;
    }

    const groups = new Map();

    rows.forEach(row => {
      const key = row.office_id || row.office_name;

      if (!groups.has(key)) {
        groups.set(key, {
          name: row.office_name,
          rows: []
        });
      }

      groups.get(key).rows.push(row);
    });

    $('results').innerHTML =
      '<h3>Apuração</h3>' +
      [...groups.values()].map(group =>
        `<section class="resultrow">
          <b>${esc(group.name)}</b>
          ${group.rows.map(row =>
            `<div>
              ${esc(row.candidate_name || 'Votos brancos/nulos')} —
              ${Number(row.votes || 0)} voto(s)
            </div>`
          ).join('')}
        </section>`
      ).join('');
  }

  // CANDIDATOS AGRUPADOS POR CARGO

  async function loadCandidates() {
    const ids = offices.map(o => o.id);

    if (!$('candidateList')) return;

    if (!ids.length) {
      $('candidateList').innerHTML =
        '<p>Nenhum cargo cadastrado nesta eleição.</p>';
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
      candidates: rows.filter(candidate =>
        candidate.office_id === office.id
      )
    }));

    const totalCandidates = rows.length;

    $('candidateList').innerHTML = `
      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        flex-wrap:wrap;
        gap:10px;
        margin:15px 0;
      ">
        <h3 style="margin:0;">Candidatos da eleição</h3>
        <span class="badge">
          ${totalCandidates} candidato(s) cadastrado(s)
        </span>
      </div>

      ${grouped.map(({ office, candidates }) => `
        <section style="
          margin:18px 0;
          padding:18px;
          border:1px solid #d0d5dd;
          border-radius:12px;
          background:rgba(128,128,128,0.04);
        ">

          <div style="
            display:flex;
            justify-content:space-between;
            align-items:center;
            flex-wrap:wrap;
            gap:10px;
            margin-bottom:14px;
            padding-bottom:12px;
            border-bottom:1px solid #d0d5dd;
          ">
            <div>
              <span style="
                font-size:11px;
                font-weight:bold;
                letter-spacing:1px;
                opacity:.7;
              ">CARGO EM DISPUTA</span>

              <h3 style="margin:4px 0;">
                ${esc(office.name)}
              </h3>
            </div>

            <span class="badge">
              ${candidates.length} candidato(s)
            </span>
          </div>

          ${
            candidates.length
              ? candidates.map(c => `
                <div style="
                  display:flex;
                  align-items:center;
                  gap:14px;
                  flex-wrap:wrap;
                  padding:12px;
                  margin:10px 0;
                  background:rgba(128,128,128,0.08);
                  border-radius:9px;
                ">

                  ${
                    c.photo_url
                      ? `<img
                          src="${esc(c.photo_url)}"
                          alt="Foto de ${esc(c.name)}"
                          style="
                            width:65px;
                            height:65px;
                            object-fit:cover;
                            border-radius:9px;
                          "
                          onerror="this.style.display='none'"
                        >`
                      : `<div style="
                          width:65px;
                          height:65px;
                          display:flex;
                          align-items:center;
                          justify-content:center;
                          border-radius:9px;
                          background:rgba(128,128,128,0.15);
                          font-size:11px;
                          font-weight:bold;
                        ">SEM FOTO</div>`
                  }

                  <div style="flex:1;min-width:160px;">
                    <strong style="font-size:17px;">
                      ${esc(c.number)} — ${esc(c.name)}
                    </strong>

                    <div style="margin-top:5px;">
                      ${esc(c.party || 'Partido não informado')}
                    </div>

                    <small style="opacity:.7;">
                      Concorrendo a: ${esc(office.name)}
                    </small>
                  </div>

                  ${
                    developer || tenantAdmin
                      ? `<button
                          type="button"
                          data-delete-candidate="${esc(c.id)}"
                          style="
                            background:#b42318;
                            color:white;
                            border:0;
                            padding:9px 13px;
                            border-radius:7px;
                            cursor:pointer;
                          "
                        >Excluir</button>`
                      : ''
                  }

                </div>
              `).join('')
              : `<p style="opacity:.7;">
                  Nenhum candidato cadastrado para este cargo.
                </p>`
          }

        </section>
      `).join('')}
    `;

    document.querySelectorAll('[data-delete-candidate]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Deseja realmente excluir este candidato?')) return;

        try {
          button.disabled = true;
          button.textContent = 'Excluindo...';

          await rpc('sesg_delete_candidate', {
            p_candidate: button.dataset.deleteCandidate
          });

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

  // =====================================================
  // VOTAÇÃO ASSISTIDA — EXCLUSIVA DO DESENVOLVEDOR
  // =====================================================

  function setupAssistedVoting() {
    if (!developer || !$('developerArea')) return;

    if ($('assistedVotingCard')) return;

    const card = document.createElement('section');
    card.id = 'assistedVotingCard';

    card.style.cssText = `
      margin:22px 0;
      padding:22px;
      border:2px solid #b58b35;
      border-radius:14px;
      background:linear-gradient(145deg,#101b2b,#18283b);
      color:#fff;
      box-shadow:0 8px 25px rgba(0,0,0,.18);
    `;

    card.innerHTML = `
      <style>
        #assistedVotingCard input,
        #assistedVotingCard select {
          box-sizing:border-box;
          width:100%;
          padding:12px;
          border:1px solid #667085;
          border-radius:7px;
          background:#fff;
          color:#101828;
          margin-top:7px;
          font-size:15px;
        }

        #assistedVotingCard label {
          display:block;
          margin-top:15px;
          font-weight:600;
        }

        #assistedVotingCard button {
          border:0;
          border-radius:7px;
          padding:12px 17px;
          font-weight:bold;
          cursor:pointer;
        }

        #assistedVotingCard button:disabled {
          opacity:.55;
          cursor:not-allowed;
        }

        #assistedSearchButton,
        #assistedConfirmButton {
          background:#b58b35;
          color:#101b2b;
          margin-top:15px;
        }

        #assistedPrintButton {
          background:#fff;
          color:#101b2b;
          margin-top:12px;
        }

        #assistedStatus {
          margin-top:15px;
          padding:12px;
          border-radius:8px;
          background:rgba(255,255,255,.08);
          line-height:1.6;
        }

        #assistedOfficeStatus {
          margin-top:15px;
        }

        #assistedReceipt {
          display:none;
          margin-top:20px;
          padding:18px;
          border-radius:9px;
          background:#fff;
          color:#101828;
        }

        #assistedReceipt h3 {
          margin-top:0;
        }

        .assisted-office-row {
          padding:10px;
          margin:7px 0;
          border-radius:7px;
          background:rgba(255,255,255,.08);
        }

        .assisted-voted {
          color:#fca5a5;
          font-weight:bold;
        }

        .assisted-not-voted {
          color:#86efac;
          font-weight:bold;
        }
      </style>

      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
        flex-wrap:wrap;
      ">
        <div>
          <div style="
            color:#d9b76b;
            font-size:11px;
            letter-spacing:2px;
            font-weight:bold;
          ">FERRAMENTA RESTRITA</div>

          <h2 style="margin:5px 0;">
            🗳️ Votação assistida
          </h2>

          <p style="margin:0;opacity:.8;font-size:13px;">
            Registro individual de voto por cargo.
          </p>
        </div>

        <span style="
          padding:7px 11px;
          border:1px solid #b58b35;
          border-radius:20px;
          color:#e8cb8c;
          font-size:11px;
          font-weight:bold;
        ">DESENVOLVEDOR</span>
      </div>

      <div style="
        margin-top:17px;
        padding:12px;
        border-left:3px solid #d9b76b;
        background:rgba(255,255,255,.07);
        font-size:13px;
        line-height:1.6;
      ">
        Utilize esta ferramenta somente com a autorização expressa do eleitor.
        O operador terá acesso à escolha registrada. Confirme a identidade
        do eleitor antes de continuar.
      </div>

      <label for="assistedTitle">
        Número do título eleitoral
      </label>

      <input
        id="assistedTitle"
        type="text"
        inputmode="numeric"
        placeholder="Digite o número do título"
        autocomplete="off"
      >

      <button id="assistedSearchButton" type="button">
        🔎 PESQUISAR ELEITOR
      </button>

      <div id="assistedStatus" style="display:none;"></div>

      <div id="assistedVotingArea" style="display:none;">

        <label for="assistedOffice">
          Selecione o cargo
        </label>

        <select id="assistedOffice">
          <option value="">Selecione um cargo</option>
        </select>

        <div id="assistedOfficeStatus"></div>

        <div id="assistedChoiceArea" style="display:none;">

          <label for="assistedChoice">
            Escolha informada pelo eleitor
          </label>

          <select id="assistedChoice">
            <option value="">Selecione o candidato</option>
          </select>

          <button id="assistedConfirmButton" type="button">
            CONFIRMAR E REGISTRAR VOTO
          </button>
        </div>
      </div>

      <div id="assistedReceipt"></div>
    `;

    $('developerArea').appendChild(card);

    $('assistedSearchButton').addEventListener('click', searchAssistedVoter);

    $('assistedTitle').addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        searchAssistedVoter();
      }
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
    if ($('assistedStatus')) {
      $('assistedStatus').innerHTML = '';
      $('assistedStatus').style.display = 'none';
    }
    if ($('assistedVotingArea')) {
      $('assistedVotingArea').style.display = 'none';
    }
    if ($('assistedOffice')) {
      $('assistedOffice').innerHTML = '<option value="">Selecione um cargo</option>';
    }
    if ($('assistedOfficeStatus')) $('assistedOfficeStatus').innerHTML = '';
    if ($('assistedChoiceArea')) $('assistedChoiceArea').style.display = 'none';
    if ($('assistedChoice')) {
      $('assistedChoice').innerHTML = '<option value="">Selecione o candidato</option>';
    }
    if ($('assistedReceipt')) {
      $('assistedReceipt').innerHTML = '';
      $('assistedReceipt').style.display = 'none';
    }
  }

  function updateAssistedElection() {
    if (!developer) return;

    const card = $('assistedVotingCard');
    if (!card) return;

    const electionId = $('electionSelect')?.value;
    const election = elections.find(e => e.id === electionId);

    const status = election?.status;

    const title = card.querySelector('h2');

    if (title) {
      title.textContent = '🗳️ Votação assistida';
    }

    const notice = card.querySelector('div[style*="border-left"]');

    if (notice) {
      if (status !== 'open') {
        notice.innerHTML =
          '<b>Esta eleição não está aberta.</b> A votação assistida só funciona quando o estado da eleição for ABERTA.';
      } else {
        notice.innerHTML =
          'Utilize esta ferramenta somente com a autorização expressa do eleitor. O operador terá acesso à escolha registrada. Confirme a identidade do eleitor antes de continuar.';
      }
    }

    const disabled = status !== 'open';

    if ($('assistedTitle')) $('assistedTitle').disabled = disabled;
    if ($('assistedSearchButton')) $('assistedSearchButton').disabled = disabled;

    if (disabled && $('assistedStatus')) {
      $('assistedStatus').style.display = 'block';
      $('assistedStatus').textContent =
        'A votação assistida está indisponível porque esta eleição não está aberta.';
    }
  }

  async function searchAssistedVoter() {
    if (!developer) {
      alert('Acesso exclusivo ao desenvolvedor.');
      return;
    }

    const electionId = $('electionSelect')?.value;
    const titleNumber = $('assistedTitle')?.value.trim();

    if (!electionId) {
      alert('Selecione uma eleição primeiro.');
      return;
    }

    if (!titleNumber) {
      alert('Digite o número do título eleitoral.');
      return;
    }

    const election = elections.find(e => e.id === electionId);

    if (election?.status !== 'open') {
      alert('A votação desta eleição não está aberta.');
      return;
    }

    try {
      $('assistedSearchButton').disabled = true;
      $('assistedSearchButton').textContent = 'PESQUISANDO...';

      $('assistedStatus').style.display = 'block';
      $('assistedStatus').textContent = 'Consultando cadastro eleitoral...';

      $('assistedVotingArea').style.display = 'none';
      $('assistedReceipt').style.display = 'none';

      assistedReceipt = null;

      const result = await rpc('sesg_assisted_voter_status', {
        p_election: electionId,
        p_title_number: titleNumber
      });

      if (!result || result.ok === false) {
        throw new Error(result?.message || 'Eleitor não encontrado.');
      }

      if (result.election_status !== 'open') {
        throw new Error('A eleição não está aberta.');
      }

      assistedStatus = result;

      const voterName = result.display_name || 'Nome não informado';
      const voterTitle = result.title_number || titleNumber;
      const voterOffices = Array.isArray(result.offices) ? result.offices : [];

      $('assistedStatus').innerHTML = `
        <div style="color:#86efac;font-weight:bold;">
          ✓ ELEITOR ENCONTRADO
        </div>

        <div style="margin-top:8px;">
          <b>Nome:</b> ${esc(voterName)}<br>
          <b>Título:</b> ${esc(voterTitle)}
        </div>

        <div style="margin-top:14px;font-weight:bold;">
          Situação por cargo:
        </div>

        ${
          voterOffices.map(office => `
            <div class="assisted-office-row">
              ${esc(office.office_name || office.name)}
              —
              ${
                office.voted
                  ? '<span class="assisted-voted">JÁ VOTOU</span>'
                  : '<span class="assisted-not-voted">PENDENTE</span>'
              }
            </div>
          `).join('')
        }
      `;

      $('assistedVotingArea').style.display = 'block';

      $('assistedOffice').innerHTML =
        '<option value="">Selecione um cargo</option>' +
        voterOffices.map(office => `
          <option value="${esc(office.office_id)}">
            ${esc(office.office_name || office.name)}
            ${office.voted ? ' — JÁ VOTOU' : ' — PENDENTE'}
          </option>
        `).join('');

      $('assistedOfficeStatus').innerHTML = '';
      $('assistedChoiceArea').style.display = 'none';

    } catch (error) {
      assistedStatus = null;
      $('assistedStatus').innerHTML = `
        <span style="color:#fca5a5;font-weight:bold;">
          ${esc(error.message || 'Erro ao pesquisar eleitor.')}
        </span>
      `;
      $('assistedVotingArea').style.display = 'none';

    } finally {
      $('assistedSearchButton').disabled = false;
      $('assistedSearchButton').textContent = '🔎 PESQUISAR ELEITOR';
    }
  }

  async function loadAssistedOffice() {
    const officeId = $('assistedOffice')?.value;

    $('assistedChoiceArea').style.display = 'none';
    $('assistedOfficeStatus').innerHTML = '';
    $('assistedCandidates') && ($('assistedCandidates').innerHTML = '');

    if (!officeId || !assistedStatus) return;

    const office = assistedStatus.offices?.find(o =>
      o.office_id === officeId
    );

    if (!office) {
      $('assistedOfficeStatus').textContent = 'Cargo não encontrado.';
      return;
    }

    if (office.voted) {
      $('assistedOfficeStatus').innerHTML = `
        <div style="
          padding:13px;
          border-radius:8px;
          background:rgba(180,35,24,.2);
          color:#fca5a5;
          font-weight:bold;
        ">
          🔒 Este eleitor já votou neste cargo.
          <br>
          Não é permitido registrar outro voto para este cargo.
        </div>
      `;
      return;
    }

    try {
      $('assistedOfficeStatus').textContent = 'Carregando candidatos...';

      const { data, error } = await sb
        .from('candidates')
        .select('id,number,name,party,active')
        .eq('office_id', officeId)
        .eq('active', true)
        .order('number');

      if (error) throw error;

      assistedCandidates = data || [];

      $('assistedChoice').innerHTML =
        '<option value="">Selecione o candidato</option>' +
        assistedCandidates.map(candidate => `
          <option value="${esc(candidate.number)}">
            ${esc(candidate.number)} — ${esc(candidate.name)}
            ${candidate.party ? ' (' + esc(candidate.party) + ')' : ''}
          </option>
        `).join('') +
        '<option value="BRANCO">VOTO EM BRANCO</option>';

      $('assistedOfficeStatus').innerHTML = `
        <div style="
          padding:12px;
          border-radius:8px;
          background:rgba(21,128,61,.2);
          color:#86efac;
        ">
          ✓ Este eleitor ainda não votou neste cargo.
          <br>
          Confirme com o eleitor a opção escolhida antes de registrar.
        </div>
      `;

      $('assistedChoiceArea').style.display = 'block';

      if (!assistedCandidates.length) {
        $('assistedOfficeStatus').innerHTML += `
          <p style="color:#fca5a5;">
            Atenção: não há candidatos ativos cadastrados para este cargo.
            O voto em branco continua disponível.
          </p>
        `;
      }

    } catch (error) {
      $('assistedOfficeStatus').innerHTML = `
        <span style="color:#fca5a5;">
          ${esc(error.message || 'Não foi possível carregar os candidatos.')}
        </span>
      `;
    }
  }

  async function confirmAssistedVote() {
    if (!developer || assistedBusy) return;

    const electionId = $('electionSelect')?.value;
    const titleNumber = $('assistedTitle')?.value.trim();
    const officeId = $('assistedOffice')?.value;
    const choice = $('assistedChoice')?.value;

    if (!assistedStatus || !electionId || !titleNumber || !officeId) {
      alert('Pesquise um eleitor e selecione um cargo.');
      return;
    }

    if (!choice) {
      alert('Selecione um candidato ou voto em branco.');
      return;
    }

    const office = assistedStatus.offices?.find(o =>
      o.office_id === officeId
    );

    if (!office) {
      alert('Cargo inválido.');
      return;
    }

    if (office.voted) {
      alert('Este eleitor já votou neste cargo.');
      return;
    }

    const candidate = choice === 'BRANCO'
      ? null
      : assistedCandidates.find(c => String(c.number) === String(choice));

    if (choice !== 'BRANCO' && !candidate) {
      alert('O candidato selecionado não foi encontrado.');
      return;
    }

    const voterName = assistedStatus.display_name || 'Eleitor';
    const choiceName = candidate
      ? `${candidate.number} — ${candidate.name}`
      : 'VOTO EM BRANCO';

    const confirmed = confirm(
      'CONFIRMAÇÃO DO VOTO ASSISTIDO\n\n' +
      `Eleitor: ${voterName}\n` +
      `Título: ${titleNumber}\n` +
      `Cargo: ${office.office_name || office.name}\n` +
      `Escolha: ${choiceName}\n\n` +
      'Confirme que o eleitor autorizou este procedimento e informou esta escolha.\n\n' +
      'O voto será registrado definitivamente.'
    );

    if (!confirmed) return;

    try {
      assistedBusy = true;

      $('assistedConfirmButton').disabled = true;
      $('assistedConfirmButton').textContent = 'REGISTRANDO VOTO...';

      const result = await rpc('sesg_assisted_cast_one', {
        p_election: electionId,
        p_title_number: titleNumber,
        p_office: officeId,
        p_choice: choice
      });

      if (!result || result.ok === false) {
        throw new Error(result?.message || 'Não foi possível registrar o voto.');
      }

      // ATUALIZA SOMENTE O CARGO VOTADO

      office.voted = true;

      const selectedOption = [...$('assistedOffice').options].find(option =>
        option.value === officeId
      );

      if (selectedOption) {
        selectedOption.textContent =
          `${office.office_name || office.name} — JÁ VOTOU`;
      }

      $('assistedOfficeStatus').innerHTML = `
        <div style="
          padding:13px;
          border-radius:8px;
          background:rgba(21,128,61,.2);
          color:#86efac;
          font-weight:bold;
        ">
          ✓ Voto registrado com sucesso neste cargo.
          <br>
          Este cargo agora está bloqueado para novos votos deste eleitor.
          Os demais cargos continuam independentes.
        </div>
      `;

      $('assistedChoiceArea').style.display = 'none';

      assistedReceipt = {
        election: elections.find(e => e.id === electionId)?.name || 'Eleição',
        voter: voterName,
        title: titleNumber,
        office: office.office_name || office.name,
        choice: choiceName,
        receiptId: result.receipt_id || result.id || 'Registro confirmado',
        date: new Date().toLocaleString('pt-BR')
      };

      showAssistedReceipt(assistedReceipt);

      say('Voto assistido registrado com sucesso.');

    } catch (error) {
      errorMessage(error);

    } finally {
      assistedBusy = false;
      $('assistedConfirmButton').disabled = false;
      $('assistedConfirmButton').textContent = 'CONFIRMAR E REGISTRAR VOTO';
    }
  }

  function showAssistedReceipt(receipt) {
    const area = $('assistedReceipt');

    if (!area) return;

    area.style.display = 'block';

    area.innerHTML = `
      <div style="
        text-align:center;
        border-bottom:2px solid #b58b35;
        padding-bottom:12px;
        margin-bottom:14px;
      ">
        <div style="
          font-size:11px;
          letter-spacing:2px;
          font-weight:bold;
          color:#8a6a22;
        ">SES-G · SISTEMA ELEITORAL SIMULATIVO</div>

        <h3 style="margin:8px 0 3px;">
          COMPROVANTE DE VOTAÇÃO ASSISTIDA
        </h3>

        <small>Registro de voto por cargo</small>
      </div>

      <p><b>Eleição:</b> ${esc(receipt.election)}</p>
      <p><b>Eleitor:</b> ${esc(receipt.voter)}</p>
      <p><b>Título:</b> ${esc(receipt.title)}</p>
      <p><b>Cargo:</b> ${esc(receipt.office)}</p>
      <p><b>Escolha registrada:</b> ${esc(receipt.choice)}</p>
      <p><b>Data:</b> ${esc(receipt.date)}</p>
      <p><b>Identificação:</b> ${esc(receipt.receiptId)}</p>

      <div style="
        margin-top:15px;
        padding:10px;
        background:#ecfdf3;
        color:#027a48;
        border-radius:7px;
        text-align:center;
        font-weight:bold;
      ">
        VOTO REGISTRADO COM SUCESSO
      </div>

      <p style="
        margin-top:13px;
        font-size:11px;
        color:#667085;
        text-align:center;
      ">
        Este comprovante registra a operação de votação assistida.
        A divulgação da escolha depende da autorização do eleitor.
      </p>

      <button
        id="assistedPrintButton"
        type="button"
        style="
          width:100%;
          background:#101b2b;
          color:white;
        "
      >
        🖨️ IMPRIMIR / SALVAR EM PDF
      </button>
    `;

    $('assistedPrintButton').addEventListener('click', () => {
      printAssistedReceipt(receipt);
    });
  }

  function printAssistedReceipt(receipt) {
    const printWindow = window.open('', '_blank');

    if (!printWindow) {
      alert('O navegador bloqueou a janela de impressão. Permita pop-ups para este site.');
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="UTF-8">
        <title>Comprovante SES-G</title>

        <style>
          body {
            font-family:Arial,sans-serif;
            color:#101828;
            padding:35px;
            max-width:700px;
            margin:auto;
          }

          h1 {
            font-size:20px;
            text-align:center;
            margin-bottom:5px;
          }

          h2 {
            font-size:15px;
            text-align:center;
            margin-top:25px;
            border-bottom:2px solid #b58b35;
            padding-bottom:12px;
          }

          p {
            padding:9px 0;
            border-bottom:1px solid #ddd;
          }

          .success {
            margin-top:25px;
            padding:15px;
            background:#ecfdf3;
            color:#027a48;
            text-align:center;
            font-weight:bold;
          }

          .foot {
            margin-top:25px;
            font-size:11px;
            color:#667085;
            text-align:center;
          }

          @media print {
            body { padding:10px; }
          }
        </style>
      </head>

      <body>
        <h1>SES-G</h1>
        <div style="text-align:center;">
          SISTEMA ELEITORAL SIMULATIVO
        </div>

        <h2>COMPROVANTE DE VOTAÇÃO ASSISTIDA</h2>

        <p><b>Eleição:</b> ${esc(receipt.election)}</p>
        <p><b>Eleitor:</b> ${esc(receipt.voter)}</p>
        <p><b>Título:</b> ${esc(receipt.title)}</p>
        <p><b>Cargo:</b> ${esc(receipt.office)}</p>
        <p><b>Escolha registrada:</b> ${esc(receipt.choice)}</p>
        <p><b>Data:</b> ${esc(receipt.date)}</p>
        <p><b>Identificação:</b> ${esc(receipt.receiptId)}</p>

        <div class="success">
          VOTO REGISTRADO COM SUCESSO
        </div>

        <div class="foot">
          Comprovante de operação assistida.
          A divulgação da escolha depende da autorização do eleitor.
        </div>

        <script>
          window.onload = () => window.print();
        <\/script>
      </body>
      </html>
    `);

    printWindow.document.close();
  }

  // =====================================================
  // FORMULÁRIOS E EVENTOS
  // =====================================================

  function bindForms() {
    $('tenantSelect')?.addEventListener('change', () => {
      loadTenant().catch(errorMessage);
    });

    // CADASTRAR COMUNIDADE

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

      } catch (error) {
        errorMessage(error);
      }
    });

    // GERENCIAR EQUIPE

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

      } catch (error) {
        errorMessage(error);
      }
    });

    // PESQUISAR ELEITORES

    $('searchVoters')?.addEventListener('submit', async event => {
      event.preventDefault();

      try {
        const term = $('voterTerm').value.trim();

        if (!term) {
          throw new Error('Digite um número de título, nome ou UID.');
        }

        const rows = await rpc('sesg_search_voters', {
          p_slug: slug,
          p_term: term
        });

        $('voterResults').innerHTML = (rows || []).map(row =>
          `<div class="resultrow">
            <b>${esc(row.title_number)} — ${esc(row.display_name)}</b>
            <br>UID: ${esc(row.discord_user_id)}
            <br>${esc(row.election_name || 'Sem participação registrada')}
            ${row.voted_at
              ? ' · ' + new Date(row.voted_at).toLocaleString('pt-BR')
              : ''}
          </div>`
        ).join('') || 'Nenhum eleitor encontrado.';

      } catch (error) {
        errorMessage(error);
      }
    });

    // CRIAR ELEIÇÃO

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

      } catch (error) {
        errorMessage(error);
      }
    });

    $('electionSelect')?.addEventListener('change', () => {
      loadElection().catch(errorMessage);
    });

    // ADICIONAR CARGO

    $('officeForm')?.addEventListener('submit', async event => {
      event.preventDefault();

      try {
        const electionId = $('electionSelect').value;

        if (!electionId) {
          throw new Error('Selecione uma eleição.');
        }

        await rpc('sesg_add_office', {
          p_election: electionId,
          p_name: $('officeName').value.trim(),
          p_order: Number($('officeOrder').value),
          p_seats: Number($('officeSeats').value)
        });

        $('officeForm').reset();

        await loadElection();

        say('Cargo adicionado.');

      } catch (error) {
        errorMessage(error);
      }
    });

    // ADICIONAR CANDIDATO

    $('candidateForm')?.addEventListener('submit', async event => {
      event.preventDefault();

      try {
        const officeId = $('candidateOffice').value;

        if (!officeId) {
          throw new Error('Cadastre ou selecione um cargo.');
        }

        let photo = $('candidatePhoto')?.value.trim() || null;
        const file = $('candidateFile')?.files?.[0];

        if (file) {
          const allowed = [
            'image/jpeg',
            'image/png',
            'image/webp'
          ];

          if (!allowed.includes(file.type)) {
            throw new Error('A foto deve ser JPG, PNG ou WEBP.');
          }

          if (file.size > 5 * 1024 * 1024) {
            throw new Error('A foto deve ter no máximo 5 MB.');
          }

          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

          const path =
            `${slug}/${$('electionSelect').value}/${crypto.randomUUID()}-${safeName}`;

          const { error } = await sb.storage
            .from('sesg-candidate-photos')
            .upload(path, file, {
              contentType: file.type,
              upsert: false
            });

          if (error) throw error;

          photo = sb.storage
            .from('sesg-candidate-photos')
            .getPublicUrl(path).data.publicUrl;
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

      } catch (error) {
        errorMessage(error);
      }
    });

    // ALTERAR ESTADO DA ELEIÇÃO

    document.querySelectorAll('[data-state]').forEach(button => {
      button.addEventListener('click', async () => {
        const electionId = $('electionSelect')?.value;

        if (!electionId) {
          return alert('Selecione uma eleição.');
        }

        const labels = {
          open: 'abrir a votação',
          paused: 'pausar a votação',
          voting_closed: 'fechar as urnas',
          published: 'publicar os resultados'
        };

        if (!confirm(`Confirma ${labels[button.dataset.state]}?`)) {
          return;
        }

        try {
          await rpc('sesg_set_election_status', {
            p_election: electionId,
            p_status: button.dataset.state
          });

          await loadElections(electionId);

          say('Situação da eleição atualizada.');

        } catch (error) {
          errorMessage(error);
        }
      });
    });
  }

  // EXCLUSÃO DE ELEIÇÃO

  function setupDeleteElectionButton() {
    const electionSelect = $('electionSelect');

    if (!electionSelect || $('deleteElectionButton')) return;

    const deleteButton = document.createElement('button');

    deleteButton.id = 'deleteElectionButton';
    deleteButton.type = 'button';
    deleteButton.textContent = '🗑️ Excluir eleição';

    deleteButton.style.cssText = `
      margin: 10px 0;
      padding: 11px 18px;
      border: none;
      border-radius: 7px;
      background: #b42318;
      color: white;
      font-weight: bold;
      cursor: pointer;
    `;

    electionSelect.insertAdjacentElement('afterend', deleteButton);

    deleteButton.addEventListener('click', async () => {
      const electionId = electionSelect.value;

      if (!electionId) {
        alert('Selecione uma eleição primeiro.');
        return;
      }

      const electionName =
        electionSelect.selectedOptions[0]?.textContent?.trim()
        || 'Eleição selecionada';

      const confirmed = confirm(
        `ATENÇÃO!\n\n` +
        `Você está prestes a excluir definitivamente:\n\n` +
        `${electionName}\n\n` +
        `Todos os cargos, candidatos, votos e participações ` +
        `desta eleição serão apagados.\n\n` +
        `Essa operação não poderá ser desfeita.\n\n` +
        `Deseja realmente continuar?`
      );

      if (!confirmed) return;

      try {
        deleteButton.disabled = true;
        deleteButton.textContent = 'Excluindo...';

        await rpc('sesg_delete_election', {
          p_slug: slug,
          p_election: electionId
        });

        alert('Eleição excluída com sucesso!');

        await loadElections();

      } catch (error) {
        errorMessage(error);

      } finally {
        deleteButton.disabled = false;
        deleteButton.textContent = '🗑️ Excluir eleição';
      }
    });
  }

  // INICIALIZAÇÃO

  async function boot() {
    if (booting) return;

    booting = true;

    try {
      if (
        !window.supabase ||
        !cfg.SUPABASE_URL ||
        !cfg.SUPABASE_ANON_KEY
      ) {
        say('Configuração do Supabase ausente. Confira o config.js.');
        return;
      }

      if (!sb) {
        sb = window.supabase.createClient(
          cfg.SUPABASE_URL,
          cfg.SUPABASE_ANON_KEY,
          {
            auth: {
              flowType: 'pkce',
              detectSessionInUrl: true,
              persistSession: true,
              autoRefreshToken: true
            }
          }
        );
      }

      const { data: sessionData, error: sessionError } =
        await sb.auth.getSession();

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
        $('roleTitle').textContent = developer
          ? 'Console do Desenvolvedor'
          : (tenantAdmin ? 'Painel do Administrador' : 'Painel de Gestão');
      }

      if ($('roleBadge')) {
        $('roleBadge').textContent = developer
          ? 'DESENVOLVEDOR'
          : (tenantAdmin ? 'ADMINISTRADOR' : 'AUXILIAR');
      }

      setCardVisible('tenantForm', developer);
      setCardVisible('memberForm', developer);
      setCardVisible('electionForm', developer || tenantAdmin);

      if (developer) {
        setupAssistedVoting();

        await loadTenants();

        if ($('tenantSelect')) {
          $('tenantSelect').disabled = false;
        }
      }

      await loadTenant();

      say('Painel carregado com sucesso.');

    } catch (error) {
      show('panel', false);

      say(
        'Não foi possível abrir o painel: ' +
        (error?.message || error)
      );

      console.error('[SES-G boot]', error);

    } finally {
      booting = false;
    }
  }

  // LOGIN DISCORD

  $('login')?.addEventListener('click', async () => {
    try {
      if (!sb) {
        throw new Error('O sistema ainda está inicializando. Atualize a página.');
      }

      const { error } = await sb.auth.signInWithOAuth({
        provider: 'discord',
        options: {
          redirectTo: location.origin + location.pathname
        }
      });

      if (error) throw error;

    } catch (error) {
      errorMessage(error);
    }
  });

  // LOGOUT

  $('logout')?.addEventListener('click', async () => {
    try {
      if (sb) await sb.auth.signOut();
      location.reload();

    } catch (error) {
      errorMessage(error);
    }
  });

  bindForms();
  setupDeleteElectionButton();

  // OBSERVAR RETORNO DO DISCORD

  if (
    window.supabase &&
    cfg.SUPABASE_URL &&
    cfg.SUPABASE_ANON_KEY
  ) {
    const authClient = window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY,
      {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true
        }
      }
    );

    authClient.auth.onAuthStateChange((_event, session) => {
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

  boot();

})();
