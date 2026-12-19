'use strict';

// Discovery stays separate from the resolver, the agent and verified studies.
// Only read published survey rows and the open bibliographic finding aid.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const base = path.join(__dirname, '../sanko-landing page/public/atlas');
const output = path.join(base, 'catalogue.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const plants = file => read(path.join(__dirname, '../data/plants', file + '.json'));
const distinct = values => [...new Set(values)].sort();
const binomial = /^[A-Z][a-z]+ [a-z]+(?:-[a-z]+)*$/;
const keys = ['country','credit','doi','entries','kind','licence','title','url','year'];
const hosts = ['pmc.ncbi.nlm.nih.gov', 'academicjournals.org', 'www.tjnpr.org', 'www.scirj.org'];

function validate(papers) {
  const ids = new Set();
  for (const paper of papers) {
    assert.deepEqual(Object.keys(paper).sort(), keys);
    const url = new URL(paper.url);
    assert.ok(url.protocol === 'https:' && hosts.includes(url.hostname) && !url.search && !url.username && !url.password);
    assert.match(paper.doi, /^10\.\d{4,9}\/[a-zA-Z0-9./-]+$/);
    assert.ok(!ids.has(paper.doi.toLowerCase()), 'Duplicate DOI');
    ids.add(paper.doi.toLowerCase());
    assert.match(paper.licence, /^CC BY( [24]\.0)?$/);
    assert.ok(Number.isInteger(paper.year) && paper.year >= 1800);
    for (const key of ['country','credit','title','kind']) assert.ok(paper[key].length && paper[key].length < 280);
    const rows = new Set();
    assert.ok(paper.entries.length);
    for (const row of paper.entries) {
      const [name, table, label, lang, voucher] = row;
      assert.ok(Array.isArray(row) && row.length >= 2 && row.length <= 5 && !rows.has(JSON.stringify(row)));
      rows.add(JSON.stringify(row));
      assert.match(name, binomial);
      assert.doesNotMatch(name, / (sp|spp|aff|cf|species)$/);
      assert.ok(Number.isInteger(table) && table > 0);
      if (label) assert.match(label, /^[\p{L}\p{M}’' -]{1,42}$/u);
      if (lang) {
        assert.ok(label);
        assert.match(lang, /^[\p{L} -]{1,24}$/u);
      }
      if (voucher) {
        assert.match(voucher, /^[a-zA-Z0-9 ./-]{1,30}$/);
        assert.match(voucher, /\d/);
      }
    }
  }
}

// One inserted, missing or different character is a review flag, never a synonym.
function close(a, b) {
  if (a.length > b.length) return close(b, a);
  if (b.length - a.length > 1 || a === b) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1);
}

function catalogue(papers) {
  const sources = new Set(plants('sources').filter(s =>
    s.ingestion_status === 'included' && s.publication_status === 'active').map(s => s.id));
  const names = plants('vernacular_names').filter(r => sources.has(r.source_id) &&
    r.verification_status === 'taxonomy_checked' && r.export_eligible && r.accepted_botanical);
  const accepted = distinct(names.map(r => r.accepted_botanical));
  const report = plants('resolver_build_report');
  assert.equal(accepted.length, report.taxa_published);
  assert.equal(distinct(names.map(r => r.normalized_name)).length, report.unique_names_published);
  // A string match is only a way to find the corresponding catalogue page.
  // Never infer that a specimen is identified, or merge two research spellings.
  const taxa = Object.fromEntries(accepted.map(t => [t, distinct(names.filter(r =>
    r.accepted_botanical === t).map(r => r.local_name))]));
  const aliases = {};
  for (const row of names) {
    const name = row.botanical_as_published?.match(/^[A-Z][a-z]+ [a-z]+(?:-[a-z]+)*\b/)?.[0];
    if (name && !Object.hasOwn(taxa, name)) {
      aliases[name] = distinct([...(aliases[name] || []), row.accepted_botanical]);
    }
  }
  const similar = {};
  const spellings = distinct(papers.flatMap(p => p.entries.map(e => e[0])));
  for (const n of spellings) {
    if (taxa[n] || aliases[n]) continue;
    const matches = accepted.filter(t => close(n, t));
    if (matches.length) similar[n] = matches;
  }
  return { taxa, aliases, similar, names: report.unique_names_published };
}

function report(papers, { taxa, aliases, similar }) {
  const rows = papers.flatMap(p => p.entries);
  const names = distinct(rows.map(r => r[0]));
  const unmatched = names.filter(n => !taxa[n] && !aliases[n]);
  return {
    papers: papers.length,
    countries: distinct(papers.map(p => p.country)).length,
    rows: rows.length, spellings: names.length,
    identical: names.filter(n => taxa[n]).length,
    otherPublished: names.filter(n => aliases[n]).length,
    unmatched: unmatched.length, oneEditFromCatalogue: Object.keys(similar).length,
    nigeriaUnmatched: unmatched.filter(n => papers.some(p =>
      p.country === 'Nigeria' && p.entries.some(e => e[0] === n))).length,
    withSpecimenCode: distinct(rows.filter(r => r[4]).map(r => r[0])).length,
    withLocalLabel: distinct(rows.filter(r => r[2]).map(r => r[0])).length,
    nigeria: distinct(papers.filter(p => p.country === 'Nigeria').flatMap(p => p.entries.map(r => r[0]))).length,
  };
}

function main() {
  const papers = read(path.join(base, 'papers.json'));
  validate(papers);
  const index = catalogue(papers);
  const data = JSON.stringify(index) + '\n';
  if (process.argv.includes('--write')) fs.writeFileSync(output, data);
  else assert.ok(fs.readFileSync(output, 'utf8') === data, 'Run npm run atlas:build');
  console.log(report(papers, index));
}

if (require.main === module) main();
module.exports = { catalogue, report, validate, base };
