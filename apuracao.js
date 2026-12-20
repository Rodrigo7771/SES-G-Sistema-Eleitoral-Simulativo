(() => {
  'use strict';

  const cfg = window.SESG_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const electionId = params.get('id');
  const OFFICE_DURATION_MS = 300000;
  const YT_VIDEO_ID = 'TfN_3ov44eQ';
  const BANNER_IMAGE = 'banner.png'; // Nome da imagem que você subiu no GitHub

  const $ = id => document.getElementById(id);

  let sb;
  let groups = [];
  let broadcastSettings = null;
  let current = 0;
  let timer = null;
  let musicPlaying = false;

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

  function showPreBroadcastScreen() {
    if ($('preBroadcastOverlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'preBroadcastOverlay';
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: #0b1220 url('${BANNER_IMAGE}') center center / cover no-repeat;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      padding: 32px;
      box-sizing: border-box;
    `;

    overlay.innerHTML = `
      <div id="ytMusicWrap" style="position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;"></div>
      <div style="
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        justify-content: center;
        align-items: center;
        background: rgba(11, 18, 32, 0.72);
        backdrop-filter: blur(8px);
        padding: 14px 20px;
        border-radius: 14px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        box-shadow: 0 12px 32px rgba(0,0,0,0.45);
      ">
        <button id="btnToggleMusic" type="button" style="
          padding: 12px 18px;
          border-radius: 9px;
          border: 1px solid #475467;
          background: #101828;
          color: #f9fafb;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
        ">🔊 Ativar música</button>

        <button id="btnStartBroadcast" type="button" style="
          padding: 12px 24px;
          border-radius: 9px;
          border: 0;
          background: #12b76a;
          color: #0b1220;
          font-size: 15px;
          font-weight: 900;
          letter-spacing: 0.4px;
          cursor: pointer;
        ">▶ INICIAR APURAÇÃO</button>
      </div>
    `;

    document.body.appendChild(overlay);

    const toggleBtn = $('btnToggleMusic');
    const ytWrap = $('ytMusicWrap');

    toggleBtn?.addEventListener('click', () => {
      if (!musicPlaying) {
        ytWrap.innerHTML = `<iframe
          width="10"
          height="10"
          src="https://www.youtube.com/embed/${YT_VIDEO_ID}?autoplay=1&loop=1&playlist=${YT_VIDEO_ID}&controls=0&enablejsapi=1"
          allow="autoplay; encrypted-media"
          frameborder="0"
        ></iframe>`;
        musicPlaying = true;
        toggleBtn.textContent = '🔇 Parar música';
      } else {
        ytWrap.innerHTML = '';
        musicPlaying = false;
        toggleBtn.textContent = '🔊 Ativar música';
      }
    });

    $('btnStartBroadcast')?.addEventListener('click', () => {
      ytWrap.innerHTML = ''; // Para a música ao iniciar
      musicPlaying = false;
      overlay.remove();
      say('Apuração disponível. Iniciando transmissão...');
      renderOffice();
    });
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

  function buildBallotSequence(office) {
    const sequence = [];
    const pool = [];

    office.candidates.forEach((c, idx) => {
      for (let v = 0; v < c.votes; v++) {
        const seed = hash32(`${electionId || ''}:${office.id}:${c.id}:${v}`);
        let r = (seed % 10000) / 10000;

        if (idx === 1) r = Math.pow(r, 1.35);
        else if (idx === 0) r = Math.pow(r, 0.78);

        pool.push({ idx, r });
      }
    });

    pool.sort((a, b) => a.r - b.r);
    pool.forEach(item => sequence.push(item.idx));
    return sequence;
  }

  function applyCandidateOrder(office, votesList) {
    const containerEl = $('candidateResults');
    if (!containerEl) return;
    containerEl.style.display = 'flex';
    containerEl.style.flexDirection = 'column';
    office.candidates.forEach((_c, i) => {
      const card = containerEl.children[i];
      if (card) card.style.order = String(-(votesList[i] || 0));
    });
  }

  function renderOffice() {
    clearInterval(timer);

    const office = groups[current];
    if (!office) return renderFinal();

    const content = $('broadcastContent');
    const showMap = broadcastSettings?.map_enabled !== false;

    content.innerHTML = `
      <div class="office-title">
        <span class="badge">CARGO ${current + 1} DE ${groups.length}</span>
        <h2>${esc(office.name)}</h2>
        <p id="urnasPct">Urnas apuradas: 0.0% · Ciclo de 120s</p>
        <div style="max-width:460px;height:10px;margin:10px auto 0;background:#1e293b;border-radius:999px;overflow:hidden;">
          <div id="overallProgressBar" style="width:0%;height:100%;background:linear-gradient(90deg,#12b76a,#32d583);transition:width .25s linear;"></div>
        </div>
      </div>

      <div class="${showMap ? 'broadcast-grid' : ''}">
        <div id="candidateResults" style="display:flex;flex-direction:column;">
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

    const ballotSeq = buildBallotSequence(office);
    const totalValidBallots = ballotSeq.length;
    const shownVotes = office.candidates.map(() => 0);
    let revealedCount = 0;
    let lastMapUpdateSec = -10;

    const duration = OFFICE_DURATION_MS;
    const start = Date.now();

    timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - start) / duration);
      const elapsedSec = Math.floor((Date.now() - start) / 1000);
      const targetRevealed = Math.min(
        totalValidBallots,
        Math.floor(totalValidBallots * progress)
      );

      while (revealedCount < targetRevealed) {
        const candIdx = ballotSeq[revealedCount];
        shownVotes[candIdx] = (shownVotes[candIdx] || 0) + 1;
        revealedCount++;
      }

      const shownValidSum = revealedCount;
      const shownBlank = Math.floor(office.blank * progress);
      const shownNull = Math.floor(office.null * progress);

      if ($('urnasPct')) {
        $('urnasPct').textContent = `Urnas apuradas: ${(progress * 100).toFixed(1)}% · Ciclo de 120s`;
      }
      if ($('overallProgressBar')) {
        $('overallProgressBar').style.width = (progress * 100).toFixed(1) + '%';
      }

      if (
        showMap &&
        window.SESG_BROADCAST_MAP?.updateProgress &&
        (elapsedSec - lastMapUpdateSec >= 10 || progress >= 1)
      ) {
        lastMapUpdateSec = elapsedSec;
        window.SESG_BROADCAST_MAP.updateProgress(progress);
      }

      if ($('sumValid')) $('sumValid').textContent = shownValidSum;
      if ($('sumBlank')) $('sumBlank').textContent = shownBlank;
      if ($('sumNull')) $('sumNull').textContent = shownNull;
      if ($('sumTotal')) $('sumTotal').textContent = shownValidSum + shownBlank + shownNull;

      office.candidates.forEach((_c, i) => {
        const v = shownVotes[i] || 0;
        const pct = shownValidSum > 0 ? (v / shownValidSum) * 100 : 0;

        const voteEl = $('votes' + i);
        const percentEl = $('percent' + i);
        const barEl = $('bar' + i);

        if (voteEl) voteEl.textContent = v;
        if (percentEl) percentEl.textContent = pct.toFixed(1) + '%';
        if (barEl) barEl.style.width = pct.toFixed(1) + '%';
      });

      applyCandidateOrder(office, shownVotes);

      const remaining = Math.ceil((duration - (Date.now() - start)) / 1000);
      if ($('countdown')) {
        $('countdown').textContent = remaining > 0
          ? `Apurando votos · ${remaining}s restantes`
          : 'Apuração deste cargo concluída.';
      }

      if (progress >= 1) {
        clearInterval(timer);

        const realValid = office.validVotes || 0;
        const finalVotes = office.candidates.map(c => c.votes);

        if ($('urnasPct')) $('urnasPct').textContent = '100.0% das urnas apuradas · Resultado oficial';
        if ($('overallProgressBar')) $('overallProgressBar').style.width = '100%';
        if (showMap && window.SESG_BROADCAST_MAP?.updateProgress) {
          window.SESG_BROADCAST_MAP.updateProgress(1);
        }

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

        applyCandidateOrder(office, finalVotes);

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
                    <p><b>${esc(f.number)} — ${esc(f.name)}</b></p>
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

      say('Aguardando início da transmissão...');
      showPreBroadcastScreen();
    } catch (error) {
      $('broadcastContent').innerHTML =
        `<div class="broadcast-error">${esc(error.message)}</div>`;
      say('Não foi possível iniciar a transmissão.');
    }
  }

  boot();
})();
