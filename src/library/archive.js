'use strict';

const fs = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { classify, shelves, suggest } = require('./custodian');
const { digest } = require('./paperless');

// One writer on the home server. Paperless holds the originals and OCR.
// This private receipt log stores only routing metadata, never bytes or text.
function archive(api, directory, model) {
  fs.mkdirSync(directory,{recursive:true, mode:0o700});
  const ledger=join(directory,'receipts.json');
  const rows=new Map((fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger,'utf8')) : []).map(r=>[r.id,r]));
  function commit(row) {
    const next=new Map(rows).set(row.id,row);
    const tmp=ledger+'.'+randomUUID();
    fs.writeFileSync(tmp,JSON.stringify([...next.values()]),{mode:0o600,flag:'wx',flush:true});
    fs.renameSync(tmp,ledger);
    rows.set(row.id,row);
    return row;
  }
  function show(row) {
    const { id,name,title,state,added,reason,shelf,suggested,history }=row;
    return { id,name,title,state,added,reason,shelf,suggested,history };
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
  async function apply(row,doc,shelf,title,reason,who,suggested) {
    const fields=await api.file(row,doc,shelf,title);
    const state=shelf?'filed':'review';
    return commit({...row,...fields,state,reason,shelf,suggested,
      history:[...row.history,{action:shelf?'Filed in '+shelf:'Sent for review',who,at:new Date().toISOString()}]});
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
    const decision=classify(row.name,doc.content);
    if (doc.duplicate_documents?.length) {
      return apply(row,doc,null,row.title,'Possible duplicate in Paperless. Compare the originals.','Custodian');
    }
    if (!decision.shelf && !decision.sensitive) {
      const hint=await suggest(row.name,doc.content,model).catch(()=>null);
      if (hint) {
        decision.suggested=hint;
        decision.reason='Local model suggests '+hint+'. Please confirm.';
      }
    }
    const heading=String(doc.content||'').split(/[\r\n]/).map(s=>s.trim()).find(s=>s.length>=6&&s.length<=85);
    const title=/^(scan|img|document|untitled|file|photo|dsc)[\s\d_-]*$/i.test(row.title)&&heading&&decision.shelf ? heading : row.title;
    await apply(row,doc,decision.shelf,title,decision.reason,'Custodian',decision.suggested);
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
      if (!['filed','review'].includes(row.state) || !shelves.includes(fields?.shelf) ||
        typeof fields.title!=='string' || !fields.title.trim() || fields.title.length>120 ||
        fields.revision!==row.history.length) return;
      const doc=await api.read(row);
      if (!doc.tags.includes(row.label) || doc.title!==row.title) return;
      return show(await apply(row,doc,fields.shelf,fields.title.trim(),'Confirmed by owner.',who));
    });
  }
  async function download(id) {
    const row=rows.get(id);
    if (!row || !['filed','review'].includes(row.state)) return;
    return { name:row.name, bytes:await api.original(row) };
  }
  return { receive, update, run, download, check:api.check, list:()=>[...rows.values()].reverse().map(show) };
}
module.exports={ archive };
