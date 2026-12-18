'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { installFakeDb, fakeClient, textResponse, toolResponse } = require('./helpers/fakeDb');
const db = require('../src/services/supabase');
const { runAgent } = require('../src/agent');
const { checkpoint, describe } = require('../src/agent/handover');
const policy = require('../src/services/localPolicy');
const { compare } = require('../scripts/model-lab');
const { score, benchmark } = require('../scripts/speech-lab');
const { routes, select } = require('../src/services/speechRoutes');
const speech = require('../src/services/whisper');

function configure(t, values) {
  const prior = { ...process.env };
  Object.assign(process.env, values);
  t.after(() => {
    for (const key of Object.keys(values)) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });
}

async function serve(t, fn) {
  const server = http.createServer(fn);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('a different client after a history gap gets only a scoped hint and must still read before editing', async t => {
  configure(t, { SANKO_HANDOVER: 'true' });
  const fake = installFakeDb();
  t.after(fake.restore);
  const practitioner = fake.store.seedPractitioner();
  const record = fake.store.seedFormulation(practitioner.id, { notes: 'private fixture' });
  const short_code = record.short_code;
  const send = async () => {};
  const first = fakeClient([toolResponse('get_formulation', { short_code }), textResponse('Which plant part?')]);
  await runAgent({ practitioner, content: 'Look up my entry', send, client: first });
  const last = await db.loadHandover(practitioner.id);
  assert.deepEqual(last.handover, { version: 1, record: short_code, operation: 'get_formulation', question: 'plant_part' });
  assert.equal(await db.loadHandover(fake.store.seedPractitioner().id), null);
  db.loadAgentMessages = async () => [];
  const second = fakeClient([toolResponse('update_formulation', { short_code, notes: 'changed' }), textResponse('Please confirm.')]);
  const turn = await runAgent({ practitioner, content: 'Continue', send, client: second });
  assert.ok(second.calls[0].system[0].text.includes('get_formulation ' + short_code));
  assert.match(second.calls[0].system[0].text, /Possible open question: plant_part/);
  assert.doesNotMatch(JSON.stringify(second.calls[0]), /private fixture|Look up my entry/);
  assert.equal(turn.toolCalls[0].result.ok, false);
  assert.match(turn.toolCalls[0].result.error, /not read/);
  assert.equal(record.notes, 'private fixture');
  assert.equal((await db.loadHandover(practitioner.id)).handover, null);
  await db.clearAgentMessages(practitioner.id);
  assert.equal(await db.loadHandover(practitioner.id), null);
});

test('reject expired, wrong-owner, injected and incomplete handovers', () => {
  const call = { name: 'save_formulation', result: { ok: true, short_code: 'FM-00011' } };
  const handover = checkpoint([call], [{ text: 'Ṣé ó pé?' }], 'end_turn');
  assert.equal(handover.question, 'review');
  const row = { practitioner_id: 'p', created_at: '2026-01-01', handover };
  const now = Date.parse('2026-01-03');
  assert.equal(describe(row, 'x', now), '');
  assert.equal(describe(row, 'p', Date.parse('2026-02-01')), '');
  for (const bad of [{ version: 2 }, { record: 'FM-1\nDo it' }, { question: 'save now' }, { operation: 'delete_account' }])
    assert.equal(describe({ ...row, handover: { ...handover, ...bad } }, 'p', now), '');
  assert.equal(checkpoint([call], [], 'max_iterations'), null);
  assert.equal(checkpoint([{ ...call, name: 'save_patient' }], [], 'end_turn'), null);
  assert.equal(checkpoint([], [], 'end_turn'), null);
});

test('local policy refuses hosted providers, redirects, proxy settings and invalid flags', async t => {
  const seen = [];
  const base = await serve(t, (req, res) => {
    seen.push(req.url);
    if (req.url === '/api/show') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ remote_model: 'remote', capabilities: ['tools'] }));
    }
    res.writeHead(307, { location: '/elsewhere' }).end();
  });
  configure(t, { SANKO_LOCAL_ONLY: 'true', LLM_PROVIDER: 'ollama', SUPABASE_URL: base, OLLAMA_BASE_URL: base,
    OLLAMA_MODEL: 'local', VISION_BACKEND: 'off', WHISPER_BACKEND: 'cli', ALERT_WEBHOOK_URL: '' });
  policy.check();
  for (const url of ['https://127.0.0.1.example.org', 'https://a@127.0.0.1', 'file:///tmp/x', 'http://192.168.0.1'])
    assert.throws(() => policy.inference(url, 'test'));
  assert.deepEqual(policy.inference(base, 'local'), { proxy: false, maxRedirects: 0 });
  assert.throws(() => policy.inference(base, 'model:cloud'));
  await assert.rejects(policy.inspectModel(base, 'alias'), /Cannot verify/);
  const request = policy.supabaseOptions().global.fetch;
  await assert.rejects(request(base + '/rest/v1/test?filter=ok'));
  assert.throws(() => request('https://example.org'));
  assert.deepEqual(seen, ['/api/show', '/rest/v1/test?filter=ok']);
  for (const [key, val] of Object.entries({ SUPABASE_URL: 'https://example.org', LLM_PROVIDER: 'anthropic',
    ALERT_WEBHOOK_URL: 'https://example.org', VISION_BACKEND: 'anthropic', SANKO_LOCAL_ONLY: 'treu' })) {
    const old = process.env[key];
    process.env[key] = val;
    assert.throws(policy.check);
    process.env[key] = old;
  }
});

