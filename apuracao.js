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
        <p>Resultado oficial dos votos registrados · Ciclo de 120s</p>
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
                <small id="percent${i}">0%</small>
              </div>
            </div>
          `).join('')}
        </div>

        <aside id="broadcastMapArea" class="${showMap ? '' : 'hidden'}"></aside>
      </div>

      <div class="broadcast-summary">
        <span>Válidos: <b>${office.validVotes}</b></span>
        <span>Brancos: <b>${office.blank}</b></span>
        <span>Nulos: <b>${office.null}</b></span>
        <span>Total: <b>${office.total}</b></span>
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
      <p id="countdown">Apresentando resultado · 120s</p>
      <button id="nextOffice" disabled>Próximo cargo</button>
    `;

    const duration = OFFICE_DURATION_MS;
    const start = Date.now();
    const denom = office.validVotes > 0 ? office.validVotes : office.total;

    timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - start) / duration);

      office.candidates.forEach((c, i) => {
        const percentage = denom ? (c.votes / denom) * 100 : 0;
        const shown = Math.floor(c.votes * progress);
        const shownPercent = percentage * progress;

        const voteEl = $('votes' + i);
        const percentEl = $('percent' + i);
        const barEl = $('bar' + i);

        if (voteEl) voteEl.textContent = shown;
        if (percentEl) percentEl.textContent = shownPercent.toFixed(1) + '%';
        if (barEl) barEl.style.width = shownPercent + '%';
      });

      const remaining = Math.ceil((duration - (Date.now() - start)) / 1000);
      if ($('countdown')) {
        $('countdown').textContent = remaining > 0
          ? `Apresentando resultado · ${remaining}s`
          : 'Resultado apresentado.';
      }

      if (progress >= 1) {
        clearInterval(timer);

        office.candidates.forEach((c, i) => {
          const pct = denom ? (c.votes / denom) * 100 : 0;
          if ($('votes' + i)) $('votes' + i).textContent = c.votes;
          if ($('percent' + i)) $('percent' + i).textContent = pct.toFixed(1) + '%';
          if ($('bar' + i)) $('bar' + i).style.width = pct + '%';
        });

        const nextBtn = $('nextOffice');
        if (nextBtn) {
          nextBtn.disabled = false;
          nextBtn.onclick = nextOffice;
        }

        say('Resultado do cargo apresentado.');
      }
    }, 100);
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
                  <p><b>${esc(leader.number)} —${esc(leader.name)}</b></p>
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
