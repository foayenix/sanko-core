import {people,roles,stages,questions,visit,transition} from './field-flow.js';

const root=document.getElementById('sanko-field');
const mode=root.dataset.mode;
const demo=mode==='demo';
const embedded=root.hasAttribute('data-room');
const storage='sanko.field.rehearsal.v1';
const empty=()=>Object.keys(people).map(visit);
let records=empty(), chosen=records[0].id, role=demo?'agent':'owner', ticket='', notice='', issued='', busy=false;
let lockTimer;
const drafts=new Map();
const log=[];
function play(id,who,cmd,at) {
  if (!Object.hasOwn(people,id)||!Number.isSafeInteger(at)) throw Error('Invalid demo.');
  const actor={owner:'Felix',agent:people[id].agent,practitioner:people[id].name}[who];
  records=records.map(x=>x.id===id?transition(x,who,cmd,actor,at):x);
  log.push([id,who,cmd,at]);
  if(cmd.action==='withdraw') {
    // Store only the terminal status, never withdrawn answers or feedback.
    for(let i=log.length-1;i>=0;i--) if(log[i][0]===id) log.splice(i,1);
    log.push([id,'withdrawn',null,at]);
  }
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const paths={
  agent:'M3 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M6 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M17 9l2 2 4-5',
  practitioner:'M3 4h18v13H9l-5 4V4M8 9h8m-8 4h5',
  owner:'M5 3h14v18H5zM8 12l3 3 5-6',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
  pin:'M12 22S4 14 4 10a8 8 0 1 1 16 0c0 4-8 12-8 12M9 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  reload:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
};
const icon=id=>`<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`;
const btn=(act,label,cls='')=>`<button type="button" data-act="${act}" class="${cls}">${label}</button>`;
const main=(act,label)=>btn(act,label+' <span aria-hidden="true">→</span>','go');
const cur=()=>records.find(r=>r.id===chosen);
const tag=s=>`<small class="tag ${s}">${stages[s]}</small>`;
const word=(x,y)=>`<div class="f-label">${x}</div><h2 tabindex="-1">${y}</h2>`;
const switches=(which,title)=>demo?main('role-'+which,title):'<p class="f-soft">Waiting for '+roles[which]+'. Refresh to check for updates.</p>';
const privacy='Private notes only. No audio, photos, training, research, publication or commercial reuse.';
function step(r) {
  const index=['assigned','permission','draft','readback','review','approved'].indexOf(r.stage==='returned'?'draft':r.stage);
  return index<0?'':`<div class="f-steps">${['Visit','Consent','Interview','Read-back','Review','Approved'].map((label,i)=>
    `<span class="${i<index?'done':i===index?'here':''}" ${i===index?'aria-current="step"':''}>${label}</span>`).join('')}</div>`;
}
function capture(r,p) {
  const saved=drafts.get(r.id);
  const picks=saved?.seq===r.seq?saved.answers:r.answers;
  return word('Field notes · '+p.language,'Record the interview')+
    (r.reason?`<div class="f-warn"><b>Correction requested</b><br>${esc(r.reason)}</div>`:'')+
    `<blockquote>“${p.quote}”<footer>${p.name} · Sample response in English</footer></blockquote>
    <p>Choose what you heard. Leave any uncertainty visible.</p>
    <form id="field-interview">${questions.map(([title,label,opts],i)=>`<fieldset><legend>${i+1}. ${label}</legend>
      ${opts.map((v,j)=>`<label><input type="radio" name="q${i}" value="${j}" required ${picks[i]===v?'checked':''}><span>${v}</span></label>`).join('')}</fieldset>`).join('')}
    <p class="f-soft">${privacy}</p>
    <button class="go">Send for read-back →</button></form>`;
}
function table(r) {
  const prev=r.versions.at(-2)?.answers;
  return `<dl>${questions.map(([title],i)=>`<div><dt>${title}</dt><dd>${prev&&prev[i]!==r.answers[i]?'<del>'+prev[i]+'</del> → ':''}${r.answers[i]}</dd></div>`).join('')}
    <div><dt>Botanical identity</dt><dd>Unverified · local name only</dd></div></dl><p class="f-soft">${icon('lock')}${privacy}</p>`;
}
const reasonBox=()=>`<label class="f-reason" for="field-note">Decision note <small>Required · fictional details only</small></label>
<textarea id="field-note" rows="3" maxlength="300" placeholder="Explain your decision so the next person understands it."></textarea>`;
function detail(r,p) {
  const s=r.stage, entry=role==='agent', holder=role==='practitioner', owner=role==='owner';
  const title='Record '+r.id+' · Version '+r.v;
  if (s==='declined'||s==='withdrawn') return word('Visit closed',stages[s])+'<p>No interview answers are retained. Choose another scheduled visit.</p>';
  if (s==='approved') return word(title,'Record approved')+`<p>Practitioner confirmation and owner approval match version ${r.v}. This stays in the fictional register.</p><div class="f-note"><b>Decision</b><br>${esc(r.reason)}</div>`+table(r)+
    (demo&&records.find(x=>x.stage==='assigned')?main('next','Start another visit'):'');
  if (s==='assigned' && entry) return word('Visit brief · '+r.id,'Meet '+p.name)+
    `<p>You’re ${p.agent}, the field agent. Introduce yourself and ask whether ${p.name} would like help documenting one plant.</p>
    <dl><div><dt>Location</dt><dd>${p.place}, Osun State</dd></div><div><dt>Language</dt><dd>${p.language}</dd></div><div><dt>Visit type</dt><dd>Assisted interview</dd></div></dl>
    <div class="f-note"><b>Before you begin</b><br>The practitioner chooses what to share. You’ll read the notes back before Felix sees the record.</div>${main('start','Start visit')}`;
  if (s==='permission') return word('Permission · '+p.language,holder?'May we take notes?':'Ask before taking notes')+
    `<blockquote>“May I write down what you choose to share? I’ll read it back to you. Only your confirmed notes go to the Sanko reviewer. You can skip questions or withdraw.”</blockquote>
    <p>${privacy}</p><p class="f-soft">Rehearsal only. Real consent needs an approved verification method.</p>`+
    (holder?main('allow','Allow private notes')+btn('decline','Decline'):switches('practitioner','Answer as practitioner'));
  if (entry&&['draft','returned'].includes(s)) return capture(r,p);
  if (s==='readback'&&holder) return word(title,'Is this what you said?')+
    `<p>Listen as the agent reads these words back in ${p.language}. Check every detail before the Control Room receives it.</p><blockquote>“${p.quote}”<footer>What you said · sample translation</footer></blockquote>`+table(r)+main('confirm','Confirm and send to Felix')+
    '<details><summary>Something needs changing</summary>'+reasonBox()+btn('return','Request correction')+'</details>';
  if (s==='review'&&owner) return word(title,'Review '+p.name+'’s record')+
    `<p>${p.agent} collected these notes in ${p.place}. ${p.name} confirmed version ${r.v} after read-back in ${p.language}.</p>`+table(r)+
    `<div class="f-note">Approval accepts the record as reported. It does not verify a species or certify a remedy.</div>`+
    reasonBox()+btn('approve','Approve record','go')+btn('return','Return for changes');
  const next=s==='readback'?'practitioner':s==='review'?'owner':'agent';
  const summary={assigned:'Visit scheduled',draft:'Notes permitted',readback:'Ready for read-back',review:'Sent to the Control Room',returned:'Returned to the agent'};
  const tips={assigned:'The field agent can begin the visit.',draft:'The agent can now record the interview.',readback:'The practitioner must check this version before review.',review:'Felix can now approve this version or ask for a correction.',returned:'A new version needs fresh practitioner confirmation.'};
  return word('Visit '+r.id,summary[s])+`<p>${tips[s]}</p>`+
    (s==='returned'?`<div class="f-warn">${esc(r.reason)}</div>`:'')+
    (r.v&&!owner?table(r):'')+switches(next,{agent:'Continue as agent',practitioner:'Read back as practitioner',owner:'Review in Control Room'}[next]);
}
function handoff(r) {
  if (mode!=='owner') return '';
  return `<details ${issued?'open':''}><summary>Manage practice access</summary>
    <p>Create a 30-minute code for this visit. Give each person only their own code. Reissuing replaces the previous code for that role.</p>
    ${btn('invite-agent','Agent code')}${btn('invite-practitioner','Practitioner code')}${btn('revoke','Revoke both')}${btn('restart','Restart visit')}
    ${issued?'<p>Open <a href="/field/" target="_blank" rel="noopener"><u>/field/</u></a> and enter this '+issued.role+' code for '+r.id+'</p><code>'+issued.code+'</code>':''}</details>`;
}
function history(r) {
  if (!r.history.length) return '';
  return `<details class="f-log" ${['review','approved','returned'].includes(r.stage)?'open':''}><summary>Visit history (${r.history.length})</summary><ol>${r.history.slice().reverse().map(h=>`<li><strong>${esc(h.event)}</strong>
    <small>${esc(h.actor)} · ${new Date(h.at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}${h.v?' · v'+h.v:''}</small>${h.note?'<p>'+esc(h.note)+'</p>':''}</li>`).join('')}</ol></details>`;
}
function draw(focus=false) {
  if (mode==='guest'&&!ticket) {
    root.innerHTML='<div class="f-card">'+word('Practice access','Open your assigned visit')+'<form id="field-access"><label>Visit code<input name="code" type="password" required autocomplete="off"></label><button class="go">Open visit →</button></form><p role="alert">'+esc(notice)+'</p></div>';return;
  }
  const r=cur(), p=people[r.id], count=records.filter(x=>x.stage==='review').length;
  root.innerHTML=`
    <div class="f-utility"><span>${embedded?'<a href="#control">← Control Room</a> · ':''}Fictional visits only</span>
    ${demo?btn('reset',icon('reload')+' Reset walkthrough'):btn('refresh',icon('reload')+' Refresh')+(mode==='guest'?btn('exit','Exit'):'')}</div>
    <div class="f-head"><h1>Sanko <em>Field</em></h1>
    ${demo?`<div class="f-tabs" role="group" aria-label="Rehearse a role">${Object.entries(roles).map(([k,v])=>`<button data-act="role-${k}" aria-pressed="${role===k}">${icon(k)}${v}${k==='owner'&&count?' ('+count+')':''}</button>`).join('')}</div>`:'<strong>'+roles[role]+' · Practice session</strong>'}</div>
    <div class="f-layout"><aside><div class="f-art"><div>${icon('pin')} Osun State</div><b>Nigeria</b></div>
      <div class="f-list"><div class="f-label">${role==='owner'?'Review queue · '+count+' pending':role==='agent'?'Tunde’s visits':'Practitioner read-back'}</div>
      ${records.map(x=>`<button data-act="visit-${x.id}" aria-pressed="${chosen===x.id}"><span class="f-initial">${people[x.id].initials}</span><span><b>${people[x.id].name}</b><small>${people[x.id].place} · ${x.id}</small></span>${tag(x.stage)}</button>`).join('')}</div>
      <p class="f-info">${icon('lock')}${demo?'This rehearsal stays in this tab. You play all three roles.':'Rehearsal only. Restarting the server clears visits and codes.'}</p>
      ${embedded?'<a class="f-private" data-local="/admin/field/" target="_blank" rel="noopener noreferrer">Home server practice room ↗</a>':''}
    </aside>
    <div class="f-card">${step(r)}<div class="f-work">${detail(r,p)}
      <p class="f-error" role="alert">${esc(notice)}</p>
      ${role==='practitioner'&&['draft','readback','review','approved','returned'].includes(r.stage)?btn('withdraw','Withdraw permission','f-quiet'):''}
      ${handoff(r)}${history(r)}</div></div></div>`;
  if (embedded) {
    const source=document.querySelector('#console [data-local="/admin/field/"]');
    const link=root.querySelector('[data-local]');
    if (source?.hasAttribute('href')) link.href=source.href;
    else {link.href='#control';link.textContent='Set up home server access →';}
  }
  if (focus) {
    const el=root.querySelector('h2');
    el.focus({preventScroll:true});
    if (el.getBoundingClientRect().top<0 || innerWidth<760) root.querySelector('.f-card').scrollIntoView({block:'start'});
  }
}
async function request(data) {
  const result=await fetch(mode==='owner'?'/admin/field/api':'/field/api',{method:'POST',headers:{
    'Content-Type':'application/json','X-Sanko-Field':'1',...(ticket?{'X-Visit-Code':ticket}:{})
  },body:JSON.stringify(data)});
  if (!result.ok && mode==='guest' && [401,403].includes(result.status)) {
    ticket='';records=empty();drafts.clear();draw();
  }
  if (!result.ok) throw Error(result.status===409?'Visit changed or action unavailable. Refresh and check the current record.':'Check your access or visit code and try again.');
  const reply=await result.json();
  records=reply.records;role=reply.role;issued=reply.issued||'';
  if (mode==='guest') {
    clearTimeout(lockTimer);
    lockTimer=setTimeout(()=>{ ticket='';records=empty();drafts.clear();notice='Visit code expired.';draw(); },reply.remaining);
  }
  if (!cur()) chosen=records[0].id;
}
function remember() {
  try { sessionStorage.setItem(storage,JSON.stringify({log,chosen,role,drafts:[...drafts]})); }
  catch { notice='Temporary memory only. Closing or reloading will clear this session.'; }
}
function picks(form) {
  const fd=new FormData(form);
  return questions.map((q,i)=>q[2][fd.get('q'+i)]??null);
}
async function act(action,answers) {
  if (busy) return;
  busy=true;notice='';issued='';
  try {
    const r=cur();
    if (action==='exit') {clearTimeout(lockTimer);ticket=''; records=empty();drafts.clear();draw();return;}
    if (action==='reset'&&demo) {
      if (!confirm('Clear both fictional visits and restart?')) return;
      records=empty();chosen=records[0].id;role='agent';drafts.clear();log.length=0;
    } else if (action.startsWith('role-')&&demo) {
      role=action.slice(5);
      if(role==='owner' && r.stage!=='review') chosen=records.find(x=>x.stage==='review')?.id||chosen;
    } else if (action.startsWith('visit-')) chosen=action.slice(6);
    else if (action==='next'&&demo) {chosen=records.find(x=>x.stage==='assigned').id;role='agent';}
    else {
      if (action==='revoke') notice='Both access codes revoked.';
      const reason=root.querySelector('#field-note')?.value.trim()||'';
      if (['approve','return'].includes(action)&&reason.length<3) {root.querySelector('#field-note').focus();throw Error('Add a decision note of at least three characters.');}
      if (action==='restart'&&!confirm('Restart this fictional visit and revoke both practice codes?')) return;
      if (action==='withdraw'&&!confirm('Withdraw permission and remove the sample answers for this visit?')) return;
      if (action==='approve'&&!confirm('Approve '+people[r.id].name+' version '+r.v+' in the rehearsal register?')) return;
      const cmd={action,answers,reason:['approve','return'].includes(action)?reason:'',id:chosen,seq:r.seq};
      if (demo) play(chosen,role,cmd,Date.now());
      else await request(cmd);
      if (action!=='refresh'||cur().stage==='withdrawn') drafts.delete(r.id);
    }
    if (demo) remember();
    draw(!['refresh','invite-agent','invite-practitioner'].includes(action));
  } catch(e) {
    notice=e.message;
    if(mode==='guest'&&!root.querySelector('.f-work')) {ticket='';draw();}
    else if (root.querySelector('[role=alert]')) {const alert=root.querySelector('[role=alert]');alert.textContent=notice;alert.scrollIntoView({block:'nearest'});}
    else root.innerHTML='<p role="alert">'+esc(notice)+'</p>'+btn('refresh','Retry');
  } finally {busy=false;}
}
root.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b) act(b.dataset.act);});
root.addEventListener('change',e=>{
  if(e.target.closest('#field-interview')) {
    drafts.set(chosen,{seq:cur().seq,answers:picks(e.target.form)});
    if(demo) remember();
  }
});
root.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='field-access') {ticket=new FormData(e.target).get('code').trim();act('refresh');}
  else act('submit',picks(e.target));
});
if (!demo) window.addEventListener('pageshow',e=>{ if(e.persisted) location.reload(); });
if (embedded) {
  const clear=()=>{try {sessionStorage.removeItem(storage);}catch { /* Storage disabled */ }};
  document.querySelector('header form')?.addEventListener('submit',clear);
  window.addEventListener('storage',e=>{ if(e.key==='sanko.signout') clear(); });
}
if (embedded) window.addEventListener('hashchange',()=>{if(location.hash==='#field') draw();});
if (demo) {
  try {
    const saved=JSON.parse(sessionStorage.getItem(storage));
    if (saved && Object.hasOwn(roles,saved.role) && Object.hasOwn(people,saved.chosen) && Array.isArray(saved.log)) {
      for (const [id,who,cmd,at] of saved.log) {
        if (who==='withdrawn') {
          const r=records.find(x=>x.id===id);
          r.stage='withdrawn';
          log.push([id,who,null,at]);
        } else play(id,who,cmd,at);
      }
      chosen=saved.chosen;role=saved.role;
      for (const [id,d] of saved.drafts) drafts.set(id,d);
    }
  } catch { records=empty();log.length=0;drafts.clear(); }
  draw();
} else if (mode==='guest') draw();
else act('refresh');
