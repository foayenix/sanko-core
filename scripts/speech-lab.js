#!/usr/bin/env node
'use strict';

// No database calls, raw recordings, filenames or transcripts in the report.
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const speech = require('../src/services/whisper');
const lab = require('../src/services/modelLab');
const { routes } = require('../src/services/speechRoutes');
const policy = require('../src/services/localPolicy');
const { env } = require('../src/utils/env');

function words(text) {
  return text.normalize('NFC').toLowerCase().match(/\p{N}+(?:[.,]\p{N}+)*|[\p{L}\p{M}]+/gu) || [];
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const token of a) {
    const row = [prev[0] + 1];
    for (let j = 0; j < b.length; j++) {
      row.push(Math.min(row[j] + 1, prev[j + 1] + 1, prev[j] + Number(token !== b[j])));
    }
    prev = row;
  }
  return prev[b.length];
}

function score(reference, prediction, terms) {
  const expected = words(reference);
  const actual = words(prediction);
  const contains = (tokens, term) => (' ' + tokens.join(' ') + ' ').includes(' ' + words(term).join(' ') + ' ');
  if (!expected.length || terms.some(term => !words(term).length || !contains(expected, term)))
    throw new Error('Invalid speech reference or critical term');
  const numbers = tokens => tokens.filter(token => /^\p{N}/u.test(token)).join(' ');
  return {
    numberMismatches: Number(numbers(expected) !== numbers(actual)),
    words: expected.length, errors: distance(expected, actual),
    terms: terms.length, missed: terms.filter(term => !contains(actual, term)).length,
  };
}

async function benchmark(cases, engines, load) {
  const results = [];
  for (const [model, transcribe] of engines) {
    const groups = new Map();
    for (const item of cases) {
      const wav = await load(item);
      const start = Date.now();
      const result = await transcribe(wav);
      const ms = Date.now() - start;
      const metrics = score(item.reference, result.text, item.terms);
      const row = groups.get(item.language) || {
        model, language: item.language, clips: 0, numberMismatches: 0, words: 0, errors: 0, terms: 0, missed: 0, ms: 0,
      };
      for (const key of Object.keys(metrics)) row[key] += metrics[key];
      row.clips++;
      row.ms += ms;
      groups.set(item.language, row);
    }
    for (const row of groups.values()) results.push({
      ...row, wer: Number((row.errors / row.words).toFixed(4)), meanMs: Math.round(row.ms / row.clips),
    });
  }
  return results;
}

async function main(file) {
  if (!file) throw new Error('Pass the path to a local speech benchmark manifest');
  const { cases, candidates } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(cases) || !cases.length || !Array.isArray(candidates) || !candidates.length)
    throw new Error('Include approved cases and at least one local candidate');
  const root = fs.realpathSync(path.dirname(file));
  for (const item of cases) {
    if (item.approved !== true || !['en','yo','ig','ha','pcm','mixed'].includes(item.language) ||
        !Array.isArray(item.terms) || !item.terms.length) throw new Error('Every clip needs review, a language and critical terms');
    score(item.reference, '', item.terms);
    item.source = fs.realpathSync(path.resolve(root, item.file));
    if (!item.source.startsWith(root + path.sep) || !fs.statSync(item.source).isFile())
      throw new Error('Use only audio files inside the benchmark folder');
  }
  const cli = env('WHISPER_BACKEND', 'cli').toLowerCase() === 'cli';
  if (!cli) policy.requireLocal(env('WHISPER_BASE_URL','http://127.0.0.1:8080/v1'), 'Whisper benchmark');
  // Force local transport even when the serving application allows remote calls.
  process.env.SANKO_LOCAL_ONLY = 'true';
  const baseline = cli ? speech.transcribeViaCli : speech.transcribeViaHttp;
  const engines = [[cli ? env('WHISPER_CLI_MODEL', 'medium') : env('WHISPER_MODEL', 'whisper-1'),
    wav => baseline(wav, 'audio/wav', { normalized: true })]];
  for (const candidate of candidates) {
    const route = routes(JSON.stringify({ default: candidate })).default;
    if (engines.some(([name]) => name === route.model)) throw new Error('Use distinct model names');
    engines.push([route.model, wav => speech.transcribeViaHttp(wav, 'audio/wav', { route, normalized: true })]);
  }
  const results = await benchmark(cases, engines, item => speech.transcodeToWav(fs.readFileSync(item.source)));
  lab.write(lab.speechFile, { measuredAt: new Date().toISOString(), results });
  console.table(results);
}
if (require.main === module) main(process.argv[2]).catch(() => {
  console.error('Speech comparison failed. Check the manifest, approval flags, files, ffmpeg and local engines. No new scorecard written.');
  process.exitCode = 1;
});
module.exports = { words, distance, score, benchmark };
