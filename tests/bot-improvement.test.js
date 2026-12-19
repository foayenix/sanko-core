'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeClient, installFakeDb, textResponse, toolResponse } = require('./helpers/fakeDb');
const db = require('../src/services/supabase');
const { runAgent, recordsRead } = require('../src/agent');
const quality = require('../src/agent/quality');
const { replay } = require('../scripts/bot-review');
const { loadCases } = require('../evals/run');
const { scoreCase } = require('../evals/score');

function setup(t) {
  const fake = installFakeDb();
  t.after(fake.restore);
  const practitioner = fake.store.seedPractitioner();
  const turn = (content, client, options = {}) => runAgent({
    practitioner, content, client, channel: 'whatsapp', send: () => {}, ...options,
  });
  return { store: fake.store, practitioner, turn };
}

const input = { plants: [{ local_name: 'bitter leaf' }], condition_local: 'fixture', confidence_score: 0.9 };
const save = (data = input) => toolResponse('save_formulation', data);
const short_code = 'FM-00001';
const read = () => toolResponse('get_formulation', { short_code });
const change = () => toolResponse('update_formulation', { short_code, notes: 'dried' });

test('failed, missing, mismatched and malformed results never unlock an edit', () => {
  for (const [id, content, is_error] of [
    ['x', '{}'], ['x', 'bad JSON'], ['x', '{"ok":false,"short_code":"FM-00001"}'],
    ['other', '{"ok":true,"short_code":"FM-00001"}'], ['x', '{"ok":true,"short_code":"FM-00002"}'],
    ['x', '{"ok":true,"short_code":"FM-00001"}', true],
  ]) {
    const history = [
      { role: 'user', content: 'Please check' },
      { role: 'assistant', content: [{ ...read().content.at(-1), id: 'x' }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] },
      { role: 'assistant', content: 'Change it?' },
    ];
    assert.equal(recordsRead(history).size, 0);
  }
});

test('same-turn edits wait for a new message and a successful edit consumes the read', async t => {
  const { store, practitioner, turn } = setup(t);
  store.seedFormulation(practitioner.id, { notes: 'fresh' });
  const result = await turn('Check my note', fakeClient([read(), change(), textResponse('Fresh to dried?')]));
  assert.match(result.toolCalls[1].result.error, /new message/);
  assert.equal(store.formulations[0].notes, 'fresh');
  const next = await turn('Yes, change it', fakeClient([change(), textResponse('Done')]));
  assert.equal(next.toolCalls[0].result.pending,true);
  assert.equal(store.formulations[0].notes,'fresh');
  const approved = await turn(next.replies.at(-1).choices[0]);
  assert.equal(approved.toolCalls[0].result.ok,true);
  assert.equal(store.formulations[0].notes, 'dried');
  const stale = await turn('Another question', fakeClient([change(), textResponse('I must check')]));
  assert.equal(stale.toolCalls[0].result.ok, false);
});

test('declining a correction skips inference and expires the previous read', async t => {
  const { store, practitioner, turn } = setup(t);
  store.seedFormulation(practitioner.id, { notes: 'fresh' });
  await turn('Look it up', fakeClient([read(), textResponse('Change it?')]));
  const client = fakeClient([change(), textResponse('Edited')]);
  await turn('No, leave it', client);
  assert.equal(client.calls.length, 0);
  const later = await turn('What else?', client);
  assert.equal(later.toolCalls[0].result.ok, false);
  assert.equal(store.formulations[0].notes, 'fresh');
});

test('repeated calls do not duplicate a record, a distinct second remedy still saves', async t => {
  const { turn, store } = setup(t);
  const result = await turn('Save both', fakeClient([save(), save({ ...input, confidence_score: 0.6 }),
    save({ ...input, plants: [{ local_name: 'ginger' }] }), textResponse('Done')]));
  assert.equal(result.toolCalls.length,1);
  const approve = result.replies.at(-1).choices[0];
  await turn(approve);
  await turn(approve);
  assert.equal(store.formulations.length,1);
  const other=await turn('Second',fakeClient([save({...input,plants:[{local_name:'ginger'}]})]));
  await turn(other.replies.at(-1).choices[0]);
  assert.equal(store.formulations.length, 2);
  assert.equal(store.reviews.filter(r=>r.decision==='approved').length,2);
});

