'use strict';

const fs = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { classify, shelves, suggest } = require('./custodian');
const { digest } = require('./paperless');

// One writer on the home server. Paperless holds the originals and OCR.
// This private receipt log stores only routing metadata, never bytes or text.
const lessons = import('../../sanko-landing page/public/control-assets/lessons.js');
function baseline(doc) {
  return digest(JSON.stringify([doc.title,[...(doc.tags||[])].sort(),doc.content]));
}
function existing(row) {
  // Old automatic assignments remain untouched in Paperless. Surface them for
  // owner review instead of interpreting an earlier guess as an approval.
  if (row.state==='filed' && !row.approved && row.history.at(-1)?.who==='Custodian') {
    return {...row,state:'review',suggested:row.shelf,shelf:undefined,
      reason:'Previously filed automatically. Check the original before confirming.'};
  }
  return row;
}
function archive(api, directory, model) {
  fs.mkdirSync(directory,{recursive:true, mode:0o700});
  const ledger=join(directory,'receipts.json');
  const rows=new Map((fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger,'utf8')) : []).map(r=>[r.id,existing(r)]));
  function commit(row) {
    const next=new Map(rows).set(row.id,row);
    const tmp=ledger+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify([...next.values()]),{mode:0o600,flag:'wx',flush:true});
    fs.renameSync(tmp,ledger);
    rows.set(row.id,row);
    return row;
  }
  function show(row) {
    const { id,name,title,state,added,reason,shelf,suggested,history,proposedTitle,aliases,note,phrase,lesson }=row;
    return { id,name,title,state,added,reason,shelf,suggested,history,proposedTitle,aliases,note,phrase,lesson };
  }
  const active=new Set();
  async function once(id,fn) {
    if (active.has(id)) throw Error('Busy');
    active.add(id);
    try { return await fn(); } finally { active.delete(id); }
  }
  const incoming=new Map();
  async function receive(name,bytes,who) {
    const id=digest(bytes);
    // An accepted receipt is already a duplicate while OCR or filing owns the
    // processing lock. Concurrent submissions share the first upload.
    const old=rows.get(id);
    if (old && old.state!=='failed') return { duplicate:true, row:show(old) };
    if (incoming.has(id)) return { duplicate:true, row:(await incoming.get(id)).row };
    const submission=once(id,async()=>{
      const added=new Date().toISOString();
      const row={ id,name,added,title:name.replace(/\.[^.]+$/,'').replace(/[_]+/g,' ').trim().slice(0,120)||'Untitled',
        state:'reading',history:[...(old?.history||[]),{ action:'Submitted',who,at:added }] };
      // Never automatically resend an upload with an uncertain network outcome.
      const task=await api.upload(name,bytes);
      return { duplicate:false,row:show(commit({...row,task})) };
    });
    incoming.set(id,submission);
    try { return await submission; } finally { incoming.delete(id); }
  }
  async function processOne(row) {
    const job=await api.task(row.task);
    if (job.failed) return commit({...row,state:'failed',reason:'Processing failed. Check Paperless tasks before resubmitting.'});
    if (!job.doc) {
      if (Date.now()-Date.parse(row.resumed||row.added)>3600000)
        commit({...row,state:'stalled',reason:'Check the task in Paperless, then resume.'});
      return;
    }
    row={...row,doc:job.doc};
    const doc=await api.read(row);
    const { recall }=await lessons;
    const guess=classify(row.name,doc.content);
    const duplicate=doc.duplicate_documents?.length;
    const remembered=!duplicate && !guess.sensitive && recall(rows.values(),row.name,doc.content);
    let { suggested, reason, lesson }=remembered || guess;
    if (duplicate) {
      suggested=undefined;
      reason='Possible duplicate in Paperless. Compare the originals.';
    } else if (!remembered && !guess.sensitive) {
      if (guess.shelf) suggested=guess.shelf;
      else {
        const hint=await suggest(row.name,doc.content,model).catch(()=>null);
        if (hint) {
          suggested=hint;
          reason='The local model suggests '+hint+'. Check the original.';
        }
      }
    }
    const heading=String(doc.content||'').split(/[\r\n]/).map(s=>s.trim()).find(s=>s.length>=6&&s.length<=85);
    const generic=/^(scan|img|document|untitled|file|photo|dsc)[\s\d_-]*$/i.test(row.title);
    const proposedTitle=generic && !duplicate && !guess.sensitive ? heading : undefined;
    // This worker only records an inbox proposal. The owner endpoint is the
    // sole caller of api.file, even when classification is unambiguous.
    commit({...row,state:'review',baseline:baseline(doc),proposedTitle,suggested,reason,lesson,
      history:[...row.history,{action:'Awaiting approval',who:'Custodian',at:new Date().toISOString()}]});
  }
  let busy=false;
  async function run() {
    if (busy) return;
    busy=true;
    try {
      for (const row of [...rows.values()]) {
        if (row.state!=='reading'||active.has(row.id)) continue;
        try { await once(row.id,()=>processOne(row)); }
        catch (err) {
          console.warn('Library processing paused',err.name,['Unmanaged record','Version changed','Filing was not confirmed'].includes(err.message)?err.message:'');
          const failures=(row.failures||0)+1;
          if (rows.get(row.id)===row) commit({...row,failures,state:failures>=5?'stalled':'reading',
            reason:'Could not verify the Paperless file. Check the connection or version.'});
        }
      }
    } finally { busy=false; }
  }
  async function update(id,fields,who) {
    return once(id,async()=>{
      const row=rows.get(id);
      if (!row) return;
      if (row.state==='stalled' && fields?.resume===true)
        return show(commit({...row,state:'reading',failures:0,reason:'Checking Paperless…',resumed:new Date().toISOString()}));
      if (!['filed','review'].includes(row.state) || fields?.action!=='approve' ||
        !shelves.includes(fields.shelf) || fields.revision!==row.history.length ||
        typeof fields.title!=='string'||!fields.title.trim()||fields.title.length>120) return;
      const { decision,normal }=await lessons;
      const edit={shelf:fields.shelf,title:fields.title.trim()};
      for (const [key,max] of Object.entries({aliases:300,note:600,phrase:100})) {
        const input=fields[key]??'';
        if (typeof input!=='string'||input.length>max) return;
        edit[key]=input.trim();
      }
      if (edit.phrase && (!edit.note || normal(edit.phrase).length<3)) return;
      const doc=await api.read(row);
      if (row.baseline ? baseline(doc)!==row.baseline :
        !doc.tags.includes(row.label)||doc.title!==row.title) return;
      const record=decision(row,edit,who);
      const saved=await api.file(row,doc,edit.shelf,edit.title);
      return show(commit({...row,...edit,...saved,approved:true,state:'filed',reason:'Approved by owner.',
        suggested:undefined,lesson:undefined,proposedTitle:undefined,baseline:undefined,
        history:[...row.history,record]}));
    });
  }
  async function search(query) {
    const matches=await api.search(query);
    return [...rows.values()].filter(r=>r.doc && matches.has(r.doc) &&
      ['filed','review'].includes(r.state)).map(r=>r.id);
  }
  async function download(id) {
    const row=rows.get(id);
    if (!row || !['filed','review'].includes(row.state)) return;
    return { name:row.name, bytes:await api.original(row) };
  }
  return { receive, update, run, search, download, check:api.check, list:()=>[...rows.values()].reverse().map(show) };
}
module.exports={ archive };
