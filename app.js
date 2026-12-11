```javascript
(() => {
  'use strict';

  const cfg = window.SESG_CONFIG || {};
  const $ = id => document.getElementById(id);

  let sb, user = null, currentElection = null;
  let offices = [], activeOffice = 0, ballotValue = '';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;'
  }[c]));

  const say = s => {
    if ($('status')) $('status').textContent = s;
  };

  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    say('Configuração do Supabase ausente.');
    return;
  }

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

  function sound(kind = 'key') {
    if (!$('soundtoggle')?.checked) return;

    try {
      const C = window.AudioContext || window.webkitAudioContext;
      const c = new C();
      const o = c.createOscillator();
      const g = c.createGain();
      const now = c.currentTime;

      o.type = 'sine';
      o.frequency.setValueAtTime(
        kind === 'confirm' ? 660 :
        kind === 'correct' ? 330 :
        kind === 'blank' ? 440 : 520,
        now
      );

      if (kind === 'confirm') {
        o.frequency.setValueAtTime(880, now + .09);
      }

      g.gain.setValueAtTime(.0001, now);
      g.gain.exponentialRampToValueAtTime(.045, now + .012);
      g.gain.exponentialRampToValueAtTime(
        .0001, now + (kind === 'confirm' ? .24 : .075)
      );

      o.connect(g);
      g.connect(c.destination);
      o.start(now);
      o.stop(now + (kind === 'confirm' ? .26 : .09));
      o.onended = () => c.close();
    } catch (_) {}
  }

  async function rpc(n, a = {}) {
    const { data, error } = await sb.rpc(n, a);
    if (error) throw error;
    return data;
  }

  function authUI() {
    const ok = !!user;

    $('login').classList.toggle('hidden', ok);
    $('logout').classList.toggle('hidden', !ok);
    $('app').classList.toggle('hidden', !ok);

    if (ok) loadPortal();
    else say('Aguardando autenticação.');
  }

  sb.auth.onAuthStateChange((_e, s) => {
    user = s?.user || null;
    setTimeout(authUI, 0);
  });

  sb.auth.getSession()
    .then(({ data }) => {
      user = data.session?.user || null;
      authUI();
    })
    .catch(e => say(e.message));

  $('login').onclick = async () => {
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'discord',
      options: {
        redirectTo: location.origin + location.pathname
      }
    });

    if (error) say(error.message);
  };

  $('logout').onclick = () => sb.auth.signOut();

  async function loadPortal() {
    try {
      say('Carregando título eleitoral...');

      const meta = user.user_metadata || {};

      // CORRIGIDO: parâmetro compatível com o Supabase.
      const card = await rpc('ensure_voter_card', {
        p_slug: cfg.TENANT_SLUG || 'mgrp',
        p_display_name:
          meta.global_name ||
          meta.full_name ||
          meta.name ||
          'Eleitor'
      });

      $('votername').textContent = card.display_name;
      $('titlenumber').textContent = card.title_number;
      $('displayname').value = card.display_name;

      const { data: t, error: te } = await sb
        .from('tenants')
        .select('id')
        .eq('slug', cfg.TENANT_SLUG || 'mgrp')
        .single();

      if (te) throw te;

      const { data, error } = await sb
        .from('elections')
        .select('id,name,status,description')
        .eq('tenant_id', t.id)
        .in('status', ['open', 'paused', 'voting_closed', 'published'])
        .order('created_at', { ascending: false });

      if (error) throw error;

      const e = (data || []).find(x =>
        ['open', 'paused'].includes(x.status)
      );

      if (e) {
        await startBallot(e);
      } else if (data?.length) {
        $('electionarea').innerHTML = `
          <span class="badge">
            ${data[0].status === 'published'
              ? 'ELEIÇÃO ENCERRADA'
              : 'URNAS FECHADAS'}
          </span>
          <p>${esc(data[0].name)}</p>
          <p>Não há votação aberta neste momento.</p>
        `;
      } else {
        $('electionarea').textContent =
          'Nenhuma eleição disponível no momento.';
      }

      const pub = (data || []).find(x => x.status === 'published');
      if (pub) loadBulletin(pub);

      say('Título eleitoral carregado.');
    } catch (e) {
      say('Não foi possível carregar o portal: ' + e.message);
    }
  }

  $('nameform').onsubmit = async ev => {
    ev.preventDefault();

    try {
      // CORRIGIDO: parâmetro compatível com o Supabase.
      const c = await rpc('update_my_voter_name', {
        p_slug: cfg.TENANT_SLUG || 'mgrp',
        p_display_name: $('displayname').value.trim()
      });

      $('votername').textContent =
        c.display_name || $('displayname').value.trim();

      say('Nome do título atualizado.');
    } catch (e) {
      alert('Não foi possível atualizar o nome: ' + e.message);
    }
  };

  async function startBallot(e) {
    currentElection = e;

    const { data, error } = await sb
      .from('election_offices')
      .select('id,name,display_order')
      .eq('election_id', e.id)
      .eq('active', true)
      .order('display_order');

    if (error) throw error;

    offices = data || [];
    activeOffice = 0;
    ballotValue = '';

    renderOffice();
  }

  async function renderOffice() {
    if (!currentElection) return;

    if (currentElection.status === 'paused') {
      $('electionarea').innerHTML = `
        <span class="badge">VOTAÇÃO PAUSADA</span>
        <p>${esc(currentElection.name)}</p>
      `;
      return;
    }

    if (activeOffice >= offices.length) {
      $('electionarea').innerHTML = `
        <h2>FIM</h2>
        <p>Votação concluída. Obrigado por participar.</p>
      `;
      sound('confirm');
      return;
    }

    const o = offices[activeOffice];

    const { data: c, error } = await sb
      .from('candidates')
      .select('id,number,name,party,photo_url')
      .eq('office_id', o.id)
      .eq('active', true)
      .order('number');

    if (error) throw error;

    $('electionarea').innerHTML = `
      <div class="ballot-device">
        <div class="ballot-screen">
          <small>SES-G · SIMULAÇÃO ELEITORAL</small>
          <h2>${esc(o.name)}</h2>
          <p>Digite o número do candidato:</p>

          <div class="ballot-display" id="ballotDisplay">
            ＿ ＿ ＿ ＿ ＿
          </div>

          <div id="ballotCandidate" class="ballot-candidate">
            Aguardando número
          </div>

          <div class="ballot-keys" id="realKeypad">
            ${['1','2','3','4','5','6','7','8','9','BRANCO','0','⌫']
              .map(k => `<button type="button" data-key="${k}">${k}</button>`)
              .join('')}
          </div>

          <div class="ballot-actions">
            <button type="button" id="ballotCorrect">CORRIGE</button>
            <button type="button" id="ballotConfirm">CONFIRMA</button>
          </div>

          <small>Voto anônimo · Cargo ${activeOffice + 1} de ${offices.length}</small>
        </div>
      </div>
    `;

    const update = () => {
      $('ballotDisplay').textContent =
        ballotValue || '＿ ＿ ＿ ＿ ＿';

      const candidate = (c || []).find(x =>
        x.number === ballotValue
      );

      $('ballotCandidate').textContent =
        ballotValue === 'BRANCO'
          ? 'VOTO EM BRANCO'
          : candidate
            ? `${candidate.name} · ${candidate.party || ''}`
            : ballotValue
              ? 'Número não encontrado'
              : 'Aguardando número';
    };

    $('realKeypad').onclick = ev => {
      const b = ev.target.closest('[data-key]');
      if (!b) return;

      const k = b.dataset.key;

      if (k === '⌫') {
        ballotValue = ballotValue.slice(0, -1);
      } else if (k === 'BRANCO') {
        ballotValue = 'BRANCO';
      } else if (
        ballotValue !== 'BRANCO' &&
        ballotValue.length < 5
      ) {
        ballotValue += k;
      }

      sound();
      update();
    };

    $('ballotCorrect').onclick = () => {
      ballotValue = '';
      sound('correct');
      update();
    };

    $('ballotConfirm').onclick = async () => {
      const candidate = (c || []).find(x =>
        x.number === ballotValue
      );

      if (ballotValue !== 'BRANCO' && !candidate) {
        alert('Número inválido. Confira o número do candidato.');
        return;
      }

      if (!confirm(
        'Confirma este voto? Depois de confirmado, não será possível alterá-lo.'
      )) return;

      try {
        await rpc('cast_vote', {
          p_election: currentElection.id,
          p_office: o.id,
          p_choice: ballotValue
        });

        sound('confirm');
        activeOffice++;
        ballotValue = '';

        await renderOffice();
      } catch (err) {
        alert('Não foi possível registrar o voto: ' + err.message);
      }
    };

    update();
  }

  async function loadBulletin(e) {
    try {
      const rows = await rpc('get_public_last_bulletin', {
        p_election: e.id
      });

      $('lastbulletin').innerHTML =
        '<b>' + esc(e.name) + '</b>' +
        (rows || []).map(r => `
          <div class="resultrow">
            <b>${esc(r.office_name)}</b><br>
            ${esc(r.candidate_name || 'Votos em branco/nulos')}:
            ${r.votes || 0}
          </div>
        `).join('');
    } catch (_) {
      $('lastbulletin').textContent = 'Boletim indisponível.';
    }
  }

  const training = {
    '01': 'Ana Exemplo — candidata fictícia',
    '02': 'Bruno Modelo — candidato fictício',
    '10': 'Carla Simulação — candidata fictícia',
    '22': 'Daniel Treinamento — candidato fictício'
  };

  function trainBeep() {
    sound('key');
  }

  $('keypad').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;

    const v = b.textContent;
    const i = $('trainnumber');

    if (v === '⌫') {
      i.value = i.value.slice(0, -1);
    } else if (v === 'BRANCO') {
      i.value = 'BRANCO';
    } else if (i.value.length < 5) {
      i.value += v;
    }

    trainBeep();

    $('trainfeedback').textContent =
      training[i.value] ||
      (i.value
        ? 'Candidato fictício não encontrado.'
        : 'Digite um número para conhecer o candidato fictício.');
  };

  $('trainconfirm').onclick = () => {
    sound('confirm');
    alert(
      'SIMULAÇÃO CONCLUÍDA. VOTO NÃO REGISTRADO. Nenhum dado foi enviado ao banco de dados.'
    );
  };
})();
```
