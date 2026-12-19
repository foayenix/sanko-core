'use strict';

// This is a one-way lookup in the public research snapshot. Never accept a
// paste as evidence or contact a URL supplied by the browser.
function citation(text) {
  if (typeof text !== 'string' || text.length > 1600) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(data) || data.length !== 3 || data[0] !== 'Sanko Atlas 1') return null;
  const paper = require('../sanko-landing page/public/atlas/papers.json').find(p => p.doi === data[1]);
  const entry = paper?.entries.find(row => JSON.stringify(row) === JSON.stringify(data[2]));
  if (!entry) return null;
  const [botanical, table, local_name = '', language = '', voucher] = entry;
  const source = [paper.credit, paper.year, paper.title, 'doi.org/' + paper.doi, 'Table ' + table,
    voucher, paper.country, local_name, language, botanical, paper.licence].filter(Boolean).join(' · ');
  return { local_name: local_name || '', botanical, language: language || '', region: paper.country,
    source, atlas: JSON.stringify(data) };
}
function context({local_name,language,region}) {
  return { local_name, language, region };
}
module.exports = { citation, context };
