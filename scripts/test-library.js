'use strict';

// Never boot the integration stack against a developer's home archive.
const assert=require('node:assert/strict');
const { randomUUID }=require('node:crypto');
const { mkdtempSync }=require('node:fs');
const { join }=require('node:path');
const { spawn }=require('node:child_process');
const { setTimeout:wait }=require('node:timers/promises');
const { hashPassword }=require('../src/utils/adminAccounts');

async function test() {
  assert.equal(process.env.GITHUB_ACTIONS,'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  const pass=randomUUID();
  const env={ PATH:process.env.PATH, HOME:mkdtempSync(join(process.env.RUNNER_TEMP,'company-')),
    ADMIN_ACCOUNTS:'owner:OP-1234:'+hashPassword(pass), SANKO_OWNER_REF:'OP-1234' };
  const child=spawn(process.execPath,['scripts/library.js'],{env,stdio:'inherit'});
  const base='http://127.0.0.1:7319/admin/library/';
  const send=async(path,payload={})=>{
    const res=await fetch(base+path,{...payload,headers:{'X-Sanko-Admin':'1',
      Authorization:'Basic '+Buffer.from('owner:'+pass).toString('base64'),...payload.headers}});
    if (!res.ok) throw Error('HTTP '+res.status+' from '+path);
    return res;
  };
  try {
    let ready=false;
    for(let i=0;i<300;i++) {
      if(child.exitCode!==null) throw Error('Library exited during startup');
      try { ready=(await (await send('catalogue')).json()).online; }
      catch { /* Containers start before the local web process. */ }
      if (ready) break;
      await wait(1000);
    }
    assert.ok(ready,'Paperless did not start');
    console.log('Local account and Paperless connection ready');
    const body='Workshop invoice\nAmount due\nFictional integration check '+randomUUID();
    const deposit=async()=> (await send('deposit',{method:'POST',body,
      headers:{'Content-Type':'application/octet-stream','X-File-Name':'scan_031.txt'}})).json();
    assert.equal((await deposit()).duplicate,false);
    assert.equal((await deposit()).duplicate,true);
    console.log('Upload and duplicate check passed');
    let row;
    for(let i=0;i<70;i++) {
      row=(await (await send('catalogue')).json()).rows[0];
      if(row.state!=='reading') break;
      await wait(2000);
    }
    assert.equal(row.state,'review',row.reason);
    assert.equal(row.shelf,undefined);
    assert.equal(row.suggested,'Finance');
    const search=await (await send('search',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text:'Amount due'})})).json();
    assert.deepEqual(search.ids,[row.id]);
    const edit={title:'Test receipt',shelf:'Operations',revision:row.history.length,
      phrase:'workshop invoice',note:'Track workshop costs with the event.'};
    await assert.rejects(send('file/'+row.id,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(edit)}),/HTTP 409/);
    assert.equal(await (await send('file/'+row.id)).text(),body);
    const changed=await (await send('file/'+row.id,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...edit,action:'approve'})})).json();
    assert.equal(changed.row.shelf,'Operations');
    assert.equal(changed.row.state,'filed');
    const next=await (await send('deposit',{method:'POST',body:body+' second',
      headers:{'Content-Type':'application/octet-stream','X-File-Name':'invoice.txt'}})).json();
    for(let i=0;i<60;i++) {
      row=(await (await send('catalogue')).json()).rows.find(r=>r.id===next.row.id);
      if(row.state!=='reading') break;
      await wait(2000);
    }
    assert.equal(row.state,'review');
    assert.equal(row.lesson?.note,edit.note);
    assert.equal(row.suggested,'Operations');
    assert.equal(row.shelf,undefined);
    console.log('Paperless search, explicit approval, original download and owner guidance passed');
  } finally { child.kill(); }
}
test().catch(error=>{console.error(error.message);process.exitCode=1;});
