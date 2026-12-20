(() => {
  'use strict';

  const cfg = window.SESG_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const electionId = params.get('id');
  const OFFICE_DURATION_MS = 120000;

  const $ = id => document.getElementById(id);

  let sb;
  let groups = [];
  let broadcastSettings = null;
  let current = 0;
  let timer = null;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  function say(message) {
    if ($('broadcastStatus')) $('broadcastStatus').textContent = message;
  }

  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  async function loadSettings() {
    broadcastSettings = null;
    if (!electionId) return;

    try {
      const { data, error } = await sb.rpc('sesg_get_broadcast_settings', {
        p_election: electionId
      });
      if (error) return;

      const row = Array.isArray(data) ? data[0] : data;
      if (row && typeof row === 'object') {
        broadcastSettings = row;
      }
    } catch {
      broadcastSettings = null;
    }
  }

  function orderGroupsWithStartOffice(rawGroups) {
    const startId = broadcastSettings?.start_office_id;
    if (!startId) return rawGroups;

    const idx = rawGroups.findIndex(g => String(g.id) === String(startId));
    if (idx <= 0) return rawGroups;

    return [
      rawGroups[idx],
      ...rawGroups.slice(0, idx),
      ...rawGroups.slice(idx + 1)
    ];
  }

  async function loadResults() {
    if (!electionId) throw new Error('Identificador da eleição ausente.');

    const { data, error } = await sb.rpc('sesg_broadcast_results', {
      p_election: electionId
    });

    if (error) throw error;

    if (!data || !data.length) {
      throw new Error('Não existem dados disponíveis para esta apuração.');
    }

    const map = new Map();

    data.forEach(row => {
      if (!map.has(row.office_id)) {
        map.set(row.office_id, {
          id: row.office_id,
          name: row.office_name,
          order: row.office_order,
          candidates: [],
          blank: Number(row.blank_votes || 0),
          null: Number(row.null_votes || 0),
          total: Number(row.total_votes || 0)
        });
      }

      const office = map.get(row.office_id);

      if (row.candidate_id) {
        office.candidates.push({
          id: row.candidate_id,
          number: row.candidate_number,
          name: row.candidate_name,
          party: row.party,
          photo: row.photo_url,
          votes: Number(row.votes || 0)
        });
      }
    });

    const sorted = [...map.values()].sort((a, b) => a.order - b.order);
    sorted.forEach(office => {
      office.candidates.sort((a, b) => b.votes - a.votes);
      office.validVotes = office.candidates.reduce((sum, c) => sum + c.votes, 0);
    });

    groups = orderGroupsWithStartOffice(sorted);
    if ($('electionName')) $('electionName').textContent = data[0].election_name;
  }

  /**
   * Calcula a curva de votos simulada durante a apuração (0..1)
   * com reviravoltas realistas até convergir 100% no resultado oficial.
   */
  function getDramaticVotes(office, progress) {
    const cands = office.candidates;
    const realValid = office.validVotes || 0;

    if (!cands.length || realValid === 0) {
      return cands.map(() => 0);
    }

    // Convergência final garantida
    if (progress >= 0.995) {
      return cands.map(c => c.votes);
    }

    // Quantidade total de votos "apurados" até este instante
    const totalShown = Math.max(1, Math.round(realValid * progress));

    // Envoltória de drama: forte entre 10% e 82%, zera suavemente até 96%
    const envelope = progress < 0.96
      ? Math.sin(Math.min(1, progress / 0.96) * Math.PI)
      : 0;

    // Fase de oscilação para gerar reviravoltas naturais (empates e viradas)
    const rawWeights = cands.map((c, idx) => {
      const baseShare = c.votes / realValid;
      const seed = hash32(`${electionId || ''}:${office.id}:${c.id}`) % 1000;
      const freq = 2.6 + (seed % 18) / 10; // ~2.6 a 4.3 ciclos de virada
      const phase = (seed / 1000) * Math.PI * 2;

      // Dá um leve empurrão extra ao 2º colocado no meio da apuração para gerar viradas
      const underdogBoost = idx === 1
        ? 0.085 * Math.sin(progress * Math.PI * 3.1 + 0.4) * envelope
        : 0;

      const leaderDip = idx === 0
        ? -0.075 * Math.sin(progress * Math.PI * 3.1 + 0.4) * envelope
        : 0;

      const wave = Math.sin(progress * Math.PI * 2 * freq + phase) * 0.055 * envelope;

      return Math.max(0.015, baseShare + wave + underdogBoost + leaderDip);
    });

    const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
    const simulated = rawWeights.map(w => Math.round((w / weightSum) * totalShown));

    // Nos últimos 8%, faz a transição suave (lerp) para os votos reais
    if (progress > 0.88) {
      const blend = Math.min(1, (progress - 0.88) / 0.12);
      const targetProgress = cands.map(c => Math.round(c.votes * progress));
      return simulated.map((sim, i) =>
        Math.round(sim * (1 - blend) + targetProgress[i] * blend)
      );
    }

    return simulated;
  }

  function renderOffice() {
    clearInterval(timer);

    const office = groups[current];
    if (!office) return renderFinal();

    const content = $('broadcastContent');
    const showMap = broadcastSettings?.map_enabled !== false;

    content.innerHTML = `
      <div class="office-title">
        <span class="badge">CARGO ${current + 1} DE${groups.length}</span>
        <h2>${esc(office.name)}</h2>
        <p id="urnasPct">Apuração das urnas: 0.0% · Ciclo de 120s</p>
      </div>

      <div class="${showMap ? 'broadcast-grid' : ''}">
        <div id="candidateResults">
          ${office.candidates.map((c, i) => `
            <div class="broadcast-candidate">
              <div class="candidate-number">${esc(c.number)}</div>

              ${c.photo
                ? `<img src="${esc(c.photo)}" alt="">`
                : `<div class="photo-placeholder">FOTO</div>`}

              <div class="candidate-info">
                <div class="candidate-name">${esc(c.name)}</div>
                <div class="candidate-party">${esc(c.party || 'Sem partido')}</div>
                <div class="bar-bg">
                  <div class="bar-fill" id="bar${i}"></div>
                </div>
              </div>

              <div class="candidate-votes">
                <span id="votes${i}">0</span>
                <small id="percent${i}">0.0%</small>
              </div>
            </div>
          `).join('')}
        </div>

        <aside id="broadcastMapArea" class="${showMap ? '' : 'hidden'}"></aside>
      </div>

      <div class="broadcast-summary">
        <span>Válidos: <b id="sumValid">0</b></span>
        <span>Brancos: <b id="sumBlank">0</b></span>
        <span>Nulos: <b id="sumNull">0</b></span>
        <span>Total: <b id="sumTotal">0</b></span>
      </div>
    `;

    if (showMap && window.SESG_BROADCAST_MAP) {
      window.SESG_BROADCAST_MAP.render(
        $('broadcastMapArea'),
        broadcastSettings,
        office,
        electionId
      );
    }

    $('broadcastActions').innerHTML = `
      <p id="countdown">Apurando votos · 120s</p>
      <button id="nextOffice" disabled>Próximo cargo</button>
    `;

    const duration = OFFICE_DURATION_MS;
    const start = Date.now();

    timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - start) / duration);
      const shownVotes = getDramaticVotes(office, progress);
      const shownValidSum = shownVotes.reduce((a, b) => a + b, 0);

      const shownBlank = Math.round(office.blank * progress);
      const shownNull = Math.round(office.null * progress);

      if ($('urnasPct')) {
        $('urnasPct').textContent = `Urnas apuradas: ${(progress * 100).toFixed(1)}% · Ciclo de 120s`;
      }
      if ($('sumValid')) $('sumValid').textContent = shownValidSum;
      if ($('sumBlank')) $('sumBlank').textContent = shownBlank;
      if ($('sumNull')) $('sumNull').textContent = shownNull;
      if ($('sumTotal')) $('sumTotal').textContent = shownValidSum + shownBlank + shownNull;

      office.candidates.forEach((c, i) => {
        const v = shownVotes[i] || 0;
        const pct = shownValidSum > 0 ? (v / shownValidSum) * 100 : 0;

        const voteEl = $('votes' + i);
        const percentEl = $('percent' + i);
        const barEl = $('bar' + i);

        if (voteEl) voteEl.textContent = v;
        if (percentEl) percentEl.textContent = pct.toFixed(1) + '%';
        if (barEl) barEl.style.width = pct.toFixed(1) + '%';
      });

      const remaining = Math.ceil((duration - (Date.now() - start)) / 1000);
      if ($('countdown')) {
        $('countdown').textContent = remaining > 0
          ? `Apurando votos · ${remaining}s restantes`
          : 'Apuração deste cargo concluída.';
      }

      if (progress >= 1) {
        clearInterval(timer);

        const realValid = office.validVotes || 0;
        if ($('urnasPct')) $('urnasPct').textContent = '100.0% das urnas apuradas · Resultado oficial';
        if ($('sumValid')) $('sumValid').textContent = realValid;
        if ($('sumBlank')) $('sumBlank').textContent = office.blank;
        if ($('sumNull')) $('sumNull').textContent = office.null;
        if ($('sumTotal')) $('sumTotal').textContent = office.total;

        office.candidates.forEach((c, i) => {
          const pct = realValid > 0 ? (c.votes / realValid) * 100 : 0;
          if ($('votes' + i)) $('votes' + i).textContent = c.votes;
          if ($('percent' + i)) $('percent' + i).textContent = pct.toFixed(1) + '%';
          if ($('bar' + i)) $('bar' + i).style.width = pct.toFixed(1) + '%';
        });

        const nextBtn = $('nextOffice');
        if (nextBtn) {
          nextBtn.disabled = false;
          nextBtn.onclick = nextOffice;
        }

        say('Resultado oficial do cargo apresentado.');
      }
    }, 250);
  }

  function nextOffice() {
    current++;
    if (current >= groups.length) {
      renderFinal();
    } else {
      renderOffice();
    }
  }

  function renderFinal() {
    clearInterval(timer);

    $('broadcastContent').innerHTML = `
      <div class="broadcast-final">
        <h2>Apuração concluída!</h2>
        <p>Resultados finais de todos os cargos (percentuais sobre votos válidos).</p>

        ${groups.map(office => {
          const sorted = [...office.candidates].sort((a, b) => b.votes - a.votes);
          const valid = office.validVotes || 0;
          const leader = sorted[0];
          const leaderPct = valid > 0 && leader ? (leader.votes / valid) * 100 : 0;
          const needsRunoff = sorted.length >= 2 && valid > 0 && leaderPct <= 50;

          if (needsRunoff) {
            const finalists = sorted.slice(0, 2);
            return `
              <div class="broadcast-winner">
                <h3>${esc(office.name)}</h3>
                <p style="display:inline-block;background:#b58b35;color:#101827;padding:5px 12px;border-radius:6px;font-weight:900;font-size:12px;letter-spacing:1px;margin:8px 0;">
                  2º TURNO CONFIRMADO
                </p>
                ${finalists.map(f => {
                  const pct = valid > 0 ? ((f.votes / valid) * 100).toFixed(1) : '0.0';
                  return `
                    <p><b>${esc(f.number)} —${esc(f.name)}</b></p>
                    <p>${esc(f.party || 'Sem partido')} · ${f.votes} votos (${pct}% dos válidos)</p>
                  `;
                }).join('')}
              </div>
            `;
          }

          return `
            <div class="broadcast-winner">
              <h3>${esc(office.name)}</h3>
              ${leader
                ? `
                 <p><b>${esc(leader.number)} — ${esc(leader.name)}</b></p>
                  <p>${esc(leader.party || 'Sem partido')} · ${leader.votes} votos (${leaderPct.toFixed(1)}% dos válidos)</p>
                `
                : '<p>Nenhum candidato cadastrado.</p>'}
            </div>
          `;
        }).join('')}
      </div>
    `;

    $('broadcastActions').innerHTML =
      '<button onclick="location.reload()">Recarregar resultados</button>';

    say('Transmissão concluída.');
  }

  async function boot() {
    try {
      if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
        throw new Error('Configuração do Supabase ausente.');
      }

      sb = window.supabase.createClient(
        cfg.SUPABASE_URL,
        cfg.SUPABASE_ANON_KEY
      );

      await loadSettings();
      await loadResults();

      say('Apuração disponível. Iniciando transmissão...');
      renderOffice();
    } catch (error) {
      $('broadcastContent').innerHTML =
        `<div class="broadcast-error">${esc(error.message)}</div>`;
      say('Não foi possível iniciar a transmissão.');
    }
  }

  boot();
})();
