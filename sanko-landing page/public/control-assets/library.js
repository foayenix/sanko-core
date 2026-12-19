import { normal, recall, decision } from './lessons.js';
(() => {
  const root=document.getElementById('library');
  if (!root) return;
  const live=root.hasAttribute('data-local-library');
  const $=id=>document.getElementById(id);
  const safe=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const date=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const states={reading:'Reading',review:'Needs approval',filed:'Filed',failed:'Failed',stalled:'Check task'};
  let rows=[], shelves=[], online=false, filter='', selected, loading=false, uploading=false;
  const guide=['Corporate','Finance','Legal','Research','Product','Funding','Partnerships','Brand','Operations','People','Governance','Strategy'];
  const samples=[
    ['scan_032.pdf','Pilot workshop invoice','Finance','Matched “invoice” and “amount due”.'],
    ['scan_033.pdf','Pilot workshop invoice · Travel','Finance','Matched “invoice”.'],
    ['notes_007.pdf','Pilot collaboration agreement',null,'Could belong in Partnerships or Legal.'],
  ];
  const art='<svg viewBox="0 0 100 82" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><path d="M8 72h84M13 67V16h14v51zM32 67V6h18v61zM56 15l13-4 16 52-13 4z"/><path d="M13 25h14m-14 27h14M32 16h18M32 54h18M59 25l13-4M69 58l13-4"/></g><g fill="currentColor"><circle cx="41" cy="60" r="2"/><circle cx="20" cy="60" r="2"/></g></svg>';
  const intro=live?'<label class="pick">Choose files<input type="file" id="upload" multiple accept=".pdf,.txt,.jpg,.jpeg,.png,.xlsx,.docx,.pptx" disabled></label>':
    '<button id="try">Try a sample file →</button>';
  $('catalogue').innerHTML=`<div class="lib-heading"><div><div class="kicker">${live?'Company documents':'Interactive preview · Fictional files'}</div>
    <h1>Sanko <em>Library</em></h1></div><span id="status"></span></div>
    <div class="deposit" id="drop">${art}<div><h2>${live?'Drop files here':'Meet the Custodian'}</h2>
    <p>${live?'Each file stays in your inbox until you approve its title and department.':'Try an invoice. Explain where it belongs and teach the phrase “pilot workshop”. The next example still needs your approval. Reload to reset.'}</p></div>${intro}</div>
    ${live?'<p class="hint">Company documents only · PDF, PNG, JPG, TXT, DOCX, XLSX or PPTX · 25 MiB each. Keep practitioner, patient and raw interview records out of this Library.</p>':''}
    <div role="status" id="receipt"></div><div id="log" aria-live="polite"></div>
    <div class="lib-tools"><div id="filters"></div><input type="search" aria-label="Search library" id="find" placeholder="Title, alias, note or past filing" maxlength="150">
    <select aria-label="Department" id="shelf"></select></div>
    <div class="search-tools"><button id="inside" hidden>Search inside files</button><span id="searchInfo" role="status"></span><button id="widen" hidden>Search all departments and statuses</button></div>
    <div id="documents"></div><dialog id="record"></dialog>`;
  const message=text=>{ $('receipt').textContent=text; };
  function options(value,all) {
    return '<option value="">'+(all?'All departments':'Choose a department')+'</option>'+shelves.map(s=>
      '<option '+(s===value?'selected':'')+'>'+safe(s)+'</option>').join('');
  }
  let matched=new Set(), searchVersion=0;
  function resetSearch() {
    matched=new Set();
    searchVersion++;
    $('searchInfo').textContent='';
    $('inside').hidden=$('find').value.trim().length<2;
  }
  function matches(r,query) {
    const fields=[r.title,r.proposedTitle,r.name,r.shelf,r.suggested,r.aliases,r.note,r.phrase,
      ...r.history.flatMap(h=>[h.action,h.previousTitle,h.previous,h.proposal,h.title,h.shelf,h.note,h.aliases,h.phrase])];
    return matched.has(r.id)||!query||fields.some(value=>normal(value).includes(query));
  }
  function paint() {
    const query=normal($('find').value);
    const all=rows.filter(r=>matches(r,query));
    const shown=all.filter(r=>(!filter||r.state===filter||filter==='review'&&['stalled','failed'].includes(r.state))&&
      (!$('shelf').value||r.shelf===$('shelf').value));
    $('widen').hidden=!query||all.length===shown.length;
    $('widen').textContent='Show '+(all.length-shown.length)+' more outside these filters';
    $('filters').innerHTML=['','review','filed','reading'].map(f=>{
      const n=rows.filter(r=>!f||r.state===f||f==='review'&&['stalled','failed'].includes(r.state)).length;
      return '<button data-filter="'+f+'" aria-pressed="'+(filter===f)+'">'+(f==='review'?'Review':states[f]||'All')+' · '+n+'</button>';
    }).join('');
    $('documents').innerHTML=shown.map(r=>`<button class="doc" data-id="${r.id}">
      <span class="ext">${safe(r.name.split('.').pop().toUpperCase())}</span>
      <span class="title"><strong>${safe(r.title)}</strong><small>${safe(r.name)} · ${date(r.added)}</small>${r.state==='review'&&r.suggested?'<small class="suggestion">Suggested · '+safe(r.suggested)+'</small>':''}</span>
      <span class="department">${safe(r.shelf||'Inbox')}</span><span class="state ${r.state}">${states[r.state]}</span><span class="arrow">↗</span></button>`).join('')||
      '<div class="empty">'+(rows.length?'No files match this view.':live?'Your first receipt will appear here.':'Choose a sample above to watch it arrive.')+'</div>';
  }
  async function request(url,init={}) {
    const res=await fetch(url,{...init,headers:{'X-Sanko-Admin':'1',...init.headers},redirect:'error',cache:'no-store'});
    const data=await res.json();
    if (!res.ok) throw Error(data.error||'Check the server and refresh.');
    return data;
  }
  async function refresh() {
    if (loading) return;
    loading=true;
    try {
      const data=await request('catalogue');
      rows=data.rows;
      if (!shelves.length) {
        shelves=data.shelves;
        $('shelf').innerHTML=options('',true);
      }
      online=data.online;
      paint();
    } catch {
      online=false;
      rows=[];
      $('documents').textContent='Cannot load the Library. Check your owner sign-in and Paperless configuration.';
    } finally {
      loading=false;
      $('status').textContent=online?'● Paperless connected':'Paperless unavailable';
      $('upload').disabled=!online||uploading;
    }
  }
  function inspect(id) {
    selected=rows.find(r=>r.id===id);
    if (!selected) return;
    const r=selected;
    const canEdit=['review','filed'].includes(r.state);
    $('record').innerHTML=`<div class="record-head"><span class="kicker">${states[r.state]}</span><button id="close">Close ×</button></div>
    <h2>${safe(r.title)}</h2><p>${safe(r.name)}</p>
    <div class="reason">${r.suggested?'<strong>Suggested department · '+safe(r.suggested)+'</strong>':''}
    <p>${safe(r.reason||'Paperless is reading your file.')}</p>
    ${r.lesson?'<p class="lesson">Your explanation · '+safe(r.lesson.note)+'</p>':''}
    ${live&&canEdit?'<a class="download" href="file/'+r.id+'" download>Download original ↓</a>':''}</div>
    ${canEdit?`<label>${r.proposedTitle?'Suggested title':'Title'}<input id="title" maxlength="120" value="${safe(r.proposedTitle||r.title)}"></label>
    <label>Department<select id="department">${options(r.shelf||r.suggested,false)}</select></label>
    <label>Also find this as<input id="aliases" maxlength="300" value="${safe(r.aliases)}" placeholder="Other names, spellings or project codes"></label>
    <label>Why does it belong here?<textarea id="explain" maxlength="600" rows="2" placeholder="Optional · Explain your decision">${safe(r.note)}</textarea></label>
    <label>Teach a phrase <small>Optional · Future files with this phrase will show your explanation. Clear to stop using it.</small>
    <input id="phrase" maxlength="100" value="${safe(r.phrase)}" placeholder="e.g. pilot workshop"></label>
    <div class="approve-row"><button class="apply" id="confirm">${r.state==='filed'?'Approve changes':'Approve and file'}</button>
    <button id="later">${r.state==='filed'?'Cancel':'Keep in inbox'}</button></div>`:
      r.state==='stalled'?'<button class="apply" id="confirm">Resume checks</button>':''}
    <p role="alert" id="problem"></p><details><summary>Filing history · ${r.history.length}</summary>${r.history.slice().reverse().map(h=>
      '<div class="history"><strong>'+safe(h.action)+'</strong> · '+safe(h.who)+' · '+date(h.at)+
      (h.title?'<p>'+safe(h.previousTitle)+' → '+safe(h.title)+'</p><p>'+safe(h.previous||'Inbox')+' → '+safe(h.shelf)+'</p>':'')+
      (h.previousReason?'<p>'+safe(h.previousReason)+'</p>':'')+
      (h.note?'<p>'+safe(h.note)+'</p>':'')+(h.phrase?'<p>Phrase · '+safe(h.phrase)+'</p>':'')+
      (h.aliases?'<p>Aliases · '+safe(h.aliases)+'</p>':'')+'</div>').join('')}</details>`;
    if ($('later')) $('later').onclick=()=>$('record').close();
    $('close').onclick=()=>$('record').close();
    if ($('confirm')) $('confirm').onclick=save;
    $('record').showModal();
    $('record').scrollTop=0;
  }
  async function save() {
    const r=selected;
    const fields=r.state==='stalled'?{resume:true}:{action:'approve',title:$('title').value.trim(),shelf:$('department').value,
      revision:r.history.length,aliases:$('aliases').value.trim(),note:$('explain').value.trim(),phrase:$('phrase').value.trim()};
    if (!fields.resume&&(!fields.title||!fields.shelf)) { $('problem').textContent='Enter a title and choose a department.'; return; }
    if (fields.phrase && (!fields.note || normal(fields.phrase).length<3)) {
      $('problem').textContent='Add an explanation and a phrase of at least three characters, or clear the phrase.';
      return;
    }
    $('confirm').disabled=true;
    try {
      if (live) await request('file/'+r.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields)});
      else {
        r.history.push(decision(r,fields,'You'));
        Object.assign(r,fields,{approved:true,state:'filed',suggested:null,lesson:null,reason:'Approved in preview.'});
      }
      $('record').close();
      message(fields.resume?'Checking the receipt again.':'Filed in '+fields.shelf+'.');
      if (live) await refresh(); else paint();
    } catch(e) { $('problem').textContent=e.message; $('confirm').disabled=false; }
  }
  $('filters').onclick=e=>{
    if (!e.target.hasAttribute('data-filter')) return;
    filter=e.target.dataset.filter; paint();
    $('filters').querySelector('[aria-pressed=true]').focus();
  };
  $('find').oninput=()=>{resetSearch();paint();};
  $('widen').onclick=()=>{filter='';$('shelf').value='';paint();};
  $('inside').onclick=async()=>{
    const text=$('find').value.trim();
    const version=++searchVersion;
    $('searchInfo').textContent='Checking document text…';
    try {
      const ids=live?(await request('search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})})).ids:
        rows.filter(r=>normal(r.sampleText).includes(normal(text))).map(r=>r.id);
      if (version!==searchVersion) return;
      matched=new Set(ids);
      filter=''; $('shelf').value='';
      $('searchInfo').textContent='All departments · '+ids.length+(ids.length===1?' match':' matches')+' in document text, plus catalogue matches.';
      paint();
    } catch {
      if (version===searchVersion) $('searchInfo').textContent='Could not search Paperless. Showing catalogue results only.';
    }
  };
  $('shelf').onchange=paint;
  $('documents').onclick=e=>inspect(e.target.closest('button')?.dataset.id);
  function resetView() { filter=''; $('shelf').value=''; $('find').value=''; resetSearch(); }
  if (!live) {
    shelves=guide;
    $('shelf').innerHTML=options('',true);
    $('status').textContent='Preview only';
    paint();
    $('try').onclick=()=>{
      if (rows.length===samples.length) rows=[];
      const [name,title,shelf,reason]=samples[rows.length];
      const added=new Date();
      resetView();
      const sampleText=title+(shelf?' · Amount due':'');
      const suggestion=recall(rows,name,sampleText)||{suggested:shelf,reason};
      rows.unshift({id:'example'+rows.length,name,title,added,sampleText,...suggestion,state:'review',
        history:[{action:'Awaiting approval',who:'Custodian',at:added}]});
      $('try').textContent=rows.length===samples.length?'Restart samples ↻':'Next sample →';
      message(name+' is in your inbox. Select it to review the suggestion.');
      paint();
    };
    return;
  }
  async function deposit(files) {
    if (!online||uploading||!files.length) return;
    uploading=true;
    $('upload').disabled=true;
    $('log').replaceChildren();
    resetView();
    for (const [i,file] of files.entries()) {
      const entry=document.createElement('p');
      $('log').append(entry);
      message('Sending '+(i+1)+' of '+files.length+'…');
      try {
        if (file.size>25*1024*1024||!file.size) throw Error('Empty or over 25 MiB.');
        const result=await request('deposit',{method:'POST',headers:{'Content-Type':'application/octet-stream',
          'X-File-Name':encodeURIComponent(file.name)},body:file});
        entry.textContent=file.name+(result.duplicate?' · Already received. No second copy sent.':' · Received by Paperless.');
      } catch(e) { entry.textContent=file.name+' · '+e.message; entry.className='error'; }
    }
    uploading=false;
    $('upload').value='';
    message('Review each file after processing. Keep your originals until you confirm the filing.');
    await refresh();
  }
  $('upload').onchange=e=>deposit([...e.target.files]);
  const drop=$('drop');
  for (const event of ['dragover','drop']) window.addEventListener(event,e=>e.preventDefault());
  drop.ondragover=()=>drop.classList.add('drag');
  drop.ondragleave=()=>drop.classList.remove('drag');
  drop.ondrop=e=>{drop.ondragleave();deposit([...e.dataTransfer.files]);};
  refresh();
  setInterval(()=>{ if (!document.hidden&&!uploading&&!$('record').open&&(!online||rows.some(r=>r.state==='reading'))) refresh(); },6000);
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
})();
