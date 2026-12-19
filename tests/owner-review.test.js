'use strict';
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const db = require('../src/services/supabase');
const { installFakeDb } = require('./helpers/fakeDb');
const { store, isOwner } = require('../src/ownerReview');
const { hashPassword } = require('../src/utils/adminAccounts');
const ref = 'OP-TEST';
const id = 'af58a1dc-c275-4dbb-bd73-b528e9d97b45';
const password = 'fictional-local-fixture';
const initial = { ...process.env };
const methods = { ...store };
let base, server, fake;
before(async () => {
  process.env.ADMIN_ACCOUNTS = 'owner:' + ref + ':' + hashPassword(password) + ';helper:OP-OTHER:' + hashPassword(password);
  process.env.SANKO_OWNER_REF = ref;
  process.env.ADMIN_PASSWORD = password;
  const app = express();
  app.use('/admin', require('../src/admin'));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = 'http://127.0.0.1:' + server.address().port + '/admin/';
});
beforeEach(() => { fake = installFakeDb(); });
afterEach(() => { fake.restore(); Object.assign(store, methods); });
after(async () => {
  for (const key of ['ADMIN_ACCOUNTS', 'SANKO_OWNER_REF', 'ADMIN_PASSWORD']) {
    if (initial[key] == null) delete process.env[key];
    else process.env[key] = initial[key];
  }
  await new Promise(resolve => server.close(resolve));
});
function call(path, body, user = 'owner', csrf = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (user) headers.Authorization = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  if (csrf) headers['X-Sanko-Admin'] = '1';
  return fetch(base + (path ? 'api/owner/' + path : ''), {
    headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
  });
}
test('a named owner is required even if the legacy password works', async () => {
  let accessed = false;
  store.detail = async () => { accessed = true; };
  assert.equal((await call('detail', { id }, null)).status, 401);
  for (const user of ['helper', 'felix']) assert.equal((await call('detail', { id }, user)).status, 403);
  assert.equal((await call('detail', { id }, 'owner', false)).status, 400);
  assert.equal((await call('detail', { id, reviewer_ref: 'OP-FAKE' })).status, 400);
  assert.equal(accessed, false);
  const accounts = process.env.ADMIN_ACCOUNTS;
  try {
    process.env.ADMIN_ACCOUNTS += ';other:OP-TEST:test';
    assert.equal(isOwner({ username: 'owner', ref, legacy: false }), false);
  } finally { process.env.ADMIN_ACCOUNTS = accounts; }
});
test('a pending summary escapes names and does not embed evidence, reasons or private correction values', async () => {
  store.snapshot = async () => ({ total: 1, recent: [], pending: [
    { id, local_name: '<b>fixture</b>', reason: 'private reason', after_value: 'private correction', source: 'private source' },
  ] });
  const html = await (await call('')).text();
  assert.match(html, /&lt;b&gt;fixture&lt;\/b&gt;/);
  assert.doesNotMatch(html, /private reason|private correction|private source/);
  const other = await (await call('', undefined, 'helper')).text();
  assert.match(other, /Owner access required/);
  assert.doesNotMatch(other, /&lt;b&gt;fixture/);
  store.snapshot = async () => { throw new Error('internal-only'); };
  const down = await (await call('')).text();
  assert.match(down, /Review data unavailable/);
  assert.doesNotMatch(down, /internal-only/);
});
test('only the defined plant fields are persisted and attribution comes from the account', async () => {
  let stored;
  store.submit = async (plant, submitted_by) => { stored = { plant, submitted_by }; return { id }; };
  assert.equal((await call('plant', { local_name: 'Sample', source: '  ' })).status, 400);
  assert.equal((await call('plant', { local_name: 'Sample', source: 'Source', region: {} })).status, 400);
  const response = await call('plant', { local_name: ' Sample ', source: ' Source ', submitted_by: 'fake', decision: 'approved' });
  assert.equal(response.status, 201);
  assert.deepEqual(stored, { submitted_by: ref, plant: { local_name: 'Sample', source: 'Source', language: '', region: '', botanical: '' } });
  store.submit = async () => { throw Object.assign(new Error('private error'), { code: '23505' }); };
  assert.equal((await call('plant', stored.plant)).status, 409);
});
test('an audited Vault read exposes only reviewable fields and fails closed when audit fails', async () => {
  const row = { id, practitioner_id: 'test-owner', notes: 'private test leaf', original_text: 'withheld' };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: row }) };
  db.getClient = () => ({ from: () => query });
  const response = await call('record', { code: 'FM-00001' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { notes: 'private test leaf' });
  assert.equal(fake.store.audit[0].metadata.reviewer_ref, ref);
  db.writeAuditEvent = async () => { throw new Error('internal-only'); };
  const denied = await call('record', { code: 'FM-00001' });
  assert.equal(denied.status, 503);
  assert.doesNotMatch(await denied.text(), /internal-only|private test leaf/);
});
test('each decision needs a reason, rejects stale actions and records only the authenticated reference', async () => {
  const request = { id, decision: 'approved', reason: 'Verified source', decided_by: 'other' };
  let received;
  store.decide = async (...args) => { received = args; return 'approved'; };
  for (const change of [{ reason: ' ' }, { reason: 'x'.repeat(601) }, { decision: 'publish' }, { id: 'wrong' }]) {
    assert.equal((await call('decision', { ...request, ...change })).status, 400);
  }
  assert.equal(received, undefined);
  assert.equal((await call('decision', request)).status, 200);
  assert.deepEqual(received, [id, 'approved', 'Verified source', ref]);
  for (const status of ['conflict','stale','incomplete']) {
    store.decide = async () => status;
    assert.equal((await call('decision', request)).status, 409);
  }
});
test('Atlas citations are checked on import and resubmission, and the published spelling survives edits', async () => {
  const papers = require('../sanko-landing page/public/atlas/papers.json');
  const paper = papers.find(p=>p.entries.some(e=>e[2]));
  const entry = paper.entries.find(e=>e[2]);
  const atlas = JSON.stringify(['Sanko Atlas 1',paper.doi,entry]);
  assert.equal((await call('atlas',{atlas},'helper')).status,403);
  assert.equal((await call('atlas',{atlas},'owner',false)).status,400);
  const proposal = await (await call('atlas',{atlas})).json();
  assert.equal(proposal.local_name,entry[2]);
  assert.equal(proposal.botanical,entry[0]);
  assert.ok(proposal.source.includes(paper.doi));
  let saved;
  store.submit = async plant=>{ saved=plant; return {id}; };
  const altered = atlas.replace(entry[0],'Other spelling');
  assert.equal((await call('atlas',{atlas:altered})).status,400);
  assert.equal((await call('plant',{...proposal,atlas:altered})).status,400);
  assert.equal(saved,undefined);
  assert.equal((await call('plant',{...proposal,botanical:'Proposed alternative',decision:'approved'})).status,201);
  assert.equal(saved.atlas,atlas);
  assert.equal(saved.decision,undefined);
  assert.equal(saved.botanical,'Proposed alternative');
});
test('plant precedents are scoped to the reviewed label, language and region and never decide the new row', async () => {
  const plant={local_name:'Èwé',language:'Yorùbá',region:'Ogun',botanical:'Example',source:'Test'};
  let filter;
  const query = {
    select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{plant,decision:null}}),
    contains:(field,ctx)=>{filter=ctx;return query;},not:()=>query,neq:()=>query,order:()=>query,
    limit:async()=>({data:[{plant,decision:'returned',reason:'Check the voucher'}]}),
  };
  db.getClient=()=>({from:()=>query});
  const detail=await (await call('detail',{id})).json();
  assert.deepEqual(filter,{local_name:plant.local_name,language:plant.language,region:plant.region});
  assert.equal(detail.lessons[0].reason,'Check the voucher');
  assert.equal(detail.decision,null);
});
