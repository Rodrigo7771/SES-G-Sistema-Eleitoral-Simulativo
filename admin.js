(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const cfg = window.SESG_CONFIG || {};
  const say = message => { const el = $('status'); if (el) el.textContent = message; };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let sb, user = null, developer = false, slug = 'mgrp', elections = [], offices = [], bootRunning = false;

  async function rpc(name, args = {}) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }
  function showLogin() {
    $('login').classList.remove('hidden');
    $('logout').classList.add('hidden');
    $('panel').classList.add('hidden');
  }
  function showSignedIn() {
    $('login').classList.add('hidden');
    $('logout').classList.remove('hidden');
  }
  function fail(error) {
    const message = error?.message || String(error);
    say('Erro: ' + message);
    alert(message);
  }

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) {
    say('Configuração ausente. Confira se config.js está na mesma pasta de admin.html e contém a URL e a chave pública do Supabase.');
    $('login').disabled = true;
    return;
  }

  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
      storage: window.localStorage
    }
  });

  $('login').addEventListener('click', async () => {
    try {
      $('login').disabled = true;
      say('Conectando ao Discord... Você será redirecionado.');
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'discord',
        options: { redirectTo }
      });
      if (error) throw error;
    } catch (error) {
      $('login').disabled = false;
      fail(error);
    }
  });

  $('logout').addEventListener('click', async () => {
    try {
      await sb.auth.signOut();
      user = null;
      showLogin();
      say('Você saiu da sua conta.');
    } catch (error) { fail(error); }
  });

  // Não executar chamadas Supabase dentro do callback de autenticação:
  // isso evita bloqueios durante a inicialização da sessão PKCE.
  sb.auth.onAuthStateChange((event, session) => {
    user = session?.user || null;
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
      window.setTimeout(() => boot(session), 0);
    }
  });

  async function boot(sessionFromEvent) {
    if (bootRunning) return;
    bootRunning = true;
    try {
      say('Verificando autenticação...');
      let session = sessionFromEvent;
      if (typeof session === 'undefined') {
        const { data, error } = await sb.auth.getSession();
        if (error) throw error;
        session = data.session;
      }
      user = session?.user || null;
      if (!user) {
        showLogin();
        say('Nenhuma sessão encontrada. Clique em “Entrar com Discord”. Se acabou de voltar do Discord, atualize a página uma vez.');
        return;
      }
      showSignedIn();
      say('Discord autenticado. Verificando permissão de Desenvolvedor...');
      $('who').textContent = user.user_metadata?.global_name || user.user_metadata?.name || user.email || user.id;
      developer = !!(await rpc('sesg_is_developer'));
      if (!developer) {
        $('panel').classList.add('hidden');
        say('Login realizado, mas esta conta ainda não está cadastrada como Desenvolvedor. Confira o UID em Authentication → Users e execute o SQL de registro.');
        return;
      }
      $('roleTitle').textContent = 'Console do Desenvolvedor';
      $('roleBadge').textContent = 'DESENVOLVEDOR';
      $('developerArea').classList.remove('hidden');
      $('panel').classList.remove('hidden');
      say('Autenticação concluída. Carregando painel...');
      await loadTenants();
      await loadTenant();
    } catch (error) {
      $('panel').classList.add('hidden');
      say('Falha ao carregar o painel: ' + (error?.message || String(error)));
      console.error('[SES-G admin]', error);
    } finally {
      bootRunning = false;
      $('login').disabled = false;
    }
  }

  async function loadTenants() {
    const rows = await rpc('sesg_list_tenants');
    $('tenantList').innerHTML = (rows || []).map(t => `<div class="resultrow"><b>${esc(t.name)}</b> · ${esc(t.slug)} · ${t.active ? 'Ativo' : 'Inativo'}</div>`).join('') || 'Nenhuma comunidade.';
    $('tenantSelect').innerHTML = (rows || []).map(t => `<option value="${esc(t.slug)}">${esc(t.name)} (${esc(t.slug)})</option>`).join('');
    if (rows?.some(t => t.slug === 'mgrp')) slug = 'mgrp';
    $('tenantSelect').value = slug;
  }
  async function loadTenant() {
    slug = $('tenantSelect').value || 'mgrp';
    const t = await rpc('sesg_panel_tenant', { p_slug: slug });
    $('tenantTitle').textContent = t.name + ' · ' + t.slug;
    $('tenantStats').textContent = `${t.elections} eleição(ões) · ${t.members} membro(s) administrativo(s)`;
    await loadElections();
    say('Painel carregado. Bem-vindo ao SES-G.');
  }
  async function loadElections() {
    elections = await rpc('sesg_list_elections', { p_slug: slug });
    $('electionSelect').innerHTML = '<option value="">Selecione uma eleição</option>' + (elections || []).map(e => `<option value="${e.id}">${esc(e.name)} — ${esc(e.status)}</option>`).join('');
    if (elections?.length) {
      $('electionSelect').value = elections[0].id;
      await loadElection();
    } else {
      $('electionDetail').textContent = 'Nenhuma eleição cadastrada.';
      $('results').innerHTML = '';
    }
  }

  $('tenantSelect').onchange = () => loadTenant().catch(fail);
  $('tenantForm').onsubmit = async event => {
    event.preventDefault();
    try {
      await rpc('sesg_create_tenant', { p_name: $('tenantName').value, p_slug: $('tenantSlug').value.toLowerCase().trim() });
      $('tenantForm').reset(); await loadTenants(); alert('Comunidade cadastrada.');
    } catch (error) { fail(error); }
  };
  $('memberForm').onsubmit = async event => {
    event.preventDefault();
    try {
      await rpc('sesg_set_member', { p_slug: slug, p_user_id: $('memberUid').value.trim(), p_role: $('memberRole').value, p_permissions: {} });
      $('memberForm').reset(); await loadTenant(); alert('Acesso atualizado.');
    } catch (error) { fail(error); }
  };
  $('electionForm').onsubmit = async event => {
    event.preventDefault();
    try {
      await rpc('sesg_create_election', { p_slug: slug, p_name: $('electionName').value, p_description: $('electionDescription').value });
      $('electionForm').reset(); await loadElections(); alert('Eleição criada em rascunho.');
    } catch (error) { fail(error); }
  };
  $('electionSelect').onchange = () => loadElection().catch(fail);
  async function loadElection() {
    const id = $('electionSelect').value;
    if (!id) return;
    const { data, error } = await sb.from('election_offices').select('id,name,display_order,seats,active').eq('election_id', id).order('display_order');
    if (error) throw error;
    offices = data || [];
    $('candidateOffice').innerHTML = offices.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
    $('electionDetail').innerHTML = offices.map(o => `<div class="resultrow"><b>${esc(o.display_order)}. ${esc(o.name)}</b> · ${o.seats} vaga(s) ${o.active ? '' : '· Inativo'}</div>`).join('') || 'Adicione os cargos desta eleição.';
    if (['voting_closed', 'published'].includes(elections.find(x => x.id === id)?.status) || developer) {
      try {
        const result = await rpc('sesg_results', { p_election: id });
        $('results').innerHTML = '<h3>Apuração</h3>' + result.map(x => `<div class="resultrow"><b>${esc(x.office_name)}</b> — ${esc(x.candidate_name || 'Sem candidato')}: ${x.votes} voto(s) · Brancos: ${x.blank_votes} · Nulos: ${x.null_votes}</div>`).join('');
      } catch (_) { $('results').textContent = 'Apuração indisponível para este estado/perfil.'; }
    } else $('results').textContent = 'A apuração ficará disponível após o fechamento das urnas.';
  }
  $('officeForm').onsubmit = async event => {
    event.preventDefault();
    try {
      await rpc('sesg_add_office', { p_election: $('electionSelect').value, p_name: $('officeName').value, p_order: Number($('officeOrder').value), p_seats: Number($('officeSeats').value) });
      $('officeForm').reset(); await loadElection(); alert('Cargo adicionado.');
    } catch (error) { fail(error); }
  };
  $('candidateForm').onsubmit = async event => {
    event.preventDefault();
    try {
      await rpc('sesg_add_candidate', { p_office: $('candidateOffice').value, p_number: $('candidateNumber').value, p_name: $('candidateName').value, p_party: $('candidateParty').value, p_photo: $('candidatePhoto').value || null, p_running_mate: null });
      $('candidateForm').reset(); alert('Candidato cadastrado.');
    } catch (error) { fail(error); }
  };
  document.querySelectorAll('[data-state]').forEach(button => button.onclick = async () => {
    const id = $('electionSelect').value;
    if (!id) return alert('Selecione uma eleição.');
    const labels = { open: 'abrir a votação', paused: 'pausar a votação', voting_closed: 'fechar definitivamente as urnas', published: 'publicar os resultados' };
    if (!confirm(`Confirma ${labels[button.dataset.state]}?`)) return;
    try {
      await rpc('sesg_set_election_status', { p_election: id, p_status: button.dataset.state });
      await loadElections(); alert('Situação da eleição atualizada.');
    } catch (error) { fail(error); }
  });

  // O listener INITIAL_SESSION e esta verificação cobrem tanto retorno OAuth
  // quanto abertura direta do painel com sessão já salva.
  boot();
})();
