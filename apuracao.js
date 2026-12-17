(() => {
'use strict';

const cfg = window.SESG_CONFIG || {};
const params = new URLSearchParams(location.search);
const electionId = params.get('id');

const $ = id => document.getElementById(id);

let sb;
let groups = [];
let current = 0;
let timer = null;
let started = false;

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&#39;'
}[c]));

function say(message) {
  $('broadcastStatus').textContent = message;
}

async function loadResults() {
  if (!electionId) throw new Error('Identificador da eleição ausente.');

  const {data,error} = await sb.rpc('sesg_broadcast_results',{
    p_election:electionId
  });

  if(error) throw error;

  if(!data || !data.length) {
    throw new Error('Não existem dados disponíveis para esta apuração.');
  }

  const map = new Map();

  data.forEach(row => {
    if(!map.has(row.office_id)) {
      map.set(row.office_id,{
        id:row.office_id,
        name:row.office_name,
        order:row.office_order,
        candidates:[],
        blank:Number(row.blank_votes || 0),
        null:Number(row.null_votes || 0),
        total:Number(row.total_votes || 0)
      });
    }

    const office = map.get(row.office_id);

    if(row.candidate_id) {
      office.candidates.push({
        id:row.candidate_id,
        number:row.candidate_number,
        name:row.candidate_name,
        party:row.party,
        photo:row.photo_url,
        votes:Number(row.votes || 0)
      });
    }
  });

  groups = [...map.values()].sort((a,b)=>a.order-b.order);

  groups.forEach(office => {
    office.candidates.sort((a,b)=>b.votes-a.votes);
  });

  $('electionName').textContent = data[0].election_name;
}

function renderOffice() {
  clearInterval(timer);

  const office = groups[current];
  if(!office) return renderFinal();

  const content = $('broadcastContent');

  content.innerHTML = `
    <div class="office-title">
      <span class="badge">CARGO ${current+1} DE ${groups.length}</span>
      <h2>${esc(office.name)}</h2>
      <p>Resultado oficial dos votos registrados</p>
    </div>

    <div id="candidateResults">
      ${office.candidates.map((c,i)=>`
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

    <div class="broadcast-summary">
      <span>Brancos: <b>${office.blank}</b></span>
      <span>Nulos: <b>${office.null}</b></span>
      <span>Total: <b>${office.total}</b></span>
    </div>
  `;

  $('broadcastActions').innerHTML = `
    <p id="countdown">Apresentando resultado...</p>
    <button id="nextOffice" disabled>Próximo cargo</button>
  `;

  const duration = 45000;
  const start = Date.now();

  timer = setInterval(() => {
    const progress = Math.min(1,(Date.now()-start)/duration);

    office.candidates.forEach((c,i)=>{
      const percentage = office.total
        ? c.votes/office.total*100
        : 0;

      const shown = Math.floor(c.votes*progress);
      const shownPercent = percentage*progress;

      const voteEl = $('votes'+i);
      const percentEl = $('percent'+i);
      const barEl = $('bar'+i);

      if(voteEl) voteEl.textContent = shown;
      if(percentEl) percentEl.textContent = shownPercent.toFixed(1)+'%';
      if(barEl) barEl.style.width = (percentage*progress)+'%';
    });

    const remaining = Math.ceil((duration-(Date.now()-start))/1000);

    $('countdown').textContent =
      remaining > 0
        ? `Apresentando resultado · ${remaining}s`
        : 'Resultado apresentado.';

    if(progress>=1) {
      clearInterval(timer);

      office.candidates.forEach((c,i)=>{
        $('votes'+i).textContent = c.votes;
        $('percent'+i).textContent =
          (office.total ? c.votes/office.total*100 : 0).toFixed(1)+'%';
        $('bar'+i).style.width =
          (office.total ? c.votes/office.total*100 : 0)+'%';
      });

      $('nextOffice').disabled = false;
      $('nextOffice').onclick = nextOffice;

      say('Resultado do cargo apresentado.');
    }
  },100);
}

function nextOffice() {
  current++;

  if(current>=groups.length) {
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
      <p>Resultados finais de todos os cargos.</p>

      ${groups.map(office=>{
        const sorted = [...office.candidates].sort((a,b)=>b.votes-a.votes);
        const winners = sorted.slice(0,1);

        return `
          <div class="broadcast-winner">
            <h3>${esc(office.name)}</h3>
            ${winners.length
              ? winners.map(w=>`
                <p><b>${esc(w.number)} — ${esc(w.name)}</b></p>
                <p>${esc(w.party || 'Sem partido')} · ${w.votes} votos</p>
              `).join('')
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
    if(!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
      throw new Error('Configuração do Supabase ausente.');
    }

    sb = window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY
    );

    await loadResults();

    say('Apuração disponível. Iniciando transmissão...');
    renderOffice();

  } catch(error) {
    $('broadcastContent').innerHTML =
      `<div class="broadcast-error">${esc(error.message)}</div>`;

    say('Não foi possível iniciar a transmissão.');
  }
}

boot();
})();
