'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {rehearsal}=require('../src/field/router');
const {hashPassword}=require('../src/utils/adminAccounts');
const {requireAuth}=require('../src/utils/basicAuth');
const {visit,transition}=require('../sanko-landing page/public/control-assets/field-flow.js');
const answers=['Ewe A','Leaves','Fresh','Further details withheld'];

test('private notes require separate permission, and refusal closes the visit',()=>{
  const open=transition(visit('IF-01'),'agent',{seq:0,action:'start'},'Tunde');
  for (const role of ['owner','agent']) assert.throws(()=>transition(open,role,{seq:1,action:'allow'},'Test'));
  const refused=transition(open,'practitioner',{seq:1,action:'decline'},'Test');
  assert.throws(()=>transition(refused,'agent',{seq:2,action:'submit',answers},'Test'));
  assert.deepEqual(refused.answers,[]);
});
test('return invalidates confirmation, preserves original and requires revised answers and fresh read-back',()=>{
  let r=visit('IF-01');
  const go=(role,action,data={})=>{r=transition(r,role,{seq:r.seq,action,...data},role);};
  go('agent','start');go('practitioner','allow');
  assert.throws(()=>go('agent','submit',{answers:['unexpected input',...answers.slice(1)]}));
  go('agent','submit',{answers});go('practitioner','confirm');
  assert.throws(()=>go('owner','approve',{reason:' '}));
  go('owner','return',{reason:'Check the plant part'});
  assert.equal(r.confirmed,undefined);
  assert.throws(()=>go('agent','submit',{answers}));
  go('agent','submit',{answers:answers.with(1,'Uncertain')});
  assert.equal(r.v,2);
  assert.deepEqual(r.versions[0].answers,answers);
  assert.throws(()=>go('owner','approve',{reason:'Old version'}));
  go('practitioner','confirm');
  go('owner','approve',{reason:'Uncertainty preserved'});
  assert.equal(r.confirmed,2);
  go('practitioner','withdraw');
  assert.deepEqual(r.answers,[]);assert.deepEqual(r.versions,[]);
  assert.ok(!JSON.stringify(r).includes('Uncertainty preserved'));
});
test('home rehearsal uses owner auth, expiring role and visit grants, stale write protection and isolated visits',async t=>{
  const password='fixture-only-credential';
  for(const [name,value] of Object.entries({SANKO_OWNER_REF:'OP-FE99',ADMIN_ACCOUNTS:
    'owner:OP-FE99:'+hashPassword(password)+';helper:OP-OTH9:'+hashPassword(password)})){
    const saved=process.env[name];
    process.env[name]=value;
    t.after(()=>{if(saved===undefined) delete process.env[name]; else process.env[name]=saved;});
  }
  let now=1000;
  const service=rehearsal(()=>now);
  const app=express();
  app.use('/admin/field',service.ownerRoom(requireAuth('Field')));
  app.use('/field',service.guestRoom());
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const send=async (who,action,seq,status=200,extra={})=>{
    const owner=['owner','helper'].includes(who);
    const response=await fetch(base+(owner?'/admin':'')+'/field/api',{method:'POST',headers:{
      'Content-Type':'application/json','X-Sanko-Field':'1',...(owner?{Authorization:'Basic '+Buffer.from(who+':'+password).toString('base64')}:{'X-Visit-Code':who})
    },body:JSON.stringify({id:'IF-01',action,seq,...extra})});
    assert.equal(response.status,status,action+' expected '+status);
    if(status===200) return response.json();
  };
  assert.equal((await fetch(base+'/admin/field/')).status,401);
  assert.match(await (await fetch(base+'/field/')).text(),/data-mode="guest"/);
  await send('helper','refresh',0,403);
  await send('invalid','refresh',0,403);
  const invite=async role=>(await send('owner','invite-'+role,0)).issued.code;
  const stale=await invite('agent'), agent=await invite('agent'),holder=await invite('practitioner');
  await send(stale,'refresh',0,403);
  await send(agent,'start',0,403,{id:'IL-02'});
  assert.equal((await send(agent,'start',0)).records.length,1);
  await send(agent,'start',0,409);
  await send(agent,'allow',1,409,{role:'practitioner'});
  await send(holder,'allow',1);
  await send(agent,'submit',2,200,{answers});
  assert.deepEqual((await send('owner','refresh',3)).records[0].answers,[]);
  await send(agent,'confirm',3,409);
  await send(holder,'confirm',3);
  for(const who of [agent,holder]) await send(who,'approve',4,409,{role:'owner',reason:'Attempt'});
  const receipt=await send('owner','approve',4,200,{reason:'Confirmed locally'});
  assert.equal(receipt.records[0].stage,'approved');
  assert.equal(receipt.records[0].history.at(-1).actor,'OP-FE99');
  assert.equal(receipt.records[1].stage,'assigned');
  await send('owner','approve',4,409,{reason:'Replay'});
  now+=1800001;
  await send(agent,'refresh',5,403);
  const second=(await send('owner','invite-agent',5)).issued.code;
  await send('owner','revoke',5);
  await send(second,'refresh',5,403);
  assert.equal((await send('owner','restart',5)).records[0].stage,'assigned');
});
