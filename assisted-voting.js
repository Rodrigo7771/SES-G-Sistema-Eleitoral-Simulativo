(() => {
  'use strict';

  const cfg = window.SESG_CONFIG || {};
  const $ = id => document.getElementById(id);

  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    console.error('[SES-G] Configuração Supabase não encontrada.');
    return;
  }

  const sb = window.supabase.createClient(
    cfg.SUPABASE_URL,
    cfg.SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    }
  );

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  let developer = false;
  let voter = null;
  let offices = [];
  let voterStatus = null;
  let currentOffice = null;
  let candidates = [];

  function message(text, type = 'info') {
    const el = $('assistedMessage');
    if (!el) return;

    el.textContent = text;
    el.dataset.type = type;
    el.style.display = 'block';
  }

  function selectedElection() {
    return $('electionSelect')?.value || '';
  }

  async function rpc(name, args = {}) {
    const { data, error } = await sb.rpc(name, args);

    if (error) {
      throw new Error(error.message || 'Erro ao comunicar com o banco de dados.');
    }

    return data;
  }

  function createInterface() {
    const area = $('developerArea');

    if (!area || $('assistedVoting')) return;

    const card = document.createElement('section');

    card.id = 'assistedVoting';
    card.className = 'card';

    card.innerHTML = `
      <style>
        #assistedVoting {
          margin-top: 22px;
          padding: 22px;
          border: 1px solid rgba(212,175,55,.35);
          border-radius: 14px;
          background: #101827;
          color: #fff;
        }

        #assistedVoting h2 {
          margin-top: 0;
          color: #e5c76b;
        }

        #assistedVoting .assisted-field {
          margin: 14px 0;
        }

        #assistedVoting label {
          display: block;
          margin-bottom: 7px;
          font-weight: 600;
        }

        #assistedVoting input,
        #assistedVoting select {
          width: 100%;
          box-sizing: border-box;
          padding: 12px;
          border-radius: 8px;
          border: 1px solid #46536a;
          background: #172337;
          color: white;
        }

        #assistedVoting button {
          padding: 11px 16px;
          margin: 5px 5px 5px 0;
          border: 0;
          border-radius: 8px;
          cursor: pointer;
          font-weight: 700;
        }

        #assistedVoting .primary {
          background: #d4af37;
          color: #101827;
        }

        #assistedVoting .secondary {
          background: #34445e;
          color: white;
        }

        #assistedVoting .success {
          color: #75e0a1;
        }

        #assistedVoting .danger {
          color: #ff8989;
        }

        #assistedVoting .resultrow {
          padding: 12px;
          margin: 8px 0;
          border: 1px solid #34445e;
          border-radius: 8px;
        }

        #assistedMessage {
          display: none;
          padding: 12px;
          margin-top: 12px;
          border-radius: 8px;
          background: #24344c;
        }

        #assistedMessage[data-type="error"] {
          background: #542a32;
        }

        #assistedMessage[data-type="success"] {
          background: #174832;
        }
      </style>

      <h2>Votação assistida</h2>

      <p>
        Ferramenta exclusiva do desenvolvedor para auxiliar eleitores
        que estejam enfrentando dificuldades para votar.
      </p>

      <div class="assisted-field">
        <label>Título eleitoral</label>
        <input
          id="assistedTitle"
          type="text"
          placeholder="Digite o número do título eleitoral"
        >
      </div>

      <button type="button" class="primary" id="assistedSearch">
        Consultar eleitor
      </button>

      <div id="assistedVoterInfo"></div>

      <div id="assistedOfficeArea" style="display:none">

        <div class="assisted-field">
          <label>Selecione o cargo</label>
          <select id="assistedOffice">
            <option value="">Selecione um cargo</option>
          </select>
        </div>

        <div id="assistedOfficeStatus"></div>

        <div id="assistedChoiceArea" style="display:none">

          <div class="assisted-field">
            <label>Escolha do eleitor</label>
            <select id="assistedChoice">
              <option value="">Selecione uma opção</option>
            </select>
          </div>

          <p>
            Confirme a escolha diretamente com o eleitor antes
            de registrar o voto.
          </p>

          <button type="button" class="primary" id="assistedConfirm">
            Confirmar e registrar voto
          </button>

        </div>
      </div>

      <div id="assistedReceipt"></div>

      <div id="assistedMessage"></div>
    `;

    area.appendChild(card);

    $('assistedSearch').addEventListener('click', searchVoter);
    $('assistedOffice').addEventListener('change', selectOffice);
    $('assistedConfirm').addEventListener('click', confirmVote);
  }

  async function checkDeveloper() {
    const { data: session } = await sb.auth.getSession();

    if (!session?.session?.user) return false;

    developer = !!(await rpc('sesg_is_developer'));

    return developer;
  }

  async function loadOffices() {
    const electionId = selectedElection();

    if (!electionId) {
      offices = [];
      return;
    }

    const { data, error } = await sb
      .from('election_offices')
      .select('id,name,display_order,active')
      .eq('election_id', electionId)
      .eq('active', true)
      .order('display_order');

    if (error) throw error;

    offices = data || [];
  }

  async function searchVoter() {
    try {
      const title = $('assistedTitle').value.trim();
      const electionId = selectedElection();

      if (!electionId) {
        throw new Error('Selecione uma eleição no painel.');
      }

      if (!title) {
        throw new Error('Digite o título eleitoral.');
      }

      if (!developer) {
        throw new Error('Acesso não autorizado.');
      }

      message('Consultando eleitor...');

      $('assistedOfficeArea').style.display = 'none';
      $('assistedReceipt').innerHTML = '';
      $('assistedVoterInfo').innerHTML = '';

      const result = await rpc('sesg_assisted_voter_status', {
        p_election: electionId,
        p_title_number: title
      });

      if (!result?.ok) {
        throw new Error('Não foi possível consultar o eleitor.');
      }

      if (result.election_status !== 'open') {
        throw new Error('A urna desta eleição não está aberta.');
      }

      voterStatus = result;
      voter = result.voter;

      await loadOffices();

      const statuses = result.offices || [];

      if (!statuses.length) {
        throw new Error('Esta eleição não possui cargos ativos.');
      }

      $('assistedVoterInfo').innerHTML = `
        <div class="resultrow">
          <strong>Eleitor localizado</strong>
          <br>Nome: ${esc(voter.display_name)}
          <br>Título: ${esc(voter.title_number)}
        </div>
      `;

      $('assistedOffice').innerHTML =
        '<option value="">Selecione um cargo</option>' +
        statuses.map(o => `
          <option value="${esc(o.office_id)}">
            ${esc(o.office_name)} — ${o.voted ? 'JÁ VOTOU' : 'PENDENTE'}
          </option>
        `).join('');

      $('assistedOfficeArea').style.display = 'block';

      message('Eleitor localizado. Selecione o cargo desejado.');

    } catch (error) {
      message(error.message, 'error');
    }
  }

  async function selectOffice() {
    try {
      const officeId = $('assistedOffice').value;

      currentOffice = null;
      candidates = [];

      $('assistedChoiceArea').style.display = 'none';
      $('assistedOfficeStatus').innerHTML = '';

      if (!officeId) return;

      const status = (voterStatus.offices || [])
        .find(o => o.office_id === officeId);

      if (!status) {
        throw new Error('Cargo não encontrado.');
      }

      currentOffice = offices.find(o => o.id === officeId);

      if (status.voted) {
        $('assistedOfficeStatus').innerHTML = `
          <div class="resultrow danger">
            <strong>Voto já registrado.</strong>
            <br>Este eleitor já votou neste cargo.
            <br>Não é permitido registrar outro voto.
          </div>
        `;

        return;
      }

      const { data, error } = await sb
        .from('candidates')
        .select('id,number,name,party,active')
        .eq('office_id', officeId)
        .eq('active', true)
        .order('number');

      if (error) throw error;

      candidates = data || [];

      $('assistedChoice').innerHTML = `
        <option value="">Selecione uma opção</option>
        ${candidates.map(c => `
          <option value="${esc(c.number)}">
            ${esc(c.number)} — ${esc(c.name)}
            ${c.party ? ' (' + esc(c.party) + ')' : ''}
          </option>
        `).join('')}
        <option value="BRANCO">VOTO EM BRANCO</option>
      `;

      $('assistedOfficeStatus').innerHTML = `
        <div class="resultrow success">
          Este eleitor ainda não votou neste cargo.
          <br>A votação assistida está disponível.
        </div>
      `;

      $('assistedChoiceArea').style.display = 'block';

    } catch (error) {
      message(error.message, 'error');
    }
  }

  async function confirmVote() {
    try {
      const electionId = selectedElection();
      const officeId = $('assistedOffice').value;
      const choice = $('assistedChoice').value;

      if (!voter || !officeId || !choice) {
        throw new Error('Selecione o cargo e a escolha do eleitor.');
      }

      const candidate = candidates.find(
        c => String(c.number) === String(choice)
      );

      const choiceName = choice === 'BRANCO'
        ? 'VOTO EM BRANCO'
        : `${candidate?.number} — ${candidate?.name}`;

      const accepted = confirm(
        `CONFIRMAÇÃO DA VOTAÇÃO ASSISTIDA\n\n` +
        `Eleitor: ${voter.display_name}\n` +
        `Título: ${voter.title_number}\n` +
        `Cargo: ${currentOffice.name}\n` +
        `Escolha: ${choiceName}\n\n` +
        `Confirme somente após obter a autorização do eleitor.`
      );

      if (!accepted) return;

      const button = $('assistedConfirm');
      button.disabled = true;
      button.textContent = 'Registrando...';

      const result = await rpc('sesg_assisted_cast_one', {
        p_election: electionId,
        p_title_number: voter.title_number,
        p_office: officeId,
        p_choice: choice
      });

      if (!result?.ok) {
        throw new Error(result?.message || 'Falha ao registrar o voto.');
      }

      showReceipt(result.receipt);

      message('Voto registrado com sucesso!', 'success');

      await searchVoter();

    } catch (error) {
      message(error.message, 'error');
    } finally {
      const button = $('assistedConfirm');
      if (button) {
        button.disabled = false;
        button.textContent = 'Confirmar e registrar voto';
      }
    }
  }

  function showReceipt(receipt) {
    const r = receipt || {};

    $('assistedReceipt').innerHTML = `
      <div class="resultrow" id="assistedReceiptCard">
        <h3>COMPROVANTE DE VOTAÇÃO ASSISTIDA</h3>

        <p><strong>Eleição:</strong> ${esc(r.election)}</p>
        <p><strong>Eleitor:</strong> ${esc(r.voter_name)}</p>
        <p><strong>Título:</strong> ${esc(r.title_number)}</p>
        <hr>
        <p><strong>Cargo:</strong> ${esc(r.office)}</p>
        <p><strong>Escolha:</strong> ${esc(r.choice)}</p>
        <p><strong>Número:</strong> ${esc(r.candidate_number || '—')}</p>
        <hr>
        <p><strong>Registro:</strong> ${new Date(r.registered_at).toLocaleString('pt-BR')}</p>
        <p>Votação assistida registrada no SES-G.</p>

        <button
          type="button"
          class="primary"
          id="assistedPrint"
        >
          Imprimir comprovante
        </button>
      </div>
    `;

    $('assistedPrint').addEventListener('click', () => {
      const content = $('assistedReceiptCard').innerHTML;

      const win = window.open('', '_blank');

      if (!win) {
        alert('Permita a abertura de janelas para imprimir o comprovante.');
        return;
      }

      win.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
          <meta charset="UTF-8">
          <title>Comprovante SES-G</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              padding: 30px;
              color: #111;
            }
            button {
              display: none;
            }
            h3 {
              text-align: center;
            }
            hr {
              border: 1px solid #ccc;
            }
          </style>
        </head>
        <body>${content}</body>
        </html>
      `);

      win.document.close();
      win.focus();
      win.print();
    });
  }

  async function init() {
    try {
      const allowed = await checkDeveloper();

      if (!allowed) return;

      createInterface();

      $('electionSelect')?.addEventListener('change', () => {
        voter = null;
        voterStatus = null;
        $('assistedVoterInfo').innerHTML = '';
        $('assistedOfficeArea').style.display = 'none';
        $('assistedReceipt').innerHTML = '';
        message('Eleição alterada. Consulte novamente o eleitor.');
      });

    } catch (error) {
      console.error('[SES-G votação assistida]', error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
