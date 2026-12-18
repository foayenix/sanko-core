'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { validate, base, catalogue, report } = require('../scripts/atlas-research');
const papers = require(path.join(base, 'papers.json'));
const index = require(path.join(base, 'catalogue.json'));

test('public research names reproduce from public survey data and carry traceable citations', () => {
  validate(papers);
  assert.deepEqual(catalogue(papers), index);
  const stats = report(papers, index);
  assert.equal(stats.identical + stats.otherPublished + stats.unmatched, stats.spellings);
  assert.ok(stats.spellings >= 1300 && stats.papers >= 30 && stats.countries >= 11);
  assert.ok(index.taxa['Ocimum gratissimum'].includes('Efirin'));
  assert.ok(index.taxa['Ocimum basilicum'].includes('Efirin'));
  assert.ok(index.similar['Occimum gratissimum'].includes('Ocimum gratissimum'));
  assert.equal(index.taxa['Occimum gratissimum'], undefined);
});

test('reject duplicate papers, untraceable entries, unexpected fields and genus-only determinations', () => {
  const paper = papers[0];
  assert.throws(() => validate([paper, paper]));
  for (const change of [{ url: 'https://example.com' }, { notes: 'private' }, { entries: [['Ficus sp', 2]] },
    { entries: [['Ficus sur', 0]] }, { entries: [['Ficus sur', 1, '', 'Yoruba']] }]) {
    assert.throws(() => validate([{ ...paper, ...change }]));
  }
});
