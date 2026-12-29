(() => {
  'use strict';

  const cfg = window.SESG_CONFIG || {};
  const $ = id => document.getElementById(id);

  let sb;
  let user = null;
  let currentElection = null;
  let offices = [];
  let candidates = [];
  let activeOffice = 0;
  let ballotValue = '';
  let busy = false;
  let audioContext = null;
  let portalLoading = false;
  let loadedUserId = null;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  const say = message => {
    if ($('status')) $('status').textContent = message;
  };

  // =========================================================
  // FOTO DE PERFIL DO DISCORD
  // =========================================================

  function getDiscordAvatar() {
    if (!user) return '';

    const metadata = user.user_metadata || {};

    const identity = (user.identities || []).find(
      item => item.provider === 'discord'
    );

    const identityData = identity?.identity_data || {};

    const directAvatar =
      metadata.avatar_url ||
      metadata.picture ||
      identityData.avatar_url ||
      identityData.picture ||
      '';

    if (directAvatar) return directAvatar;

    const discordId =
      metadata.provider_id ||
      metadata.sub ||
      identityData.provider_id ||
      identityData.sub ||
      metadata.id;

    const avatarHash =
      metadata.avatar ||
      identityData.avatar;

    if (discordId && avatarHash) {
      const extension = String(avatarHash).startsWith('a_')
        ? 'gif'
        : 'png';

      return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.${extension}?size=128`;
    }

    return '';
  }

  function updateDiscordAvatar() {
    const avatar = $('voteravatar');
    const voterName = $('votername');

    if (!avatar) return;

    const avatarUrl = getDiscordAvatar();

    if (!avatarUrl) {
      avatar.removeAttribute('src');
      avatar.classList.add('hidden');
      return;
    }

    avatar.onerror = () => {
      avatar.classList.add('hidden');
    };

    avatar.onload = () => {
      avatar.classList.remove('hidden');
    };

    avatar.src = avatarUrl;

    if (voterName) {
      avatar.alt = `Foto de perfil de ${voterName.textContent}`;
    }
  }

  // =========================================================
  // ÁUDIO DA URNA E CONQUISTA
  // =========================================================

  function sound(kind = 'key') {
    if (!$('soundtoggle')?.checked) return;

    try {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) return;

      if (!audioContext) {
        audioContext = new AudioContextClass();
      }

      const ctx = audioContext;

      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const now = ctx.currentTime;

      function tone(frequency, start, duration, volume = 0.13) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';

        osc.frequency.setValueAtTime(
          frequency,
          now + start
        );

        gain.gain.setValueAtTime(
          0.0001,
          now + start
        );

        gain.gain.exponentialRampToValueAtTime(
          volume,
          now + start + 0.008
        );

        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          now + start + duration
        );

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + start);
        osc.stop(now + start + duration + 0.02);
      }

      if (kind === 'key') {
        tone(1150, 0, 0.065, 0.12);
        tone(850, 0.015, 0.045, 0.035);

      } else if (kind === 'correct') {
        tone(480, 0, 0.12, 0.13);
        tone(340, 0.08, 0.13, 0.11);

      } else if (kind === 'blank') {
        tone(700, 0, 0.11, 0.13);
        tone(950, 0.12, 0.12, 0.13);

      } else if (kind === 'confirm') {
        tone(660, 0, 0.13, 0.14);
        tone(880, 0.13, 0.15, 0.15);
        tone(1100, 0.29, 0.22, 0.16);
      }

    } catch (error) {
      console.warn('Erro no áudio da urna:', error);
    }
  }

  function playDiplomacyFanfare() {
    if ($('soundtoggle') && !$('soundtoggle').checked) return;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioContext) {
        audioContext = new AudioCtx();
      }
      if (audioContext.state === 'suspended') {
        audioContext.resume();
      }

      const now = audioContext.currentTime;
      const notes = [
        { freq: 523.25, start: 0.00, dur: 0.18, vol: 0.11 },
        { freq: 659.25, start: 0.11, dur: 0.18, vol: 0.12 },
        { freq: 783.99, start: 0.22, dur: 0.22, vol: 0.13 },
        { freq: 1046.5, start: 0.34, dur: 0.55, vol: 0.15 }
      ];

      notes.forEach(n => {
        const osc = audioContext.createOscillator();
        const gain = audioContext.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.freq, now + n.start);

        gain.gain.setValueAtTime(0.0001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(n.vol, now + n.start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

        osc.connect(gain);
        gain.connect(audioContext.destination);

        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.04);
      });
    } catch (e) {
      console.warn('Erro no som da diplomação:', e);
    }
  }

  function spawnDiplomacySparkles() {
    const layer = $('diploma-sparkles');
    if (!layer) return;
    layer.innerHTML = '';

    const spots = [
      { left: '14%', top: '22%', dx: '-28px', dy: '-36px', size: '18px', delay: '0.15s' },
      { left: '86%', top: '20%', dx: '32px',  dy: '-34px', size: '20px', delay: '0.22s' },
      { left: '24%', top: '65%', dx: '-34px', dy: '14px',  size: '14px', delay: '0.35s' },
      { left: '78%', top: '62%', dx: '30px',  dy: '18px',  size: '16px', delay: '0.40s' },
      { left: '50%', top: '12%', dx: '0px',   dy: '-46px', size: '22px', delay: '0.48s' },
      { left: '38%', top: '38%', dx: '-18px', dy: '-22px', size: '13px', delay: '0.62s' },
      { left: '64%', top: '42%', dx: '22px',  dy: '-20px', size: '15px', delay: '0.72s' }
    ];

    spots.forEach(s => {
      const el = document.createElement('span');
      el.className = 'sparkle-dot';
      el.textContent = '✦';
      el.style.left = s.left;
      el.style.top = s.top;
      el.style.setProperty('--dx', s.dx);
      el.style.setProperty('--dy', s.dy);
      el.style.setProperty('--size', s.size);
      el.style.animationDelay = s.delay;
      layer.appendChild(el);
    });
  }

  // =========================================================
  // SUPABASE
  // =========================================================

  async function rpc(name, args = {}) {
    const { data, error } = await sb.rpc(name, args);

    if (error) throw error;

    return data;
  }

  function authUI() {
    const logged = !!user;

    $('login')?.classList.toggle('hidden', logged);
    $('logout')?.classList.toggle('hidden', !logged);
    $('app')?.classList.toggle('hidden', !logged);

    if (logged) {
      if (loadedUserId !== user.id && !portalLoading) {
        loadPortal();
      }
    } else {
      loadedUserId = null;
      portalLoading = false;
      currentElection = null;

      say('Aguardando autenticação.');
    }
  }

  if (
    !window.supabase ||
    !cfg.SUPABASE_URL ||
    !cfg.SUPABASE_ANON_KEY
  ) {
    say('Configuração do Supabase ausente. Verifique o config.js.');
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

  sb.auth.onAuthStateChange((_event, session) => {
    user = session?.user || null;

    setTimeout(() => {
      authUI();
    }, 0);
  });

  sb.auth.getSession()
    .then(({ data, error }) => {
      if (error) throw error;

      user = data.session?.user || null;
      authUI();
    })
    .catch(error => {
      say('Erro de autenticação: ' + error.message);
    });

  // =========================================================
  // LOGIN E LOGOUT
  // =========================================================

  if ($('login')) {
    $('login').onclick = async () => {
      try {
        say('Conectando ao Discord...');

        const { error } = await sb.auth.signInWithOAuth({
          provider: 'discord',
          options: {
            redirectTo: location.origin + location.pathname
          }
        });

        if (error) throw error;

      } catch (error) {
        say('Erro ao entrar com Discord: ' + error.message);
      }
    };
  }

  if ($('logout')) {
    $('logout').onclick = async () => {
      try {
        const { error } = await sb.auth.signOut();

        if (error) throw error;

        user = null;
        loadedUserId = null;
        portalLoading = false;

        authUI();

      } catch (error) {
        say('Erro ao sair: ' + error.message);
      }
    };
  }

  // =========================================================
  // PORTAL DO ELEITOR
  // =========================================================

  async function loadPortal() {
    if (!user || portalLoading) return;

    portalLoading = true;

    const loadingUserId = user.id;

    try {
      say('Carregando seu título eleitoral...');

      const metadata = user.user_metadata || {};

      const card = await rpc('ensure_voter_card', {
        p_slug: cfg.TENANT_SLUG || 'mgrp',
        p_display_name:
          metadata.global_name ||
          metadata.full_name ||
          metadata.name ||
          metadata.username ||
          'Eleitor'
      });

      if (!card) {
        throw new Error('Não foi possível emitir o título.');
      }

      if (!user || user.id !== loadingUserId) return;

      $('votername').textContent =
        card.display_name || 'Eleitor';

      $('titlenumber').textContent =
        card.title_number || 'Não disponível';

      $('displayname').value =
        card.display_name || '';

      updateDiscordAvatar();

      await loadElections();
      await loadBulletin();

      loadedUserId = loadingUserId;

      say('Portal eleitoral carregado.');

    } catch (error) {
      say('Erro ao carregar: ' + error.message);
      console.error(error);

    } finally {
      portalLoading = false;
    }
  }

  // =========================================================
  // ALTERAÇÃO DO NOME DO TÍTULO
  // =========================================================

  if ($('nameform')) {
    $('nameform').onsubmit = async event => {
      event.preventDefault();

      const name = $('displayname').value.trim();

      if (name.length < 2 || name.length > 70) {
        alert('O nome precisa ter entre 2 e 70 caracteres.');
        return;
      }

      try {
        const card = await rpc('update_my_voter_name', {
          p_slug: cfg.TENANT_SLUG || 'mgrp',
          p_display_name: name
        });

        $('votername').textContent = card.display_name;
        $('displayname').value = card.display_name;

        updateDiscordAvatar();

        say('Nome do título atualizado com sucesso.');

        alert('Nome atualizado com sucesso!');

      } catch (error) {
        alert('Erro ao atualizar nome: ' + error.message);
      }
    };
  }

  // =========================================================
  // ELEIÇÕES
  // =========================================================

  async function loadElections() {
    const { data: tenant, error: tenantError } = await sb
      .from('tenants')
      .select('id')
      .eq('slug', cfg.TENANT_SLUG || 'mgrp')
      .single();

    if (tenantError) throw tenantError;

    const { data, error } = await sb
      .from('elections')
      .select('id,name,status,description,created_at')
      .eq('tenant_id', tenant.id)
      .in('status', [
        'open',
        'paused',
        'voting_closed',
        'published'
      ])
      .order('created_at', { ascending: false });

    if (error) throw error;

    const elections = data || [];

    const active = elections.find(
      election =>
        election.status === 'open' ||
        election.status === 'paused'
    );

    if (active) {
      await startBallot(active);

    } else {
      currentElection = null;

      $('electionarea').innerHTML = elections.length
        ? elections.map(election => `
            <div class="election-item">
              <span class="badge">
                ${statusLabel(election.status)}
              </span>

              <h3>${esc(election.name)}</h3>

              <p>
                ${esc(election.description || 'Eleição da comunidade.')}
              </p>

              <small>Votação indisponível no momento.</small>
            </div>
          `).join('')
        : `
            <div class="empty-state">
              Nenhuma eleição disponível no momento.
            </div>
          `;
    }
  }

  function statusLabel(status) {
    return {
      open: 'VOTAÇÃO ABERTA',
      paused: 'VOTAÇÃO PAUSADA',
      voting_closed: 'URNAS FECHADAS',
      published: 'RESULTADO PUBLICADO'
    }[status] || status;
  }

  // =========================================================
  // URNA ELETRÔNICA OFICIAL
  // =========================================================

  async function startBallot(election) {
    currentElection = election;
    activeOffice = 0;
    ballotValue = '';

    const { data, error } = await sb
      .from('election_offices')
      .select('id,name,display_order')
      .eq('election_id', election.id)
      .eq('active', true)
      .order('display_order');

    if (error) throw error;

    offices = data || [];

    if (!offices.length) {
      $('electionarea').innerHTML = `
        <div class="empty-state">
          Esta eleição ainda não possui cargos cadastrados.
        </div>
      `;

      return;
    }

    if (election.status === 'paused') {
      $('electionarea').innerHTML = `
        <div class="paused-box">
          <span class="badge">VOTAÇÃO PAUSADA</span>

          <h3>${esc(election.name)}</h3>

          <p>
            A votação está temporariamente interrompida.
          </p>
        </div>
      `;

      return;
    }

    await renderOffice();
  }

  async function renderOffice() {
    if (!currentElection) return;

    if (activeOffice >= offices.length) {
      $('electionarea').innerHTML = `
        <div class="success-box">
          <div class="success-icon">✓</div>

          <h2>Votação concluída!</h2>

          <p>
            Obrigado por participar do processo eleitoral.
          </p>
        </div>
      `;

      sound('confirm');
      return;
    }

    const office = offices[activeOffice];

    const { data, error } = await sb
      .from('candidates')
      .select('id,number,name,party,photo_url,running_mate')
      .eq('office_id', office.id)
      .eq('active', true)
      .order('number');

    if (error) throw error;

    candidates = data || [];
    ballotValue = '';
    busy = false;

    const candidateDirectory = candidates.length
      ? candidates.map(candidate => `
          <div class="directory-item">

            ${
              candidate.photo_url
                ? `
                  <img
                    src="${esc(candidate.photo_url)}"
                    alt="Foto de ${esc(candidate.name)}"
                    onerror="this.style.display='none'"
                  >
                `
                : `
                  <div class="directory-photo">FOTO</div>
                `
            }

            <div class="directory-info">
              <strong>
                ${esc(candidate.number)} — ${esc(candidate.name)}
              </strong>

              <small>
                ${esc(candidate.party || 'Partido não informado')}
              </small>
            </div>

          </div>
        `).join('')
      : `
          <p class="directory-empty">
            Nenhum candidato cadastrado para este cargo.
          </p>
        `;

    $('electionarea').innerHTML = `
      <div class="election-heading">
        <span class="badge">VOTAÇÃO ABERTA</span>

        <h2>${esc(currentElection.name)}</h2>

        <p>
          Cargo: <strong>${esc(office.name)}</strong>
        </p>
      </div>

      <div class="ballot-layout ballot-layout-vertical">

        <div class="ballot-device">

          <div class="ballot-brand">
            <strong>JUSTIÇA ELEITORAL SIMULADA</strong>
            <span>SES-G</span>
          </div>

          <div class="ballot-screen">

            <div class="screen-header">
              <span>SEU VOTO PARA</span>

              <strong>
                ${esc(office.name.toUpperCase())}
              </strong>
            </div>

            <div class="ballot-content">

              <div class="number-area">
                <p>NÚMERO</p>

                <div id="ballotDisplay" class="ballot-display">
                  ＿ ＿ ＿ ＿ ＿
                </div>

                <div id="ballotCandidate" class="ballot-candidate">
                  Digite o número do candidato
                </div>
              </div>

              <div id="candidatePhotoArea" class="candidate-photo-area">
                <div class="photo-placeholder">FOTO</div>
              </div>

            </div>

            <div class="screen-footer">
              Acompanhe a identificação do candidato na tela.
            </div>

          </div>

          <div class="ballot-lower">

            <div class="keypad-area">
              <div class="keypad-label">
                TECLADO NUMÉRICO
              </div>

              <div class="ballot-keys" id="realKeypad">
                ${
                  ['1','2','3','4','5','6','7','8','9','BRANCO','0','⌫']
                    .map(key => `
                      <button
                        type="button"
                        data-key="${key}"
                      >${key}</button>
                    `).join('')
                }
              </div>
            </div>

            <div class="ballot-controls">

              <div class="control-label">
                CONFIRME SEU VOTO
              </div>

              <button
                type="button"
                id="ballotCorrect"
                class="correct-button"
              >
                CORRIGE
              </button>

              <button
                type="button"
                id="ballotConfirm"
                class="confirm-button"
              >
                CONFIRMA
              </button>

            </div>

          </div>

          <div class="ballot-progress">
            CARGO ${activeOffice + 1} DE ${offices.length}
          </div>

        </div>

        <aside class="candidate-directory">

          <div class="directory-heading">
            <span>CONSULTA ELEITORAL</span>

            <h3>Candidatos</h3>

            <p>${esc(office.name)}</p>
          </div>

          <div class="directory-list">
            ${candidateDirectory}
          </div>

          <small class="directory-note">
            Consulte os números antes de registrar seu voto.
          </small>

        </aside>

      </div>
    `;

    function update() {
      const display = $('ballotDisplay');
      const nameArea = $('ballotCandidate');
      const photoArea = $('candidatePhotoArea');

      if (!display || !nameArea || !photoArea) return;

      display.textContent =
        ballotValue === 'BRANCO'
          ? 'BRANCO'
          : ballotValue
            ? ballotValue.padEnd(5, '＿').split('').join(' ')
            : '＿ ＿ ＿ ＿ ＿';

      const candidate = candidates.find(
        item => String(item.number) === ballotValue
      );

      if (ballotValue === 'BRANCO') {
        nameArea.innerHTML = `
          <strong>VOTO EM BRANCO</strong>
        `;

        photoArea.innerHTML = `
          <div class="photo-placeholder">BRANCO</div>
        `;

      } else if (candidate) {
        nameArea.innerHTML = `
          <strong>${esc(candidate.name)}</strong>

          <span>
            ${esc(candidate.party || 'Partido não informado')}
          </span>

          ${
            candidate.running_mate
              ? `<small>Vice: ${esc(candidate.running_mate)}</small>`
              : ''
          }
        `;

        photoArea.innerHTML = candidate.photo_url
          ? `
              <img
                src="${esc(candidate.photo_url)}"
                alt="Foto de ${esc(candidate.name)}"
                onerror="this.style.display='none'"
              >
            `
          : `
              <div class="photo-placeholder">
                FOTO NÃO CADASTRADA
              </div>
            `;

      } else if (ballotValue) {
        nameArea.textContent = 'NÚMERO NÃO ENCONTRADO';

        photoArea.innerHTML = `
          <div class="photo-placeholder">?</div>
        `;

      } else {
        nameArea.textContent = 'Digite o número do candidato';

        photoArea.innerHTML = `
          <div class="photo-placeholder">FOTO</div>
        `;
      }
    }

    $('realKeypad').onclick = event => {
      const button = event.target.closest('[data-key]');

      if (!button || busy) return;

      const key = button.dataset.key;

      if (key === '⌫') {
        ballotValue = ballotValue === 'BRANCO'
          ? ''
          : ballotValue.slice(0, -1);

        sound('key');

      } else if (key === 'BRANCO') {
        ballotValue = 'BRANCO';
        sound('blank');

      } else if (
        ballotValue !== 'BRANCO' &&
        ballotValue.length < 5
      ) {
        ballotValue += key;
        sound('key');
      }

      update();
    };

    $('ballotCorrect').onclick = () => {
      if (busy) return;

      ballotValue = '';

      sound('correct');
      update();
    };

    $('ballotConfirm').onclick = async () => {
      if (busy) return;

      const candidate = candidates.find(
        item => String(item.number) === ballotValue
      );

      if (ballotValue !== 'BRANCO' && !candidate) {
        alert(
          'Número inválido. Digite um número de candidato válido ou escolha BRANCO.'
        );

        return;
      }

      if (!ballotValue) {
        alert(
          'Digite o número do candidato ou escolha BRANCO.'
        );

        return;
      }

      if (!confirm(
        'Confirma seu voto? Esta operação não poderá ser desfeita.'
      )) {
        return;
      }

      busy = true;

      try {
        await rpc('sesg_cast_vote', {
          p_election: currentElection.id,
          p_office: office.id,
          p_choice: ballotValue
        });

        sound('confirm');

        activeOffice++;
        ballotValue = '';

        await renderOffice();

      } catch (error) {
        busy = false;

        alert(
          'Não foi possível registrar o voto: ' + error.message
        );
      }
    };

    update();
  }

  // =========================================================
  // BOLETIM DE RESULTADOS
  // =========================================================

  async function loadBulletin() {
    try {
      const result = await rpc('get_public_last_bulletin', {
        p_slug: cfg.TENANT_SLUG || 'mgrp'
      });

      if (!result) {
        $('lastbulletin').textContent =
          'Nenhum boletim publicado.';

        return;
      }

      const officesResult = result.offices || [];

      $('lastbulletin').innerHTML = `
        <div class="bulletin-header">

          <span class="badge">
            RESULTADO PUBLICADO
          </span>

          <h3>
            ${esc(result.election || 'Eleição')}
          </h3>

          <small>
            Publicação:
            ${
              result.published_at
                ? new Date(result.published_at).toLocaleString('pt-BR')
                : 'Data não informada'
            }
          </small>

        </div>

        ${officesResult.map(office => {
          const votes = office.votes || [];

          const total = votes.reduce(
            (sum, item) => sum + Number(item.votes || 0),
            0
          ) + Number(office.blank || 0);

          return `
            <div class="result-office">

              <h3>${esc(office.office)}</h3>

              ${votes.map(candidate => {
                const percent = total
                  ? (
                      Number(candidate.votes) / total * 100
                    ).toFixed(1)
                  : 0;

                return `
                  <div class="resultrow">

                    <div class="result-info">

                      <strong>
                        ${esc(candidate.number)} ·
                        ${esc(candidate.candidate)}
                      </strong>

                      <span>
                        ${Number(candidate.votes)} votos ·
                        ${percent}%
                      </span>

                    </div>

                    <div class="result-bar">
                      <span style="width:${percent}%"></span>
                    </div>

                  </div>
                `;
              }).join('')}

              <p>
                Votos em branco: ${Number(office.blank || 0)}
              </p>

            </div>
          `;
        }).join('')}
      `;

    } catch (error) {
      $('lastbulletin').textContent =
        'Não foi possível carregar o boletim: ' + error.message;
    }
  }

  // =========================================================
  // URNA DE TREINAMENTO
  // =========================================================

  const trainingCandidates = {
    '01': { name: 'Ana Exemplo', party: 'Partido da Simulação', description: 'Candidata fictícia', photo: '' },
    '02': { name: 'Bruno Modelo', party: 'Partido do Treinamento', description: 'Candidato fictício', photo: '' },
    '10': { name: 'Carla Simulação', party: 'Partido Demonstrativo', description: 'Candidata fictícia', photo: '' },
    '22': { name: 'Daniel Treinamento', party: 'Partido Exemplo', description: 'Candidato fictício', photo: '' }
  };

  function updateTraining() {
    const input = $('trainnumber');

    if (!input) return;

    const value = input.value.trim().toUpperCase();

    const display = $('trainDisplay');
    const candidateArea = $('trainCandidate');
    const photoArea = $('trainPhotoArea');
    const feedback = $('trainfeedback');

    const candidate = trainingCandidates[value];

    if (display) {
      display.textContent =
        value === 'BRANCO'
          ? 'BRANCO'
          : value
            ? value.padEnd(5, '＿').split('').join(' ')
            : '＿ ＿ ＿ ＿ ＿';
    }

    if (value === 'BRANCO') {
      if (candidateArea) candidateArea.innerHTML = '<strong>VOTO EM BRANCO</strong><span>Simulação de voto em branco</span>';
      if (photoArea) photoArea.innerHTML = '<div class="photo-placeholder">BRANCO</div>';
      if (feedback) feedback.textContent = 'VOTO EM BRANCO — SIMULAÇÃO';
      return;
    }

    if (candidate) {
      if (candidateArea) {
        candidateArea.innerHTML = `
          <strong>${esc(candidate.name)}</strong>
          <span>${esc(candidate.party)}</span>
          <small>${esc(candidate.description)}</small>
        `;
      }
      if (photoArea) {
        photoArea.innerHTML = candidate.photo
          ? `<img src="${esc(candidate.photo)}" alt="Foto de ${esc(candidate.name)}" onerror="this.style.display='none'">`
          : '<div class="photo-placeholder">FOTO</div>';
      }
      if (feedback) feedback.textContent = `${candidate.name} — ${candidate.description}.`;
      return;
    }

    if (value) {
      if (candidateArea) candidateArea.textContent = 'NÚMERO NÃO ENCONTRADO';
      if (photoArea) photoArea.innerHTML = '<div class="photo-placeholder">?</div>';
      if (feedback) feedback.textContent = 'Candidato fictício não encontrado. Confira o número digitado.';
      return;
    }

    if (candidateArea) candidateArea.textContent = 'Digite o número do candidato';
    if (photoArea) photoArea.innerHTML = '<div class="photo-placeholder">FOTO</div>';
    if (feedback) feedback.textContent = 'Digite um número para conhecer o candidato fictício.';
  }

  if ($('keypad')) {
    $('keypad').onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      const input = $('trainnumber');
      if (!input) return;
      const value = button.dataset.key || button.textContent.trim();

      if (value === '⌫') {
        input.value = input.value === 'BRANCO' ? '' : input.value.slice(0, -1);
        sound('key');
      } else if (value === 'BRANCO') {
        input.value = 'BRANCO';
        sound('blank');
      } else if (/^\d$/.test(value) && input.value !== 'BRANCO' && input.value.length < 5) {
        input.value += value;
        sound('key');
      }

      updateTraining();
    };
  }

  if ($('trainnumber')) {
    $('trainnumber').oninput = () => {
      $('trainnumber').value = $('trainnumber').value.toUpperCase().replace(/[^0-9]/g, '');
      updateTraining();
    };
  }

  if ($('trainCorrect')) {
    $('trainCorrect').onclick = () => {
      if ($('trainnumber')) $('trainnumber').value = '';
      sound('correct');
      updateTraining();
    };
  }

  if ($('trainconfirm')) {
    $('trainconfirm').onclick = () => {
      const value = $('trainnumber')?.value.trim().toUpperCase() || '';
      if (!value) return alert('Digite um número ou escolha BRANCO antes de confirmar.');
      if (value !== 'BRANCO' && !trainingCandidates[value]) {
        return alert('Número não encontrado. Esta simulação não pode ser confirmada.');
      }
      sound('confirm');
      alert('SIMULAÇÃO CONCLUÍDA!\n\nEste foi apenas um treinamento.\nNenhum voto foi registrado.');
      if ($('trainnumber')) $('trainnumber').value = '';
      updateTraining();
    };
  }

  // =========================================================
  // FAIXA AZUL DO PORTAL + DIPLOMAÇÃO (ENVELOPE ANIMADO)
  // =========================================================

  function initPortalTabs() {
    const tabs = document.querySelectorAll('[data-portal-tab]');
    const panels = {
      eleicao: $('portalTab-eleicao'),
      titulo: $('portalTab-titulo'),
      diplomacao: $('portalTab-diplomacao')
    };

    tabs.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.portalTab;
        tabs.forEach(b => b.classList.toggle('active', b === btn));
        Object.entries(panels).forEach(([key, panel]) => {
          panel?.classList.toggle('hidden', key !== target);
        });
      });
    });
  }

  function initDiplomacyFlow() {
    const openBtn = $('diploma-open-btn');
    const codeInput = $('diploma-code-input');
    const errEl = $('diploma-error');
    const stage = $('envelope-stage');
    const wrapper = $('envelope-wrapper');
    const seal = $('wax-seal');
    const hint = $('seal-hint');
    const img = $('diploma-img');
    const meta = $('diploma-meta');
    const dlBtn = $('diploma-download-btn');
    const resetBtn = $('diploma-reset-btn');
    const sparkles = $('diploma-sparkles');

    if (!openBtn || !codeInput || !wrapper || !seal) return;

    openBtn.addEventListener('click', async () => {
      const code = codeInput.value.trim().toUpperCase();
      errEl?.classList.add('hidden');
      if (!code) {
        if (errEl) {
          errEl.textContent = 'Digite o código do diploma.';
          errEl.classList.remove('hidden');
        }
        return;
      }

      try {
        openBtn.disabled = true;
        openBtn.textContent = 'Consultando...';

        const data = await rpc('sesg_get_diploma_by_code', { p_code: code });
        if (!data || !data.image_url) {
          throw new Error('Código não encontrado. Verifique e tente novamente.');
        }

        if (meta) {
          meta.innerHTML = `
            <strong>${esc(data.candidate_name)}</strong> · ${esc(data.office)}<br>
            <small>${esc(data.election_label || 'Eleição 04/2026')} · Código: ${esc(data.code)}</small>
          `;
        }

        img.src = data.image_url;
        dlBtn.href = data.image_url;
        if (sparkles) sparkles.innerHTML = '';
        wrapper.classList.remove('open');
        hint?.classList.remove('hidden');
        dlBtn.classList.add('hidden');
        resetBtn.classList.add('hidden');
        stage.classList.remove('hidden');
      } catch (error) {
        if (errEl) {
          errEl.textContent = error.message || 'Não foi possível abrir o diploma.';
          errEl.classList.remove('hidden');
        }
      } finally {
        openBtn.disabled = false;
        openBtn.textContent = 'Abrir envelope';
      }
    });

    seal.addEventListener('click', () => {
      wrapper.classList.add('open');
      hint?.classList.add('hidden');
      playDiplomacyFanfare();
      spawnDiplomacySparkles();
      setTimeout(() => {
        dlBtn.classList.remove('hidden');
        resetBtn.classList.remove('hidden');
      }, 900);
    });

    resetBtn?.addEventListener('click', () => {
      wrapper.classList.remove('open');
      if (sparkles) sparkles.innerHTML = '';
      stage.classList.add('hidden');
      codeInput.value = '';
      codeInput.focus();
    });
  }

  initPortalTabs();
  initDiplomacyFlow();
  updateTraining();

})();
