'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {runAgent} = require('../src/agent');
const {TOOLS} = require('../src/agent/tools');
const {reads,actions} = require('../src/agent/review');
const db = require('../src/services/supabase');
const {fakeClient,installFakeDb,toolResponse,textResponse} = require('./helpers/fakeDb');
function setup(t) {
  const {store,restore} = installFakeDb();
  t.after(restore);
  const practitioner = store.seedPractitioner();
  const turn = (content,script=[],extra={})=>runAgent({practitioner,channel:'whatsapp',send:()=>{},content,
    client:fakeClient(script),...extra});
  const draft = async (name='Example',extra={})=>turn('review this',[toolResponse('save_formulation',
    {plants:[{local_name:name}],confidence_score:1})],extra);
  return {store,practitioner,turn,draft};
}
const buttons = result=>result.replies.at(-1).choices;
test('every agent tool has a review policy, including tools disabled by default',()=>{
  assert.deepEqual(TOOLS.map(t=>t.name).sort(),[...reads,...Object.keys(actions),'delete_account'].sort());
});
test('an unrelated reply, another actor, another channel, a stale code or spoken text cannot approve',async t=>{
  const {store,turn,draft}=setup(t);
  const [approve]=buttons(await draft());
  const quiet = [textResponse('Please review')];
  await turn(approve,[],{practitioner:store.seedPractitioner()});
  await turn(approve,[],{channel:'simulator'});
  await turn(approve,quiet,{allowShortcuts:false,sourceMediaIds:['audio']});
  await turn(approve);
  const [expired]=buttons(await draft());
  store.reviews.at(-1).expires=0;
  await turn(expired);
  const [old]=buttons(await draft());
  await turn('yes',[textResponse('ok')]);
  await turn(old);
  assert.equal(store.formulations.length,0);
});
test('only an exact private match recalls reasoning and even that needs a new decision',async t=>{
  const {store,turn,draft}=setup(t);
  const [,back]=buttons(await draft('Èwé'));
  await turn(back+' | Check the spelling with the collector');
  const note=/Check the spelling/;
  assert.doesNotMatch(JSON.stringify(await draft('Ewe')),note);
  assert.doesNotMatch(JSON.stringify(await draft('Èwé',{practitioner:store.seedPractitioner()})),note);
  const same=await draft('Èwé');
  assert.match(same.replies[0].text,note);
  assert.equal(store.formulations.length,0);
  assert.doesNotMatch(JSON.stringify([store.agentMessages,store.events]),note);
  const [approve]=buttons(same);
  await Promise.all([turn(approve),turn(approve)]);
  assert.equal(store.formulations.length,1);
  assert.equal(store.formulations[0].plants[0].local_name,'Èwé');
});
test('loss of review storage fails closed and forged deletion is blocked',async t=>{
  const {turn,draft,store}=setup(t);
  const script=[toolResponse('delete_account',{confirmation:'DELETE MY SANKO ACCOUNT'}),textResponse('No')];
  const result=await turn('DELETE MY SANKO ACCOUNT',script,{allowShortcuts:false});
  assert.equal(result.toolCalls[0].result.ok,false);
  db.practitionerReview=async()=>{throw Error('unavailable');};
  assert.equal((await draft()).stopped,'unavailable');
  assert.equal(store.formulations.length,0);
});
test('profile writes need approval and stale proposals cannot replace a later correction',async t=>{
  const {turn,practitioner}=setup(t);
  const [approve]=buttons(await turn('Call me Example',[toolResponse('set_profile',{display_name:'Example'})]));
  assert.notEqual(practitioner.display_name,'Example');
  practitioner.display_name='Revised';
  await turn(approve);
  assert.equal(practitioner.display_name,'Revised');
});
test('conditional text and prior notes cannot be treated as a decision',async t=>{
  const {draft,turn,store}=setup(t);
  const [approve]=buttons(await draft());
  await turn(approve+' only if you change the plant');
  assert.equal(store.formulations.length,0);
  await turn(approve+' | I checked the herbarium label');
  assert.equal(store.formulations.length,1);
  assert.match((await draft()).replies[0].text,/herbarium label/);
  assert.equal(store.formulations.length,1);
});
test('a stale media reference cannot be attached to an approved record',async t=>{
  const {turn,draft,store,practitioner}=setup(t);
  practitioner.pending_source_media_id='photo-1';
  practitioner.pending_source_media_at=new Date().toISOString();
  const [approve]=buttons(await draft());
  practitioner.pending_source_media_id='photo-2';
  await turn(approve);
  assert.equal(store.formulations.length,0);
});
test('only an approved admin formulation correction may reach the separate export consent checks',()=>{
  for (const decision of [null,undefined,'returned','approved']) {
    assert.equal(db.approvedForExport({source:'admin_review', owner_reviews:{decision}}),decision==='approved');
  }
  assert.equal(db.approvedForExport({source:'admin_review'}),false);
  assert.equal(db.approvedForExport({source:'practitioner_edit'}),true);
});
test('the approval button works through the WhatsApp router with inference offline',async t=>{
  const {turn,draft,store,practitioner}=setup(t);
  const [approve]=buttons(await draft());
  const sent=[];
  const {processTurn}=require('../src/router');
  const transport={sendTextMessage:async(_,text)=>sent.push(text)};
  await processTurn(practitioner.phone_number,[{type:'interactive',interactive:{button_reply:{title:approve,id:'btn_0'}}}],transport);
  assert.equal(store.formulations.length,1);
  assert.match(sent.at(-1),/Saved/);
  await turn(approve);
  assert.equal(store.formulations.length,1);
});
test('an account link requires explicit approval, stays out of chat history and cannot be replayed',async t=>{
  const {turn,store}=setup(t);
  const [approve]=buttons(await turn('export',[toolResponse('export_account',{})]));
  assert.equal(store.uploads.length,0);
  const sent=await turn(approve);
  assert.match(sent.replies[0].text,/signed/);
  await turn(approve);
  assert.equal(store.uploads.length,1);
  assert.doesNotMatch(JSON.stringify(store.agentMessages),/signed\//);
});
test('an invitation shows the final destination and needs practitioner approval before patient consent',async t=>{
  const {turn,store}=setup(t);
  for (const [key,value] of Object.entries({PATIENT_TRACKING_ENABLED:'true',AGENT_TOOLS:'full'})) {
    const prior=process.env[key];
    process.env[key]=value;
    t.after(()=>{ if (prior==null) delete process.env[key]; else process.env[key]=prior; });
  }
  const sent=[];
  const options={sendPatientConsent:async data=>{sent.push(data);return true;}};
  const proposal=await turn('prepare invitation',[toolResponse('create_patient',
    {display_name:'Test Patient',phone_number:'08000000888'})],options);
  assert.match(proposal.replies[0].text,/\+2348000000888/);
  assert.equal(sent.length,0);
  assert.equal(store.patients.length,0);
  await turn(buttons(proposal)[0],[],options);
  assert.equal(sent.length,1);
  assert.equal(store.patients[0].consent_status,'pending');
});
test('withholding an index match requires a fresh review and preserves the local spelling',async t=>{
  const {turn,draft,store}=setup(t);
  const original=await draft('abeere');
  const [old,,local]=buttons(original);
  assert.match(local,/^Use local /);
  assert.ok(local.length<=20);
  const revised=await turn(local+' | Different plant here');
  assert.match(revised.replies.at(-2).text,/Local names only/);
  assert.doesNotMatch(revised.replies.at(-2).text,/Hunteria/);
  assert.equal(buttons(revised).length,2);
  await turn(old);
  assert.equal(store.formulations.length,0);
  await turn(buttons(revised)[0]);
  const [plant]=store.formulations[0].plants;
  assert.equal(plant.local_name,'abeere');
  assert.equal(plant.botanical,null);
  assert.equal(plant.botanical_source,null);
  const next=await draft('abeere');
  assert.match(next.replies[0].text,/Different plant here/);
  assert.equal(store.formulations.length,1);
});