test('when the model goes offline a practitioner can approve the exact draft and get the real receipt', async t => {
  const { turn, store } = setup(t);
  let count = 0;
  const client = { messages: { async create() {
    if (count++) throw new Error('private details');
    return toolResponse('save_formulation', input, { text: 'Saving now.' });
  } } };
  const result = await turn('Save', client);
  assert.equal(store.formulations.length,0);
  const confirmed=await turn(result.replies.at(-1).choices[0],client);
  assert.equal(count,1);
  assert.match(confirmed.replies.at(-1).text, /Saved \*FM-00001\*/);
  assert.match(store.agentMessages.at(-1).content[0].text, /FM-00001/);
  assert.equal(store.formulations.length, 1);
  assert.doesNotMatch(JSON.stringify(store.agentMessages), /Saving now/);
});

test('a fabricated receipt is absent from both chat and history', async t => {
  const { turn, store } = setup(t);
  const result = await turn('draft', fakeClient([textResponse('Saved as **FM-12345**.')]));
  assert.doesNotMatch(JSON.stringify([result.replies, store.agentMessages]), /12345/);
  assert.equal(store.formulations.length, 0);
});

test('shortcuts stay scoped, show only a summary and cannot be triggered by attachments', async t => {
  const { store, practitioner, turn } = setup(t);
  const other = store.seedFormulation(store.seedPractitioner().id, { notes: 'hidden' });
  store.seedFormulation(practitioner.id, { ...input, notes: 'private' });
  const client = fakeClient([textResponse('transcript')]);
  const recent = await turn('/recent', client);
  assert.deepEqual(recent.replies[0].choices, ['/view FM-00002']);
  const card = await turn('/view FM-00002', client);
  assert.match(card.replies[0].text, /bitter leaf/);
  assert.doesNotMatch(card.replies[0].text, /private/);
  const blocked = await turn('/view ' + other.short_code, client);
  assert.doesNotMatch(JSON.stringify(blocked), /hidden/);
  assert.equal(client.calls.length, 0);
  await turn('/feedback voice', client, { sourceMediaIds: ['media'] });
  assert.equal(client.calls.length, 1);
  assert.equal(store.eventsOfType('bot_quality')[0].payload.kind, 'turn');
});

test('reports are content-free and failures never produce a false acknowledgement', async t => {
  const { turn, store } = setup(t);
  await turn('/feedback voice', null, { channel: 'simulator' });
  await turn('/feedback plant private words');
  assert.equal(store.agentMessages.length, 0);
  assert.equal(store.events.length, 1);
  assert.equal(store.events[0].practitioner_id, null);
  assert.deepEqual(store.events[0].payload, { channel: 'simulator', kind: 'report', codes: ['voice'] });
  db.logEvent = async () => false;
  assert.match((await turn('/feedback reply')).replies[0].text, /couldn’t log/);
  db.logEvent = async () => { throw new Error('unavailable'); };
  assert.match((await turn('/feedback plant')).replies[0].text, /couldn’t log/);
});

test('weekly ranking separates channels, excludes stale or invalid events, queues only recurring signals', () => {
  const now = Date.now();
  function event(channel, days, code = 'voice') {
    return { created_at: new Date(now - days * 86400000).toISOString(),
      payload: { kind: 'report', channel, codes: [code, code] } };
  }
  const rows = [event('whatsapp', 1), event('simulator', 2), event('whatsapp', 7), event('whatsapp', 15),
    event('simulator', 0, '__proto__'), event('unknown', 0)];
  assert.deepEqual(quality.priorities(quality.summarize(rows, now)), []);
  const groups = quality.summarize([...rows, event('whatsapp', 3)], now);
  assert.deepEqual(groups[0].items[0].counts, [2, 1]);
  assert.deepEqual(groups[1].items[0].counts, [1, 0]);
  assert.deepEqual(quality.priorities(groups), ['58-uncertain-number']);
  const ids = loadCases().map(c => c.id);
  for (const [, , id] of Object.values(quality.issues)) assert.ok(ids.includes(id), id);
});

