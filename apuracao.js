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

  function getDramaticVotes(office, progress) {
    const cands = office.candidates;
    const realValid = office.validVotes || 0;

    if (!cands.length || realValid === 0) {
      return cands.map(() => 0);
    }

    if (progress >= 0.995) {
      return cands.map(c => c.votes);
    }

    const totalShown = Math.max(1, Math.round(realValid * progress));
    const envelope = progress < 0.96
      ? Math.sin(Math.min(1, progress / 0.96) * Math.PI)
      : 0;

    const rawWeights = cands.map((c, idx) => {
      const baseShare = c.votes / realValid;
      const seed = hash32(`${electionId || ''}:${office.id}:${c.id}`) % 1000;
      const freq = 2.6 + (seed % 18) / 10;
      const phase = (seed / 1000) * Math.PI * 2;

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

    if (progress > 0.88) {
      const blend = Math.min(1, (progress - 0.88) / 0.12);
      const targetProgress = cands.map(c => Math.round(c.votes * progress));
      return simulated.map((sim, i) =>
        Math.round(sim * (1 - blend) + targetProgress[i] * blend)
      );
    }

    return simulated;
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
        <span class="badge">CARGO ${current + 1} DE${groups.length}</span>
        <h2>${esc(office.name)}</h2>
        <p id="urnasPct">Apuração das urnas: 0.0% · Ciclo de 120s</p>
      </div>

      <div class="${showMap ? 'broadcast-grid' : ''}">
        <div id="candidateResults" style="display
