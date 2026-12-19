'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {mail}=require('../src/mail/router');
const express=require('express');
const {hashPassword}=require('../src/utils/adminAccounts');
const {requireAuth}=require('../src/utils/basicAuth');

async function setup(t,enabled=true) {
  const password='fixture-only-credential';
  for (const [k,v] of Object.entries({SANKO_OWNER_REF:'OP-FE99',ADMIN_ACCOUNTS:
    'owner:OP-FE99:'+hashPassword(password)+';helper:OP-OTH9:'+hashPassword(password)})) {
    const old=process.env[k];
    process.env[k]=v;
    t.after(()=>{ if (old===undefined) delete process.env[k]; else process.env[k]=old; });
  }
  const row={key:'100-1',sender:'sender@example.org',recipient:'team@example.org',messageId:'<id@example.org>',
    delivered:['hello@sanko.africa'],subject:'Question',text:'<img src="https://example.org">',attachments:0};
  const sent=[];
  const transport=async input=>{
    if (input.action==='list') return {messages:[row,{...row,delivered:['other@example.org']}],omitted:0};
    if (input.action==='read') return row;
    sent.push(input.reply);
    return {accepted:true};
  };
  const app=express();
  app.use('/admin/mail',mail(requireAuth('Sanko'),enabled?transport:null));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const call=(action,body={},user='owner',guard='1')=>fetch('http://127.0.0.1:'+server.address().port+'/admin/mail/'+action,
    {method:'POST',headers:{Authorization:'Basic '+Buffer.from(user+':'+password).toString('base64'),
      'X-Sanko-Admin':guard,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const reply={key:row.key,sender:row.sender,to:row.recipient,from:row.delivered[0],subject:row.subject,text:'Reviewed response'};
  return {row,call,sent,reply};
}
test('company mail only opens for the named owner and only for the two Sanko identities',async t=>{
  const {row,call,sent}=await setup(t);
  assert.equal((await call('list',{},'helper')).status,403);
  assert.equal((await call('list',{},'owner','')).status,403);
  const response=await call('list');
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const list=await response.json();
  assert.equal(list.messages.length,1);
  assert.equal(list.messages[0].text,undefined);
  assert.equal((await (await call('read',{key:row.key})).json()).text,row.text);
  row.delivered=['other@example.org'];
  assert.equal((await call('read',{key:row.key})).status,400);
  assert.equal(sent.length,0);
});
test('only the reviewed reply can be sent once, with its original recipient, alias and thread',async t=>{
  const {reply,call,sent,row}=await setup(t);
  const send=token=>call('send',{token,confirm:true});
  for (const extra of [{from:'felix@sanko.africa'},{to:'other@example.org'},{text:' '},{key:'../../file'}]) {
    assert.equal((await call('review',{...reply,...extra})).status,400);
  }
  assert.equal((await send('forged')).status,400);
  const cancelled=await (await call('review',reply)).json();
  await call('discard',{token:cancelled.token});
  assert.equal((await send(cancelled.token)).status,400);
  const old=await (await call('review',reply)).json();
  const next=await (await call('review',{...reply,text:'Correction'})).json();
  assert.equal((await send(old.token)).status,400);
  assert.equal((await call('send',{token:next.token,confirm:true,text:'Changed'})).status,400);
  assert.equal((await call('send',{token:next.token})).status,400);
  assert.equal((await call('send',{token:next.token,confirm:true},'helper')).status,403);
  assert.equal(sent.length,0);
  const pair=await Promise.all([send(next.token),send(next.token)]);
  assert.deepEqual(pair.map(item=>item.status).sort(),[200,400]);
  assert.deepEqual(sent,[{from:reply.from,to:row.recipient,subject:'Re: Question',text:'Correction',parent:row.messageId}]);
  row.delivered=['felix@sanko.africa'];
  row.recipient='user@example.org\r\nBcc: other@example.org';
  const detail=await (await call('read',{key:row.key})).json();
  assert.deepEqual(detail.from,['felix@sanko.africa']);
  assert.equal(detail.to,null);
});
test('mail is disabled until the server has a provider',async t=>{
  const {call}=await setup(t,false);
  assert.equal((await call('list')).status,503);
});
test('mail bridge handles synthetic MIME and a captured outbound reply without a network connection',()=>{
  execFileSync('python3',['-I','-B','tests/mailbox_fixture.py']);
});
