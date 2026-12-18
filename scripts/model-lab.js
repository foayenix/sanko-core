#!/usr/bin/env node
'use strict';

require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const axios = require('axios');
const lab = require('../src/services/modelLab');
const policy = require('../src/services/localPolicy');
const { env } = require('../src/utils/env');
const { latestResultFor, evaluateGate, MIN_REVIEWED_CASES } = require('./promote-model');

function compare(candidate, incumbent) {
  const gate = evaluateGate({ candidate, incumbent });
  if (!gate.passed) throw new Error(gate.checks.filter(c => !c.passed).map(c => c.name).join(', '));
  const a = candidate.result;
  const b = incumbent?.result;
  for (const result of [a, b]) {
    const set = result?.case_set;
    if (!Array.isArray(result?.results) || !set ||
        result.results.some(r => !Number.isFinite(r.score) || r.score < 0 || r.score > 1 || r.error))
      throw new Error('Missing evaluation rows');
    const ids = result.results.map(row => row.id).sort();
    const computed = require('../evals/score').summarise(result.results);
    if (computed.mean_score !== result.summary.mean_score || computed.hallucinated !== result.summary.hallucinated)
      throw new Error('Inconsistent scorecard');
    if (!/^[0-9a-f]{16}$/.test(set?.digest || '') ||
        new Set(ids).size !== set.case_count || ids.some(id => !id) ||
        JSON.stringify(ids) !== JSON.stringify(set.case_ids) || result.provider !== 'ollama' || !set.reviewed_only ||
        !Number.isInteger(set.case_count) || set.case_count < MIN_REVIEWED_CASES ||
        set.practitioner_reviewed !== set.case_count || result.results?.length !== set.case_count ||
        result.summary?.cases !== set.case_count || result.summary.errored !== 0 ||
        !Number.isFinite(result.summary.mean_score) || result.summary.mean_score < 0 || result.summary.mean_score > 1) throw new Error('Need two complete reviewed Ollama scorecards');
  }
  if (a.case_set.digest !== b.case_set.digest || a.agent_tools !== b.agent_tools ||
      a.agent_tools !== (process.env.AGENT_TOOLS ?? 'full'))
    throw new Error('Case content or tool profile differs');
  return a.case_set.digest;
}

async function installed(model) {
  const base = env('OLLAMA_BASE_URL', 'http://127.0.0.1:11434');
  if (!(await policy.inspectModel(base, model)).includes('tools'))
    throw new Error('Require an installed local model with tools support');
}

async function main([command = 'status', name, operator]) {
  if (command === 'status') {
    lab.configure();
    console.log(JSON.stringify({ ...lab.status(), ...lab.modelState() }, null, 2));
    return;
  }
  if (!policy.strict()) throw new Error('Profile changes require SANKO_LOCAL_ONLY=true');
  lab.configure();
  const state = lab.modelState();
  if (command === 'check') {
    await installed(state.active);
    console.log('Local configuration and Ollama tools check passed. Use npm run doctor for other services.');
    return;
  }
  if (!['promote', 'rollback'].includes(command) || !/^[A-Z]{2,4}-[A-Z0-9]{4,8}$/.test(operator || ''))
    throw new Error('Usage: npm run model:lab -- promote|rollback MODEL OP-4C21');
  const next = lab.validateModel(name);
  if (next === state.active) throw new Error('Model already selected');
  if (command === 'rollback' && next !== state.previous) throw new Error('Rollback target must match previous model');
  const digest = command === 'promote' ? compare(latestResultFor(next), latestResultFor(state.active)) : null;
  if (digest) {
    const { loadCases, fingerprintCases } = require('../evals/run');
    const current = fingerprintCases(loadCases(null, { reviewedOnly: true }));
    if (current.digest !== digest) throw new Error('Reviewed cases changed. Run a fresh comparison.');
  }
  await installed(next);
  fs.mkdirSync(require('node:path').dirname(lab.activeFile), { recursive: true, mode: 0o700 });
  const lock = lab.activeFile + '.lock';
  const fd = fs.openSync(lock, 'wx', 0o600);
  try {
    if (lab.modelState().active !== state.active) throw new Error('Model changed during review. Check status.');
    lab.write(lab.activeFile, {
      active: next, previous: command === 'promote' ? state.active : null,
      command, operator, digest, changedAt: new Date().toISOString(),
    });
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
  console.log('Selected ' + next + ' for the next start. Restart the app and any WhatsApp worker.');
}

if (require.main === module) main(process.argv.slice(2)).catch(err => {
  console.error(axios.isAxiosError(err) ? 'Local Ollama check failed' : err.message);
  process.exitCode = 1;
});
module.exports = { compare, installed };
