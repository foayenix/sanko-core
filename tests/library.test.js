'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tmpdir }=require('node:os');
const { join }=require('node:path');
const { mkdtempSync,readFileSync,rmSync }=require('node:fs');
const { randomUUID }=require('node:crypto');
const express=require('express');
const { archive }=require('../src/library/archive');
const { classify,shelves }=require('../src/library/custodian');
const { paperless,digest }=require('../src/library/paperless');
const { library,accepts }=require('../src/library/router');
const { requireAuth }=require('../src/utils/basicAuth');
const { hashPassword }=require('../src/utils/adminAccounts');

async function listen(app,t) {
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  return 'http://127.0.0.1:'+server.address().port;
}
function storage(t) {
  const dir=mkdtempSync(join(tmpdir(),'sanko-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('Custodian routes all 12 departments and holds ambiguous or sensitive items',()=>{
  ['board minutes','invoice','contract','abstract','release notes','grant','partnership',
    'logo','supplier list','staff handbook','privacy policy','business plan'].forEach((text,i)=>{
    assert.equal(classify('scan.pdf',text).shelf,shelves[i]);
  });
  assert.equal(classify('scan.pdf','invoice grant').shelf,undefined);
  assert.equal(classify('receipt.pdf','Patient consultation notes').sensitive,true);
  assert.equal(classify('file.pdf','').shelf,undefined);
  assert.equal(classify('invoice.pdf','').shelf,'Finance');
  assert.equal(accepts('cost.pdf',Buffer.from('not pdf')),false);
  assert.equal(accepts('../test.txt',Buffer.from('test')),false);
  assert.equal(accepts('test.txt',Buffer.from('test')),true);
  assert.throws(()=>paperless('https://example.org:9999','test'));
  assert.throws(()=>paperless('http://user@127.0.0.1:7000','test'));
});

test('Paperless v10 workflow survives a restart, deduplicates and protects existing tags and original',async t=>{
  const data=Buffer.from('Workshop invoice\nAmount due\nFICTIONAL ONLY');
  const task=randomUUID();
  const tags=[], doc={ id:55,tags:[999],content:data.toString() };
  let uploads=0, finished=false, original=data;
  const app=express();
  app.use('/api',(req,res,next)=>{
    if (req.get('authorization')!=='Token example' || req.get('accept')!=='application/json; version=10') return res.sendStatus(401);
    next();
  });
  app.use(express.json());
  app.get('/api/tags/',(req,res)=>res.json({results:tags.filter(x=>x.name===req.query.name__iexact)}));
  app.post('/api/tags/',(req,res)=>{
    const item={id:tags.length+1,name:req.body.name};
    tags.push(item);res.status(201).json(item);
  });
  app.post('/api/documents/post_document/',express.raw({type:'multipart/form-data'}),async(req,res)=>{
    const form=await new Response(req.body,{headers:{'content-type':req.get('content-type')}}).formData();
    if (form.get('document').name!=='scan_03.txt'||await form.get('document').text()!==data.toString()) return res.sendStatus(400);
    doc.tags.push(Number(form.get('tags')));
    uploads++;
    res.json(task);
  });
  app.get('/api/tasks/',(req,res)=>res.json({results:req.query.task_id===task?
    [{task_id:task,status:finished?'success':'started',related_document_ids:[55]}]:[]}));
  app.get('/api/documents/55/',(_req,res)=>res.json(doc));
  app.get('/api/documents/55/download/',(req,res)=>req.query.original==='true'?res.send(original):res.sendStatus(400));
  app.patch('/api/documents/55/',(req,res)=>res.json(Object.assign(doc,req.body)));
  const api=paperless(await listen(app,t),'example');
  const dir=storage(t);
  let store=archive(api,dir);
  await store.check();
  const {row}=await store.receive('scan_03.txt',data,'OP-ABCD');
  assert.equal(row.id,digest(data));
  await store.run();
  assert.equal(store.list()[0].state,'reading');
  store=archive(api,dir);
  assert.equal((await store.receive('again.txt',data,'OP-ABCD')).duplicate,true);
  assert.equal(uploads,1);
  finished=true;
  await store.run();
  const entry=store.list()[0];
  assert.equal(entry.state,'review');
  assert.equal(entry.shelf,undefined);
  assert.equal(entry.suggested,'Finance');
  assert.equal(entry.proposedTitle,'Workshop invoice');
  assert.equal(doc.title,undefined);
  assert.deepEqual(doc.tags,[999,1]);
  const approval={action:'approve',shelf:'Finance',title:entry.proposedTitle,revision:2};
  assert.equal(await store.update(row.id,{...approval,action:undefined},'OP-ABCD'),undefined);
  doc.tags.push(42);
  assert.equal(await store.update(row.id,approval,'OP-ABCD'),undefined);
  doc.tags.pop();
  assert.equal(tags.length,1);
  assert.equal((await store.update(row.id,approval,'OP-ABCD')).state,'filed');
  assert.equal(doc.title,'Workshop invoice');
  assert.deepEqual(doc.tags,[999,1,2]);
  assert.equal(tags[1].name,'Sanko · Finance');
  assert.equal(readFileSync(join(dir,'receipts.json'),'utf8').includes('FICTIONAL ONLY'),false);
  const fields={action:'approve',shelf:'Operations',title:'Logistics costs',revision:3};
  const saved=await store.update(row.id,fields,'OP-ABCD');
  assert.equal(saved.shelf,'Operations');
  assert.equal(await store.update(row.id,fields,'OP-ABCD'),undefined);
  assert.deepEqual(doc.tags,[999,1,3]);
  assert.deepEqual((await store.download(row.id)).bytes,data);
  original=Buffer.from('a different version');
  await assert.rejects(store.download(row.id));
  assert.equal(await store.download('55'),undefined);
});

test('Library restricts reads and deposits to the named owner, even in standalone mode',async t=>{
  const secret=randomUUID();
  const hash=hashPassword(secret);
  process.env.ADMIN_ACCOUNTS='sample:OP-ABCD:'+hash+';staff:OP-1234:'+hash;
  process.env.SANKO_OWNER_REF='OP-ABCD';
  process.env.ADMIN_PASSWORD=secret;
  const app=express();
  let calls=0;
  const store={run:async()=>{},check:async()=>{},list:()=>[],receive:async()=>{calls++;return {duplicate:false};}};
  app.use('/admin/library',library(requireAuth(),store,true));
  const base=await listen(app,t)+'/admin/library/';
  const user=name=>'Basic '+Buffer.from(name+':'+secret).toString('base64');
  const headers={Authorization:user('sample'),'Content-Type':'application/octet-stream','X-File-Name':'example.txt'};
  assert.equal((await fetch(base)).status,401);
  for(const name of ['staff','felix']){
    assert.equal((await fetch(base+'catalogue',{headers:{Authorization:user(name)}})).status,403);
  }
  const page=await fetch(base,{headers});
  assert.equal(page.status,200);
  assert.equal(page.headers.get('cache-control'),'private, no-store');
  const send=()=>fetch(base+'deposit',{method:'POST',headers,body:'fixture'});
  assert.equal((await send()).status,403);
  headers['X-Sanko-Admin']='1';
  headers['X-File-Name']='example.exe';
  assert.equal((await send()).status,415);
  headers['X-File-Name']='example.txt';
  assert.equal((await send()).status,202);
  assert.equal(calls,1);
});

test('Failed tasks are visible and retries are explicit, uncertain files require review',async t=>{
  let failed=true;
  const store=archive({upload:async()=>randomUUID(),task:async()=>failed?{failed:true}:{doc:1},
    read:async()=>({content:'Not categorised'}),file:async()=>({label:1,title:'Unsorted'})},storage(t));
  const data=Buffer.from('fictional note');
  await store.receive('note.txt',data,'OP-ABCD');
  await store.run();
  assert.equal(store.list()[0].state,'failed');
  failed=false;
  await store.receive('note.txt',data,'OP-ABCD');
  await store.run();
  assert.equal(store.list()[0].state,'review');
});

test('Repeated deposits share a pending upload and stay idempotent during OCR',async t=>{
  let calls=0, release;
  const gate=new Promise(resolve=>{ release=resolve; });
  const store=archive({upload:async()=>{ calls++; return randomUUID(); },
    task:async()=>{ await gate; return {}; }},storage(t));
  const submit=()=>store.receive('sample.txt',Buffer.from('same'),'OP-ABCD');
  const pair=await Promise.all([submit(),submit()]);
  assert.deepEqual(pair.map(x=>x.duplicate),[false,true]);
  const processing=store.run();
  try { assert.equal((await submit()).duplicate,true); } finally { release(); }
  await processing;
  assert.equal(calls,1);
});

test('Only approved explanations guide later proposals, including after restart',async t=>{
  const dir=storage(t);
  const docs=new Map();
  let calls=0;
  const api={upload:async(name,bytes)=>{
    const id=docs.size+1;
    docs.set(id,{id,content:bytes.toString(),tags:[88],title:name});
    return id;
  },task:async doc=>({doc}),read:async row=>docs.get(row.doc),
  file:async(row,doc,shelf,title)=>{
    calls++;
    doc.tags=[88,99];doc.title=title;
    return {title,label:99};
  },search:async()=>new Set([1,2000])};
  let store=archive(api,dir);
  const submit=async text=>{
    const {row}=await store.receive('invoice.txt',Buffer.from(text),'OP-ABCD');
    await store.run();
    return store.list().find(r=>r.id===row.id);
  };
  const one=await submit('Pilot workshop invoice');
  assert.equal(calls,0);
  const edit={action:'approve',shelf:'Operations',title:'Pilot costs',revision:2,
    phrase:'pilot workshop',aliases:'field visit',note:'Keep field costs with the project.'};
  assert.equal(await store.update(one.id,{...edit,note:''},'OP-ABCD'),undefined);
  assert.equal(calls,0);
  await store.update(one.id,edit,'OP-ABCD');
  store=archive(api,dir);
  const two=await submit('PILOT-workshop invoice B');
  assert.equal(two.state,'review');
  assert.equal(two.suggested,'Operations');
  assert.equal(two.lesson.note,edit.note);
  assert.equal(calls,1);
  assert.deepEqual(await store.search('workshop'),[one.id]);
  await store.update(two.id,{...edit,shelf:'Legal',note:'Other reason'},'OP-ABCD');
  const third=await submit('Pilot workshop invoice C');
  assert.equal(third.suggested,undefined);
  assert.match(third.reason,/different departments/);
  const sensitive=await submit('Patient records for pilot workshop');
  assert.equal(sensitive.suggested,undefined);
  assert.equal(sensitive.lesson,undefined);
  const updated=await store.update(two.id,{...edit,revision:3,phrase:'',title:'Replacement'},'OP-ABCD');
  assert.equal(updated.history.at(-1).previousTitle,'Pilot costs');
  assert.equal(updated.history.at(-1).previous,'Legal');
  const next=await submit('Pilot workshop invoice D');
  assert.equal(next.suggested,'Operations');
  assert.equal(calls,3);
});

test('Previously automatic assignments require review without writing to Paperless',async t=>{
  const dir=storage(t);
  const row={state:'filed',id:'old',title:'Example',shelf:'Legal',history:[{who:'Custodian'}]};
  require('node:fs').writeFileSync(join(dir,'receipts.json'),JSON.stringify([row]));
  const store=archive({},dir);
  await store.run();
  assert.equal(store.list()[0].state,'review');
  assert.equal(store.list()[0].suggested,'Legal');
  assert.equal(store.list()[0].shelf,undefined);
});
