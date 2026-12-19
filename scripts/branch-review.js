#!/usr/bin/env node
'use strict';
// Inspect the last fetched refs, without fetching, changing or deleting any of them.
const { execFileSync } = require('node:child_process');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const main = git('rev-parse', '--verify', 'refs/remotes/origin/main');
const refs = git('for-each-ref', '--format=%(objectname) %(refname:strip=3)', 'refs/remotes/origin');
console.log('Fetched origin/main ' + main);
console.log('AHEAD\tBEHIND\tCOMMIT\t\tSTATUS\t\tBRANCH');
for (const entry of refs.split('\n')) {
  const [sha, branch] = entry.split(' ');
  if (!branch || ['main', 'HEAD'].includes(branch)) continue;
  const [ahead, behind] = git('rev-list', '--left-right', '--count', sha + '...' + main).split(/\s+/).map(Number);
  const status = ahead === 0 ? 'in main' : behind === 0 ? 'ahead' : 'diverged';
  console.log([ahead, behind, sha.slice(0, 12), status, '', branch].join('\t'));
}
console.log('Inspect active PRs and deployments before retiring any branch. Squashes need separate review.');
