'use strict';
(() => {
  const root=document.getElementById('library');
  if (!root) return;
  const live=root.hasAttribute('data-local-library');
  const $=id=>document.getElementById(id);
  const safe=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const date=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  const states={reading:'Reading',review:'Needs review',filed:'Filed',failed:'Failed',stalled:'Check task'};
  let rows=[], shelves=[], online=false, filter='', selected, loading=false, uploading=false;
  const guide=['Corporate','Finance','Legal','Research','Product','Funding','Partnerships','Brand','Operations','People','Governance','Strategy'];
  const samples=[
    ['scan_032.pdf','Pilot workshop invoice','Finance','Matched “invoice” and “amount due”.'],
    ['notes_007.pdf','Pilot collaboration agreement',null,'Could belong in Partnerships or Legal.'],
    ['photo_041.png','Sanko registration certificate','Corporate','Matched “company registration”.'],
  ];
  const art='<svg viewBox="0 0 100 82" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><path d="M8 72h84M13 67V16h14v51zM32 67V6h18v61zM56 15l13-4 16 52-13 4z"/><path d="M13 25h14m-14 27h14M32 16h18M32 54h18M59 25l13-4M69 58l13-4"/></g><g fill="currentColor"><circle cx="41" cy="60" r="2"/><circle cx="20" cy="60" r="2"/></g></svg>';
  const intro=live?'<label class="pick">Choose files<input type="file" id="upload" multiple accept=".pdf,.txt,.jpg,.jpeg,.png,.xlsx,.docx,.pptx" disabled></label>':
    '<button id="try">Try a sample file →</button>';
  $('catalogue').innerHTML=`<div class="lib-heading"><div><div class="kicker">${live?'Company documents':'Interactive preview · Fictional files'}</div>
    <h1>Sanko <em>Library</em></h1></div><span id="status"></span></div>
    <div class="deposit" id="drop">${art}<div><h2>${live?'Drop files here':'Meet the Custodian'}</h2>
    <p>${live?'The Custodian reads and sorts each file. You decide the uncertain ones.':'Try three examples. Review a filing decision and change its shelf. Samples reset when you reload.'}</p></div>${intro}</div>
    ${live?'<p class="hint">Company documents only · PDF, PNG, JPG, TXT, DOCX, XLSX or PPTX · 25 MiB each. Keep practitioner, patient and raw interview records out of this Library.</p>':''}
    <div role="status" id="receipt"></div><div id="log" aria-live="polite"></div>
    <div class="lib-tools"><div id="filters"></div><input type="search" aria-label="Search library" id="find" placeholder="Find a title or filename">
    <select aria-label="Department" id="shelf"></select></div>
    <div id="documents"></div><dialog id="record"></dialog>`;
  const message=text=>{ $('receipt').textContent=text; };
  function options(value,all) {
    return '<option value="">'+(all?'All departments':'Choose a department')+'</option>'+shelves.map(s=>
      '<option '+(s===value?'selected':'')+'>'+safe(s)+'</option>').join('');
  }
  function paint() {
    const query=$('find').value.trim().toLowerCase();
    const shown=rows.filter(r=>(!filter||r.state===filter||filter==='review'&&['stalled','failed'].includes(r.state))&&
      (!$('shelf').value||r.shelf===$('shelf').value)&&[r.title,r.name,r.shelf].join(' ').toLowerCase().includes(query));
    $('filters').innerHTML=['','review','filed','reading'].map(f=>{
      const n=rows.filter(r=>!f||r.state===f||f==='review'&&['stalled','failed'].includes(r.state)).length;
      return '<button data-filter="'+f+'" aria-pressed="'+(filter===f)+'">'+(f==='review'?'Review':states[f]||'All')+' · '+n+'</button>';
    }).join('');
    $('documents').innerHTML=shown.map(r=>`<button class="doc" data-id="${r.id}">
      <span class="ext">${safe(r.name.split('.').pop().toUpperCase())}</span>
      <span class="title"><strong>${safe(r.title)}</strong><small>${safe(r.name)} · ${date(r.added)}</small></span>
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
    <p class="reason">${safe(r.reason||'Paperless is reading your file.')}</p>
    ${canEdit?`<label>Title<input id="title" maxlength="120" value="${safe(r.title)}"></label>
    <label>Department<select id="department">${options(r.shelf||r.suggested,false)}</select></label>
    <button class="apply" id="confirm">Save filing</button>
    ${live?'<a class="download" href="file/'+r.id+'" download>Download original ↓</a>':''}`:
      r.state==='stalled'?'<button class="apply" id="confirm">Resume checks</button>':''}
    <p role="alert" id="problem"></p><h3>Filing history</h3>${r.history.map(h=>'<p class="history">'+safe(h.action)+' · '+safe(h.who)+' · '+date(h.at)+'</p>').join('')}`;
    $('close').onclick=()=>$('record').close();
    if ($('confirm')) $('confirm').onclick=save;
    $('record').showModal();
  }
  async function save() {
    const r=selected;
    const fields=r.state==='stalled'?{resume:true}:{title:$('title').value.trim(),shelf:$('department').value,revision:r.history.length};
    if (!fields.resume&&(!fields.title||!fields.shelf)) { $('problem').textContent='Enter a title and choose a department.'; return; }
    $('confirm').disabled=true;
    try {
      if (live) await request('file/'+r.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields)});
      else {
        Object.assign(r,{title:fields.title,shelf:fields.shelf,state:'filed',reason:'Confirmed in preview.'});
        r.history.push({action:'Filed in '+fields.shelf,who:'You',at:new Date()});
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
  $('find').oninput=paint;
  $('shelf').onchange=paint;
  $('documents').onclick=e=>inspect(e.target.closest('button')?.dataset.id);
  function resetView() { filter=''; $('shelf').value=''; $('find').value=''; }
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
      rows.unshift({id:'example'+rows.length,name,title,added,shelf,reason,state:shelf?'filed':'review',
        history:[{action:shelf?'Filed in '+shelf:'Sent for review',who:'Custodian',at:added}]});
      $('try').textContent=rows.length===samples.length?'Restart samples ↻':'Next sample →';
      message(name+(shelf?' filed in '+shelf+'.':' needs your decision. Select the file below.'));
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
    message('Check the receipts below. Keep your originals until filing is confirmed.');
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