test('selected replay uses synthetic data and fails a repeated save across turns', async () => {
  const deps = { runAgent, installFakeDb, scoreCase };
  const greeting = fakeClient([textResponse('Please check your spelling.')]);
  const ok = await replay(['57-uncertain-name'], { ...deps, llm: { getClient: () => greeting } });
  assert.equal(ok[0].passed, true);
  const client = fakeClient([textResponse('Save?'), save(), save()]);
  const bad = await replay(['60-one-save'], { ...deps, llm: { getClient: () => client } });
  assert.equal(bad[0].passed, false);
});

test('WhatsApp buttons and authenticated simulator feed separate queues in the control room', async t => {
  const { store } = setup(t);
  const { processTurn } = require('../src/router');
  const sent = [];
  const transport = {
    sendTextMessage: async (_, text) => sent.push({ text }),
    sendButtonMessage: async (_, text, choices) => sent.push({ text, choices }),
  };
  const sender = '+2348000044444';
  store.seedPractitioner({ phone_number: sender });
  await processTurn(sender, [{ type: 'text', text: { body: '/feedback' } }], transport);
  assert.deepEqual(sent.at(-1).choices, ['/feedback plant', '/feedback voice', '/feedback reply']);
  for (let i = 0; i < 2; i++) {
    await processTurn(sender, [{ type: 'interactive', interactive: { button_reply: { title: '/feedback voice' } } }], transport);
  }
  const express = require('express');
  const app = express();
  const prior = process.env.ADMIN_ACCOUNTS;
  const password = 'fictional-test-value';
  process.env.ADMIN_ACCOUNTS = 'felix:OP-4C21:' + require('../src/utils/adminAccounts').hashPassword(password);
  t.after(() => {
    if (prior === undefined) delete process.env.ADMIN_ACCOUNTS;
    else process.env.ADMIN_ACCOUNTS = prior;
  });
  const headers = { Authorization: 'Basic ' + Buffer.from('felix:' + password).toString('base64'), 'Content-Type': 'application/json' };
  app.use('/simulator', require('../src/simulator'));
  app.use('/admin', require('../src/admin'));
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/simulator')).status, 401);
  const html = await (await fetch(base + '/simulator', { headers })).text();
  assert.match(html, /data-command="\/feedback"/);
  const response = await fetch(base + '/simulator/message', {
    headers, method: 'POST', body: JSON.stringify({ text: '/feedback plant' }),
  });
  assert.equal(response.status, 200);
  assert.match((await response.json()).replies.at(-1).text, /counted/);
  const review = await quality.review();
  assert.deepEqual(quality.priorities(review.groups), ['58-uncertain-number']);
  assert.deepEqual(review.groups[1].items[0].counts, [1, 0]);
  const page = await (await fetch(base + '/admin/', { headers })).text();
  assert.match(page, /Bot feedback/);
  assert.match(page, /Voice note reported/);
  assert.match(page, /Plant name reported/);
  assert.match(page, /Queued for testing/);
});

test('quality collection can be switched off without disabling the Vault', async t => {
  const { turn, store } = setup(t);
  const old = process.env.SANKO_BOT_QUALITY;
  process.env.SANKO_BOT_QUALITY = 'false';
  t.after(() => {
    if (old === undefined) delete process.env.SANKO_BOT_QUALITY;
    else process.env.SANKO_BOT_QUALITY = old;
  });
  assert.match((await turn('/feedback reply')).replies[0].text, /reports are off/);
  await turn('Hello', fakeClient([textResponse('Hello')]));
  assert.match((await turn('/recent')).replies[0].text, /no saved formulations/);
  assert.equal(store.eventsOfType('bot_quality').length, 0);
});
