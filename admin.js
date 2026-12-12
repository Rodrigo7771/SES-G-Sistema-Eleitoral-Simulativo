(() => {
'use strict'; const $=id=>document.getElementById(id), cfg=window.SESG_CONFIG||{}; let sb,user=null,slug='mgrp',developer=false,elections=[],offices=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say=s=>{if($('status'))$('status').textContent=s};
if(!window.supabase||!cfg.SUPABASE_URL||!cfg.SUPABASE_ANON_KEY){say('Configuração do Supabase ausente.');return}
sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY,{auth:{flowType:'pkce',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true}});
async function rpc(n,a={}){const {data,error}=await sb.rpc(n,a);if(error)throw error;return data}
function fail(e){say('Erro: '+(e?.message||e));alert(e?.message||e)}
$('login').onclick=async()=>{const {error}=await sb.auth.signInWithOAuth({provider:'discord',options:{redirectTo:location.origin+location.pathname}});if(error)fail(error)};
$('logout').onclick=async()=>{await sb.auth.signOut();location.reload()};
async function boot() {
  if (!user) {
    $('login').classList.remove('hidden');
    $('logout').classList.add('hidden');
    $('panel').classList.add('hidden');
    say('Entre com Discord.');
    return;
  }

  try {
    $('login').classList.add('hidden');
    $('logout').classList.remove('hidden');

    say('Verificando permissões...');

    $('who').textContent =
      user.user_metadata?.global_name ||
      user.user_metadata?.name ||
      user.id;

    developer = !!(await rpc('sesg_is_developer'));

    if (!developer) {
      say('Conta sem permissão de Desenvolvedor.');
      $('panel').classList.add('hidden');
      return;
    }

    $('panel').classList.remove('hidden');
    $('developerArea').classList.remove('hidden');

    $('roleTitle').textContent = 'Console do Desenvolvedor';
    $('roleBadge').textContent = 'DESENVOLVEDOR';

    await loadTenants();
    await loadTenant();

    say('Painel carregado.');

  } catch (e) {
    fail(e);
  }
}
async function loadTenants(){const rows=await rpc('sesg_list_tenants');$('tenantList').innerHTML=(rows||[]).map(t=>`<div class="resultrow"><b>${esc(t.name)}</b> · ${esc(t.slug)} · ${t.active?'Ativo':'Inativo'}</div>`).join('')||'Nenhuma comunidade';$('tenantSelect').innerHTML=(rows||[]).map(t=>`<option value="${esc(t.slug)}">${esc(t.name)}</option>`).join('');if(rows?.some(t=>t.slug==='mgrp'))slug='mgrp';$('tenantSelect').value=slug}
async function loadTenant(){slug=$('tenantSelect').value||'mgrp';const t=await rpc('sesg_panel_tenant',{p_slug:slug});$('tenantTitle').textContent=t.name+' · '+t.slug;$('tenantStats').textContent=`${t.elections} eleição(ões) · ${t.members} membro(s)`;await loadElections()}
async function loadElections(){elections=await rpc('sesg_list_elections',{p_slug:slug});$('electionSelect').innerHTML='<option value="">Selecione</option>'+(elections||[]).map(e=>`<option value="${e.id}">${esc(e.name)} — ${esc(e.status)}</option>`).join('');if(elections?.length){$('electionSelect').value=elections[0].id;await loadElection()}else{$('electionDetail').textContent='Nenhuma eleição';$('results').innerHTML=''}}
async function loadElection(){const id=$('electionSelect').value;if(!id)return;const {data,error}=await sb.from('election_offices').select('id,name,display_order,seats,active').eq('election_id',id).order('display_order');if(error)throw error;offices=data||[];$('candidateOffice').innerHTML=offices.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');$('electionDetail').innerHTML=offices.map(o=>`<div class="resultrow"><b>${o.display_order}. ${esc(o.name)}</b> · ${o.seats} vaga(s)</div>`).join('')||'Adicione cargos';await loadCandidates();const e=elections.find(x=>x.id===id);if(['voting_closed','published'].includes(e?.status)){try{const r=await rpc('sesg_results',{p_election:id});$('results').innerHTML='<h3>Apuração</h3>'+(r||[]).map(x=>`<div class="resultrow">${esc(x.office_name)} — ${esc(x.candidate_name)}: ${x.votes}</div>`).join('')}catch(_){$('results').textContent='Apuração indisponível.'}}else $('results').textContent='Apuração disponível após o fechamento das urnas.'}
async function loadCandidates(){const id=$('electionSelect').value;const ids=offices.map(o=>o.id);if(!ids.length){$('candidateList').innerHTML='';return}const {data,error}=await sb.from('candidates').select('id,office_id,number,name,party,photo_url,active').in('office_id',ids).order('number');if(error)throw error;$('candidateList').innerHTML=(data||[]).map(c=>`<div class="resultrow"><b>${esc(c.number)} — ${esc(c.name)}</b> · ${esc(c.party||'Sem partido')} <button type="button" data-delete-candidate="${c.id}">Excluir</button></div>`).join('')||'Nenhum candidato cadastrado';document.querySelectorAll('[data-delete-candidate]').forEach(b=>b.onclick=async()=>{if(!confirm('Excluir este candidato?'))return;try{const {error}=await sb.from('candidates').delete().eq('id',b.dataset.deleteCandidate);if(error)throw error;await loadCandidates()}catch(e){fail(e)}})}
$('tenantSelect').onchange=()=>loadTenant().catch(fail);
$('tenantForm').onsubmit=async ev=>{ev.preventDefault();try{await rpc('sesg_create_tenant',{p_name:$('tenantName').value,p_slug:$('tenantSlug').value.toLowerCase().trim()});$('tenantForm').reset();await loadTenants()}catch(e){fail(e)}};
$('memberForm').onsubmit=async ev=>{ev.preventDefault();try{await rpc('sesg_set_member',{p_slug:slug,p_user_id:$('memberUid').value.trim(),p_role:$('memberRole').value,p_permissions:{}});$('memberForm').reset();alert('Acesso atualizado.')}catch(e){fail(e)}};
$('electionForm').onsubmit=async ev=>{ev.preventDefault();try{await rpc('sesg_create_election',{p_slug:slug,p_name:$('electionName').value,p_description:$('electionDescription').value});$('electionForm').reset();await loadElections()}catch(e){fail(e)}};
$('electionSelect').onchange=()=>loadElection().catch(fail);
$('officeForm').onsubmit=async ev=>{ev.preventDefault();try{await rpc('sesg_add_office',{p_election:$('electionSelect').value,p_name:$('officeName').value,p_order:Number($('officeOrder').value),p_seats:Number($('officeSeats').value)});$('officeForm').reset();await loadElection()}catch(e){fail(e)}};
$('candidateForm').onsubmit=async ev=>{ev.preventDefault();try{let photo=$('candidatePhoto')?.value||null;const file=$('candidateFile')?.files?.[0];if(file){if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('Use JPG, PNG ou WEBP de até 5 MB.');const path=`${slug}/${$('electionSelect').value}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;const {error}=await sb.storage.from('sesg-candidate-photos').upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;photo=sb.storage.from('sesg-candidate-photos').getPublicUrl(path).data.publicUrl}await rpc('sesg_add_candidate',{p_office:$('candidateOffice').value,p_number:$('candidateNumber').value,p_name:$('candidateName').value,p_party:$('candidateParty').value,p_photo:photo,p_running_mate:null});$('candidateForm').reset();await loadCandidates();alert('Candidato cadastrado.')}catch(e){fail(e)}};
document.querySelectorAll('[data-state]').forEach(b=>b.onclick=async()=>{const id=$('electionSelect').value;if(!id)return alert('Selecione uma eleição.');const labels={open:'abrir votação',paused:'pausar',voting_closed:'fechar as urnas',published:'publicar resultados'};if(!confirm(`Confirma ${labels[b.dataset.state]}?`))return;try{await rpc('sesg_set_election_status',{p_election:id,p_status:b.dataset.state});await loadElections()}catch(e){fail(e)}});
if($('searchVoters'))$('searchVoters').onsubmit=async ev=>{ev.preventDefault();try{const rows=await rpc('sesg_search_voters',{p_slug:slug,p_term:$('voterTerm').value.trim()});$('voterResults').innerHTML=(rows||[]).map(r=>`<div class="resultrow"><b>${esc(r.title_number)} — ${esc(r.display_name)}</b><br>UID: ${esc(r.discord_user_id)}<br>${esc(r.election_name||'Sem participação registrada')} ${r.voted_at?'· '+new Date(r.voted_at).toLocaleString('pt-BR'):''}</div>`).join('')||'Nenhum eleitor encontrado.'}catch(e){fail(e)}};
sb.auth.onAuthStateChange((_event, session) => {
  user = session?.user || null;
  setTimeout(() => boot(), 0);
});

sb.auth.getSession().then(({ data, error }) => {
  if (error) {
    fail(error);
    return;
  }

  user = data.session?.user || null;
  boot();
}).catch(fail);
})();
