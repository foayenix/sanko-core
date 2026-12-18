import { metrics, validate, emptyDesk } from './measures.js';

const $ = id => document.getElementById(id);
const root = $('growthDesk'), desk = $('desk'), dialog = $('edit');
const plan = JSON.parse($('strategy').textContent);
const tabs = ['Today','Launch','Partners','Experiments','Scorecard','Ten-year plan','Backups'];
const anchors = ['growth','growth-launch','growth-partners','growth-tests','growth-score','growth-plan','growth-backup'];
const stages = ['Prospect','In conversation','Proposal','Agreed','Delivered','Renewed','Closed'];
const decisions = ['Planned','Running','Repeat','Adopt','Stop'];
const today = () => new Date().toLocaleDateString('sv-SE');
const date = value => new Date(value+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const money = n => '₦'+Math.round(n).toLocaleString('en-GB');
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link = (i,title) => '<a class="go" href="#'+anchors[i]+'">'+title+' →</a>';
const btn = (title,doWhat,idx='',kind='') => '<button type="button" class="'+kind+'" data-do="'+doWhat+'" data-i="'+idx+'">'+title+'</button>';
const block = (title,body,extra='') => '<section><div class="row"><h2>'+title+'</h2>'+extra+'</div>'+body+'</section>';
const note = s => '<p class="dim">'+s+'</p>';
const source = i => '<a class="source" href="'+plan.sources[i][1]+'" target="_blank" rel="noopener noreferrer">'+plan.sources[i][0]+' →</a>';
const M = 'sanko.founder.v1';
const enc = new TextEncoder();
const binary = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const base64 = bytes => Array.from(bytes).reduce((acc,n)=>acc+String.fromCharCode(n),'');
const random = n => crypto.getRandomValues(new Uint8Array(n));
let data = emptyDesk(), storageKey, last, view, toast, busy=false, failed=false;
async function seal(value,key) {
  const iv=random(12);
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(JSON.stringify(value)));
  return {iv:btoa(base64(iv)),box:btoa(base64(new Uint8Array(bytes)))};
}
async function unlock(envelope,key) {
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:binary(envelope.iv)},key,binary(envelope.box));
  const result=JSON.parse(new TextDecoder().decode(bytes));
  validate(result,plan.tasks.length);
  return result;
}
async function archiveKey(secret,salt) {
  const k=await crypto.subtle.importKey('raw',enc.encode(secret),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function flash(message) {
  const box=$('saved');
  box.textContent=message;
  box.hidden=false;
  clearTimeout(toast);
  toast=setTimeout(()=>box.hidden=true,4000);
}
async function save(next,restore=false) {
  validate(next,plan.tasks.length);
  const text=JSON.stringify(await seal(next,storageKey));
  if(localStorage.getItem(M)!==last) throw Error('Another tab changed this desk. Reload before saving.');
  if(failed&&!restore) throw Error('Use Backups to recover this desk.');
  localStorage.setItem(M,text);
  last=text;
  data=next;
  failed=false;
}
function route() {
  view=anchors.indexOf(location.hash.slice(1));
  if(dialog.open) dialog.close();
  $('console').hidden=view>=0;
  root.hidden=view<0;
  if(view>=0) render();
  window.scrollTo(0,0);
}
const seconds=Number(root.dataset.seconds);
const expiry=Date.now()+seconds*1000;
function lock() {
  document.body.replaceChildren();
  location.replace('/control-room');
}
setTimeout(lock,seconds*1000);
document.addEventListener('visibilitychange',()=>{if(Date.now()>=expiry)lock();});
window.addEventListener('storage',e=>{if(e.key==='sanko.signout')lock();});
document.querySelector('header form').addEventListener('submit',()=>{
  try {localStorage.setItem('sanko.signout',String(Date.now()));}catch { /* private browsing */ }
});
async function start() {
  try {
    storageKey=await crypto.subtle.importKey('raw',Uint8Array.from(root.dataset.key.match(/../g),b=>parseInt(b,16)),'AES-GCM',false,['encrypt','decrypt']);
    delete root.dataset.key;
    last=localStorage.getItem(M);
    if(last) data=await unlock(JSON.parse(last),storageKey);
  } catch { failed=true; }
  window.addEventListener('hashchange',route);
  route();
}
function render() {
  const pages=[overview,launch,partners,experiments,scorecard,decade,backups];
  const heading='<div class="row top"><a href="#control">← Control Room</a><span>'+date(today())+'</span></div>'+
    '<div class="row heading"><h1>Growth <em>desk</em></h1><a href="#growth-backup" class="storage">● &nbsp;This browser only</a></div>';
  const nav='<nav aria-label="Growth desk">'+tabs.map((s,i)=>'<a '+(view===i?'aria-current="page" ':'')+'href="#'+anchors[i]+'">'+s+'</a>').join('')+'</nav>';
  const warning=failed?'<p class="warning">Local data unavailable. Check browser storage or restore a backup. '+link(6,'Backups')+'</p>':'';
  desk.innerHTML=heading+nav+warning+(failed&&view!==6?'':pages[view]())+
    '<footer>Owner planning only · Use aggregate counts and public organisation names. Keep personal details and recipes out. '+link(6,'Back up')+'</footer>';
  const current=desk.querySelector('nav [aria-current]');
  current.parentNode.scrollLeft=Math.max(0,current.offsetLeft-40);
}
const progress=(n,total)=>'<progress value="'+n+'" max="'+total+'">'+n+' of '+total+'</progress>';
function dueList() {
  return [...data.partners.map((p,i)=>({...p,i,type:'partner'})).filter(p=>p.stage!=='Closed'),
    ...data.tests.map((p,i)=>({...p,i,type:'test'})).filter(t=>['Running','Planned','Repeat'].includes(t.stage))]
    .sort((a,b)=>a.due.localeCompare(b.due));
}
function follow(p) {
  return '<div class="item"><div><div class="small '+(p.due<today()?'late':'')+'">'+(p.due<today()?'Overdue · ':'')+date(p.due)+' · '+p.stage+'</div><h3>'+esc(p.name)+'</h3>'+note(esc(p.action))+'</div>'+btn('Review','edit-'+p.type,p.i)+'</div>';
}
function records() {
  return data.scores.filter(x=>x.cohort===data.cohort).sort((a,b)=>b.date.localeCompare(a.date));
}
function overview() {
  const due=dueList(), next=plan.tasks.findIndex((_,i)=>!data.done.includes(i)), n=data.done.length;
  const score=records()[0];
  const queue=due.filter(p=>p.due<=today());
  const focus=queue[0];
  const main=score?.incidents?['Pause enrolment','Review the incident with the responsible lead before scheduling further recruitment. Keep sensitive details off this desk.',link(4,'Check pilot results')]:focus?[focus.name,focus.action,btn('Review follow-up →','edit-'+focus.type,focus.i,'solid')]:
    next!==-1?[plan.tasks[next][1],plan.tasks[next][2],link(1,'Open checklist')]:
    ['Review pilot outcomes','Check your latest figures and incident log before inviting a larger cohort.',link(4,'Review scorecard')];
  const count=data.tests.filter(t=>t.stage==='Running').length;
  return '<div class="hero"><div><div class="small">Next action &nbsp; / &nbsp; '+(focus?'Due now':'Nigeria pilot')+'</div><h2>'+esc(main[0])+'</h2><p>'+esc(main[1])+'</p>'+main[2]+'</div><div class="art" aria-hidden="true"></div></div>'+
    '<div class="gauges">'+[
    [1,'Launch checks',n+' / '+plan.tasks.length,progress(n,plan.tasks.length)],
    [2,'Open organisations',data.partners.filter(p=>p.stage!=='Closed').length,'Tracked by hand'],
    [3,'Tests running',count,queue.length+' follow-ups due across desk'],
    [4,'Independent returns',score?score.returned+' / '+score.enrolled:'—',score?'By day 30 · '+data.cohort:'No scorecard yet']].map(([i,label,val,sub])=>
      '<a href="#'+anchors[i]+'"><div class="row">'+label+'<span>→</span></div><b>'+val+'</b><div class="dim">'+sub+'</div></a>').join('')+'</div>'+
    '<div class="pair">'+block('Follow-ups',due.slice(0,4).map(follow).join('')||'<p>Nothing scheduled. Start with a workshop organiser or a trusted practice group.</p>'+link(2,'Choose an introduction'),'<span class="small">'+queue.length+' due</span>')+
    block('This week’s review',note(review(score))+'<ol><li>Check independent returns and time spent helping.</li><li>Choose one change to test next week.</li><li>Record the result, including reasons people stopped.</li></ol>'+link(4,'Log a snapshot'))+'</div>';
}
function launch() {
  return block('Ready for the first five?',note('Complete each check yourself. Ticks are planning notes and do not activate a service. Use fictional material until the review is complete.')+
    plan.tasks.map(([who,title,detail],i)=>'<label class="item task"><input type="checkbox" data-task="'+i+'" '+(data.done.includes(i)?'checked':'')+'><span><span class="small">'+who+'</span><strong>'+title+'</strong><span class="dim">'+detail+'</span></span></label>').join(''),
    '<b>'+data.done.length+' / '+plan.tasks.length+'</b>')+
    block('Invitation to try Sanko','<blockquote id="invite">Could you spare 15 minutes to test Sanko on WhatsApp? We’ll use a made-up notebook entry and see how easily you can find it again. Please leave out patient details and personal recipes. Taking part is optional. If you’re interested, I can arrange a demonstration.</blockquote>'+btn('Copy invitation','copy')+' '+note('For a requested introduction. Nothing is sent automatically.')) ;
}
function partners() {
  const total=data.partners.filter(p=>['Agreed','Delivered','Renewed'].includes(p.stage)).reduce((n,p)=>n+p.amount,0);
  return block('Partner pipeline',note('Agreed value '+money(total)+' across agreed, delivered and renewed work. This is a planning figure, not cash received.')+
    (data.partners.length?data.partners.map((p,i)=>follow({...p,type:'partner',i})).join(''):note('No organisations added yet. Choose a prospect below or add your own.')),btn('+ Organisation','edit-partner','','solid'))+
    block('Suggested introductions',note('Research leads only. No relationships or commitments are implied.')+
    plan.prospects.map(([name,action,ref],i)=>'<div class="item"><div><h3>'+name+'</h3>'+note(action)+source(ref)+'</div>'+
      (data.partners.some(p=>p.name===name)?'<span class="small">Tracked</span>':btn('Add','lead',i))+'</div>').join(''))+
    block('The offer','<p>Propose one 8–12 week documentation workshop and follow-up programme for 25 people. Price facilitator time, travel, messaging, support and evaluation. Ask which budget covers it and who signs off. Share aggregate outcomes only.</p>'+ 
    '<div class="row"><a class="go" href="/partners/" target="_blank" rel="noopener">Partner brief →</a><a class="go" href="/Meet-Sanko.pdf" target="_blank" rel="noopener">Magazine →</a></div>');
}
function experiments() {
  return block('Experiment log',note('One change at a time. Choose a channel, threshold and review date before starting. Small tests guide the next conversation.')+
    data.tests.map((p,i)=>'<div class="item"><div><div class="small">'+esc(p.channel)+' · '+p.stage+' · '+date(p.due)+'</div><h3>'+esc(p.name)+'</h3>'+note(esc(p.action))+
      '<p><b>'+p.wins+' / '+p.seen+'</b> successes · target '+p.target+' of '+p.sample+' · '+(p.seen<p.sample?'Collecting results':p.wins>=p.target?'Threshold reached':'Below threshold')+'</p>'+note(esc(p.result))+'</div>'+btn('Edit','edit-test',i)+'</div>').join(''),btn('+ Experiment','edit-test','','solid'))+
    block('Tests to try',plan.tests.map(([name,method,target,channel],i)=>'<div class="item"><div><div class="small">'+channel+'</div><h3>'+name+'</h3>'+note(method)+'<p>'+target+'</p></div>'+btn('Use test','trial',i)+'</div>').join(''));
}

function review(s) {
  if(!s)return 'No results logged for '+data.cohort+'. Start with an opt-in fictional demo.';
  const {status}=metrics(s);
  return {pause:'Pause enrolment and investigate the serious incident before resuming.',
    wait:'Keep the cohort open until everyone has had 30 days to return.',
    repeat:'Below the proposed threshold. Ask people who stopped where the process broke down. Test one change before expanding.',
    review:'Targets met. Review costs, consent, support and outstanding issues before deciding whether to expand.'}[status];
}
function scorecard() {
  const s=records()[0], m=s&&metrics(s);
  return block('Pilot scorecard','<div class="choices">'+['First five','Founding 25'].map((n,i)=>btn(n,'cohort',i,n===data.cohort?'solid':'')).join('')+'</div>'+
    note('Each snapshot replaces the previous totals for this cohort in the summary. Count each person once per measure. A return is a separate, unaided save, correction or retrieval within 30 days of onboarding.')+
    '<div class="bars">'+['Enrolled','Onboarded','First save','Five saves','Independent returns'].map((label,i)=>{
      const n=s?m.values[i]:0, goal=metrics({cohort:data.cohort}).targets[i];
      return '<div><span>'+label+'</span>'+progress(n,goal)+'<b>'+(s?n:'—')+' / '+goal+'</b></div>';
    }).join('')+'</div>'+note('Proposed targets · serious incident limit 0. No missing results are counted as zero.')+
    '<p class="result">'+review(s)+'</p>'+(s?'<p>'+money(s.cost)+' total spend · '+(m.cost===null?'Cost per return unavailable':money(m.cost)+' per independent return')+' · '+s.minutes+' min of support · '+s.incidents+' serious incidents</p>':''),btn('+ Snapshot','edit-score','','solid'))+
    block('Review history',records().map(p=>'<div class="item"><div><h3>'+date(p.date)+'</h3>'+note(p.returned+' / '+p.enrolled+' returned · '+money(p.cost)+' spent · '+(p.mature?'30 days complete':'In progress'))+'<p>'+esc(p.note)+'</p></div>'+btn('Edit','edit-score',data.scores.indexOf(p))+'</div>').join('')||note('Save your first weekly totals to start a history.'));
}
function decade() {
  return block('2027–2036',note('Working hypotheses · December 2026. The years are review points. Stay at a stage until the evidence supports moving on. Revisit the sources annually.')+
    plan.years.map(([title,where,action,offer,gate,refs],i)=>'<details '+(i===0?'open':'')+'><summary><b>'+(2027+i)+'</b> '+title+'</summary><div class="year"><div class="small">'+where+'</div><p>'+action+'</p><h3>Funding test</h3><p>'+offer+'</p><h3>Decision before moving on</h3><p>'+gate+'</p>'+refs.map(source).join(' ')+'</div></details>').join(''))+
    block('Research notes',plan.sources.map(([, ,why],i)=>'<div class="research">'+source(i)+note(why)+'</div>').join(''));
}
function backups() {
  return block('Keep a portable copy','<p>Planning data is encrypted in this browser. It does not sync to your server or other devices. Clearing site data loses this copy. Export before changing the website password, browser or computer.</p>'+
    note('Choose a separate passphrase for the backup and keep it in your password manager. It cannot be recovered here. Importing replaces the desk in this browser only.')+
    '<div class="choices">'+(failed?'':btn('Export backup','export','','solid'))+btn('Restore backup','restore')+'</div>');
}
const field=(label,key,value='',type='text',min=0)=>'<label>'+label+'<input required name="'+key+'" type="'+type+'" '+(type==='number'?'min="'+min+'" max="1000000000000"':type==='password'?'autocomplete="new-password" minlength="14"':'maxlength="130"')+' value="'+esc(value)+'"></label>';
const area=(label,key,value='',required=false)=>'<label>'+label+'<textarea maxlength="900" rows="3" name="'+key+'" '+(required?'required':'')+'>'+esc(value)+'</textarea></label>';
const select=(values,val)=>'<label>Stage<select name="stage">'+values.map(s=>'<option '+(s===val?'selected':'')+'>'+s+'</option>').join('')+'</select></label>';
function edit(action,i) {
  const kind=action==='lead'?'partner':action==='trial'?'test':action.replace('edit-','');
  const queue=kind+'s', id=action.startsWith('edit-')?i:-1;
  let p=data[queue]?.[id]||{}, fields, title;
  const formDay=today();
  if(action==='lead') {
    const [name,actionText]=plan.prospects[i];
    p={name,action:actionText};
  }
  if(action==='trial'){
    const [name,method,targetText,channel,sample,target]=plan.tests[i];
    p={name,action:method+' '+targetText,channel,sample,target};
  }
  if(kind==='test'||kind==='partner') {
    const test=kind==='test';
    title=test?'Experiment':'Organisation';
    fields=field(title+' name','name',p.name)+select(test?decisions:stages,p.stage)+
      field('Next review','due',p.due||formDay,'date')+
      area(test?'Method and success definition':'Next step','action',p.action,true)+
      (test?field('Channel','channel',p.channel)+'<div class="two">'+
      [['Planned sample','sample',5],['Success target','target',3],['Observed','seen',0],['Successes','wins',0]].map(([label,k,n])=>field(label,k,p[k]??n,'number',n?1:0)).join('')+'</div>'+area('Learning and next decision','result',p.result):
      field('Estimated or agreed value (₦)','amount',p.amount||0,'number'));
  }else if(kind==='score') {
    title=data.cohort+' · snapshot';
    p=id<0?records()[0]||{}:p;
    fields=field('Snapshot date','date',id<0?formDay:p.date,'date')+'<div class="two">'+
    ['Enrolled','Onboarded','First save','Five saves','Returned by day 30','Serious incidents','Total spend (₦)','Support minutes'].map((label,i)=>{
      const key=['enrolled','started','saved','five','returned','incidents','cost','minutes'][i];
      return field(label,key,p[key]??0,'number');
    }).join('')+'</div><label class="check"><input type="checkbox" name="mature" '+(p.mature?'checked':'')+'>Everyone has had 30 days to return</label>'+area('What changed? What will you try next?','note',id<0?'':p.note);
  }else {
    title=kind==='export'?'Export backup':'Restore backup';
    fields=(kind==='restore'?'<label>Encrypted Sanko backup<input type="file" required name="archive" accept=".json"></label>':'')+
      field('Backup passphrase · 14+ characters','secret','','password')+(kind==='export'?field('Repeat passphrase','repeat','','password'):'');
  }
  dialog.innerHTML='<form autocomplete="off"><div class="row"><h2>'+title+'</h2>'+btn('Cancel','cancel')+'</div>'+note('No patient, practitioner or recipe details.')+fields+
    '<p role="alert" class="late"></p><div class="row"><button class="solid" type="submit">'+(['export','restore'].includes(kind)?title:'Save')+'</button>'+(id>=0?btn('Delete','remove'):'')+'</div></form>';
  dialog.showModal();
  const form=dialog.querySelector('form');
  form.onsubmit=async event=>{
    event.preventDefault();
    if(busy)return;
    busy=true;
    const info=Object.fromEntries(new FormData(form));
    try{
      if(kind==='export'){
        if(info.secret!==info.repeat)throw Error('Passphrases must match.');
        const salt=random(16), key=await archiveKey(info.secret,salt);
        const file=JSON.stringify({v:1,salt:btoa(base64(salt)),...await seal(data,key)});
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([file],{type:'application/json'}));
        a.download='Sanko-growth-'+today()+'.json';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),10000);
      } else if(kind==='restore'){
        let restored;
        try {
          if(info.archive.size>5000000)throw Error();
          const file=JSON.parse(await info.archive.text());
          restored=await unlock(file,await archiveKey(info.secret,binary(file.salt)));
        } catch {throw Error('Check the file and passphrase. No changes made.');}
        if(!confirm('Replace this desk with '+restored.partners.length+' organisations, '+restored.tests.length+' experiments and '+restored.scores.length+' snapshots?'))return;
        await save(restored,true);
      } else {
        for(const el of form.querySelectorAll('input[type=number]'))info[el.name]=Number(el.value);
        if(kind==='score'){
          info.cohort=data.cohort;
          info.mature=!!info.mature;
          if(info.date>today())throw Error('Enter results for today or earlier.');
          if(data.scores.some((s,j)=>s.cohort===info.cohort&&s.date===info.date&&j!==id))throw Error('Edit the existing snapshot for this day.');
        }
        const next=structuredClone(data);
        if(kind==='partner'&&next.partners.some((entry,j)=>j!==id&&entry.name.trim().toLowerCase()===info.name.trim().toLowerCase()))throw Error('This organisation is already tracked. Edit the existing entry.');
        if(id<0)next[queue].push(info);else next[queue][id]=info;
        await save(next);
      }
      dialog.close();render();flash(kind==='export'?'Backup prepared':'Saved on this browser');
    } catch(e) {form.querySelector('[role=alert]').textContent=e.message;}
    finally {busy=false;}
  };
  const remove=form.querySelector('[data-do="remove"]');
  if(remove)remove.onclick=async()=>{
    if(busy||!confirm('Delete this entry?'))return;
    const next=structuredClone(data);
    next[queue].splice(id,1);
    try{await save(next);dialog.close();render();}catch(e){flash(e.message);}
  };
}
dialog.addEventListener('close',()=>dialog.replaceChildren());
root.onclick=async e=>{
  const b=e.target.closest('[data-do]');
  if(!b||busy)return;
  const a=b.dataset.do,i=b.dataset.i===''?-1:Number(b.dataset.i);
  if(a==='cancel')dialog.close();
  else if(a==='copy'){
    try{await navigator.clipboard.writeText($('invite').textContent);flash('Invitation copied');}
    catch {flash('Select the invitation to copy it manually.');}
  } else if(a==='cohort'){
    try{await save({...data,cohort:i?'Founding 25':'First five'});render();}catch(err){flash(err.message);}
  }else if(a!=='remove')edit(a,i);
};
root.onchange=async e=>{
  if(!e.target.matches('[data-task]'))return;
  if(busy){e.target.checked=!e.target.checked;return;}
  busy=true;
  const i=Number(e.target.dataset.task);
  const done=e.target.checked?[...data.done,i]:data.done.filter(n=>n!==i);
  try{await save({...data,done});if(view===1)desk.querySelector('section>.row b').textContent=done.length+' / '+plan.tasks.length;flash('Checklist saved');}catch(err){e.target.checked=!e.target.checked;flash(err.message);}finally{busy=false;}
};
start();