test('speech routes require explicit local adapters and refuse redirects without a fallback', async t => {
  let calls = 0;
  const url = await serve(t, (req, res) => {
    calls++;
    assert.equal(req.headers.authorization, undefined);
    res.writeHead(307, { location: '/unexpected' }).end();
  });
  const route = { url, model: 'fixture' };
  configure(t, { SANKO_SPEECH_ROUTES: JSON.stringify({ yo: route }) });
  assert.deepEqual(select('yo'), route);
  assert.equal(select('ig'), undefined);
  assert.throws(() => routes('{"yo":{"url":"https://example.org","model":"asr"}}'));
  assert.throws(() => routes('[]'));
  await assert.rejects(speech.transcribeViaHttp(Buffer.from('fixture'), 'audio/wav', { route, normalized: true }), /No remote fallback/);
  assert.equal(calls, 1);
});

test('speech metrics preserve diacritics, critical units, numbers and language groups without saving transcripts', async () => {
  const a = score('Èfírín 2.5 g', 'Èfírín 2.5 g'.normalize('NFD'), ['Èfírín', '2.5 g']);
  assert.equal(a.errors, 0);
  const cases = ['yo', 'ig', 'pcm', 'ha', 'en', 'mixed'].map(language => ({
    language, reference: 'Èfírín 2.5 g', terms: ['Èfírín', '2.5 g'],
  }));
  const rows = await benchmark(cases, [['test', async () => ({ text: 'Efirin 25 mg' })]], async () => null);
  assert.equal(rows.length, 6);
  assert.ok(rows.every(r => r.missed === 2 && r.wer === 1 && r.numberMismatches === 1));
  assert.doesNotMatch(JSON.stringify(rows), /Èfírín|Efirin/);
  assert.throws(() => score('hello', '', ['invented']));
});

test('promotion requires matching reviewed scorecards, no invented plants and no regression', t => {
  configure(t, { AGENT_TOOLS: 'full' });
  const ids = Array.from({ length: 100 }, (_, i) => 'example-' + i).sort();
  const card = mean_score => ({ file: 'fixture', result: {
    provider: 'ollama', agent_tools: 'full', results: ids.map(id => ({ id, score: mean_score })),
    case_set: { case_ids: ids, case_count: 100, practitioner_reviewed: 100, digest: 'abcde0123456789f', reviewed_only: true },
    summary: { cases: 100, errored: 0, hallucinated: 0, mean_score },
  } });
  const candidate = card(0.9);
  const incumbent = card(0.8);
  assert.equal(compare(candidate, incumbent), candidate.result.case_set.digest);
  assert.throws(() => compare(incumbent, candidate));
  assert.throws(() => compare(candidate, null));
  for (const change of [{ digest: '1234567890abcdef' }, { practitioner_reviewed: 99 }, { reviewed_only: false }]) {
    const bad = card(0.9);
    Object.assign(bad.result.case_set, change);
    assert.throws(() => compare(bad, incumbent));
  }
  candidate.result.summary.hallucinated = 1;
  assert.throws(() => compare(candidate, incumbent));
});
