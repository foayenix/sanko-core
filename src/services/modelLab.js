'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { env } = require('../utils/env');
const policy = require('./localPolicy');
const { routes } = require('./speechRoutes');

const directory = path.join(__dirname, '../../models/local');
const activeFile = path.join(directory, 'active.json');
const speechFile = path.join(directory, 'speech.json');
function read(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

function validateModel(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9._:/-]{0,120}$/i.test(id) || /cloud/i.test(id))
    throw new Error('Invalid local Ollama model name');
  return id;
}

// Only the production entry points load the approved override. The evaluation
// runner must remain free to load and measure a different candidate.
function configure() {
  routes();
  if (policy.strict()) {
    const state = read(activeFile);
    if (state) process.env.OLLAMA_MODEL = validateModel(state.active);
  }
  policy.check();
}

function modelState() {
  const saved = policy.strict() ? read(activeFile) : null;
  return {
    active: validateModel(saved ? saved.active : env('OLLAMA_MODEL', 'qwen2.5:32b-instruct-q4_K_M')),
    previous: saved?.previous ? validateModel(saved.previous) : null,
  };
}

function status() {
  const speech = read(speechFile);
  return {
    localOnly: policy.strict(),
    handover: require('../utils/env').envBool('SANKO_HANDOVER'),
    next: policy.strict() ? modelState().active : null,
    previous: policy.strict() ? modelState().previous : null,
    routes: Object.entries(routes()).map(([key, r]) => key + ' → ' + r.model),
    speech: speech?.results ?? [],
    measuredAt: speech?.measuredAt,
  };
}
module.exports = { configure, status, modelState, validateModel, write, activeFile, speechFile };
