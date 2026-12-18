'use strict';

require('dotenv').config({ quiet: true });
const quality = require('../src/agent/quality');
const { env } = require('../src/utils/env');
const policy = require('../src/services/localPolicy');
const { loadCases, runCase } = require('../evals/run');

// Keep targeted results separate from the full model-promotion suite.
// Select only built-in synthetic scenarios, never load a conversation.
async function replay(ids, dependencies) {
  const cases = loadCases();
  const results = [];
  for (const id of ids) {
    const scenario = cases.find(c => c.id === id);
    if (!scenario) throw new Error('Missing scenario ' + id);
    const result = await runCase(scenario, dependencies);
    const passed = !result.error && !result.qualitySignals.length && result.stopped === 'end_turn' && result.score >= 0.8 &&
      result.checks.tools.passed && result.checks.hallucination?.clean !== false &&
      result.checks.choices?.passed !== false;
    results.push({ id, passed: Boolean(passed) });
  }
  return results;
}

async function cycle(run) {
  const report = await quality.review();
  if (report.truncated) console.warn('Partial window. Counts are lower bounds.');
  for (const group of report.groups) {
    console.log(group.channel, 'model turns in the last seven days', group.turns[0]);
    for (const item of group.items) console.log(item.label, item.counts[0], 'previous', item.counts[1], item.action);
  }
  const ids = quality.priorities(report.groups);
  if (!ids.length) return console.log('No repeated issues in the current window.');
  console.log('Selected cases', ids.join(', '));
  if (!run) return;
  if (!report.enabled) throw new Error('Bot quality collection is disabled.');
  if (env('LLM_PROVIDER', 'ollama').toLowerCase() !== 'ollama') throw new Error('Replay requires Ollama.');
  process.env.SANKO_LOCAL_ONLY = 'true';
  const llm = require('../src/services/llm');
  await policy.inspectModel(env('OLLAMA_BASE_URL', 'http://127.0.0.1:11434'), llm.modelName());
  const results = await replay(ids, {
    llm, installFakeDb: require('../tests/helpers/fakeDb').installFakeDb,
    runAgent: require('../src/agent').runAgent, scoreCase: require('../evals/score').scoreCase,
  });
  for (const r of results) console.log(r.passed ? 'PASS' : 'FAIL', llm.modelName(), r.id);
  if (results.some(r => !r.passed)) throw new Error('One or more selected scenarios failed.');
}

if (require.main === module) {
  const watch = process.argv.includes('--watch');
  async function tick() {
    try {
      await cycle(process.argv.includes('--run'));
    } catch (error) {
      console.error('Bot review failed.', error.message);
      if (!watch) process.exitCode = 1;
    }
    if (watch) setTimeout(tick, 24 * 60 * 60 * 1000);
  }
  tick();
}
module.exports = { replay, cycle };
