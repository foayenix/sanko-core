'use strict';

const el = id => document.getElementById(id);
const unique = values => [...new Set(values.filter(Boolean))].sort();
const fmt = n => n.toLocaleString('en-GB');
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const botanical = name => '/plants/botanical/' + fold(name).replaceAll(' ', '-') + '/';

function node(tag, value, cls) {
  const part = document.createElement(tag);
  if (value) part.textContent = value;
  if (cls) part.className = cls;
  return part;
}
function link(title, url) {
  const a = node('a', title);
  a.href = url;
  return a;
}
async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Unavailable');
  return r.json();
}

function start([papers, { taxa, aliases, names, similar }]) {
  const byName = new Map();
  function exportRows(hits) {
    const headings = ['Botanical spelling','Country','Table','Local label','Language as printed','Specimen or accession code',
      'Catalogue spelling comparison','Paper','Credit','Year','DOI','Source','Licence','Review status'];
    const values = hits.map(({name,p,table,label,language,code,status}) =>
      [name,p.country,table,label,language,code,status,p.title,p.credit,p.year,p.doi,p.url,p.licence,'Unverified discovery lead']);
    const quote = value => {
      const raw = String(value ?? '');
      const safe = /^[=+@-]/.test(raw.trimStart()) ? "'" + raw : raw;
      return '"' + safe.replaceAll('"','""') + '"';
    };
    const csv = [headings,...values].map(line => line.map(quote).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF',csv], {type:'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const anchor = link('Export',url);
    anchor.download = 'Sanko-Atlas-research.csv';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const countries = unique(papers.map(p => p.country));
  const rows = papers.flatMap(p => p.entries.map(([name,table,label,language,code]) => {
    const status = taxa[name] ? 'identical' : aliases[name] ? 'alias' : similar[name] ? 'similar' : 'unmatched';
    const item = { name, table, label, language, code, p, status,
      text: fold([name,label,code,p.credit,p.title,p.doi,p.country,p.year,language,...(taxa[name] || [])].join(' ')) };
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(item);
    return item;
  }));
  const catalogue = Object.keys(taxa).map(name => ({ name, text: fold([name,...taxa[name]].join(' ')) }));
  const missing = [...byName.values()].filter(([r]) => ['unmatched','similar'].includes(r.status)).length;
  el('research').querySelector('span').textContent = fmt(byName.size);
  el('catalogue').querySelector('span').textContent = fmt(catalogue.length);
  const option = (id, value, label = value) => {
    const o = node('option',label);
    o.value = value;
    el(id).append(o);
  };
  for (const country of countries) option('country',country);
  for (const lang of unique(rows.map(r => r.language))) option('language',lang);
  option('language','und','Language unassigned');
  const leads = unique(rows.filter(r => r.p.country === 'Nigeria' && r.code &&
    ['unmatched','similar'].includes(r.status)).map(r => r.name));
  el('shortlist').textContent = leads.length + ' Nigerian leads with codes';
  const credit = p => p.credit + ' · ' + p.year;
  for (const p of [...papers].sort((a,b) => a.country.localeCompare(b.country) || a.credit.localeCompare(b.credit))) {
    const item = node('details');
    item.append(node('summary', p.country + ' · ' + credit(p) + ' · ' + p.kind), node('p',p.title));
    item.append(link('Read paper ↗',p.url),' · ', link('DOI', 'https://doi.org/' + p.doi),' · ',
      link(p.licence,p.licence === 'CC BY' ? p.url : 'https://creativecommons.org/licenses/by/' + p.licence.split(' ')[2] + '/'));
    const button = node('button','Browse these names');
    button.onclick = () => {
      setMode(true);
      el('query').value = p.doi;
      render();
      el('query').focus();
      el('explore').scrollIntoView();
    };
    item.append(button);
    el('bibliography').append(item);
  }
  let research = true;
  let limit = 16;
  const query = el('query');
  const filters = ['country','language','status'];
  function toggleFilters(show) {
    el('filters').hidden = !show;
    el('options').setAttribute('aria-expanded', String(show));
    el('options').textContent = show ? 'Close filters −' : 'Filter names +';
  }
  function reset() {
    if (location.hash === '#nigeria') history.replaceState(null, '', location.pathname);
    toggleFilters(false);
    query.value = '';
    filters.forEach(id => { el(id).value = ''; });
    el('voucher').checked = false;
  }
  function setMode(active) {
    research = active;
    reset();
    el('research').setAttribute('aria-pressed',String(active));
    el('catalogue').setAttribute('aria-pressed',String(!active));
    el('context').textContent = active
      ? fmt(byName.size) + ' botanical spellings from ' + papers.length + ' papers across ' + countries.length +
        ' countries. ' + fmt(missing) + ' have no exact catalogue match. These leads await review and may include synonyms or errors.'
      : fmt(names) + ' local names across ' + fmt(catalogue.length) + ' accepted botanical names. Open a record for its published sources and any conflicting matches.';
    el('actions').hidden = !active;
    query.placeholder = active ? 'Name, DOI or code' : 'Local or scientific name';
    el('sourceLink').href = active ? '#sources' : '/plants/sources/';
    el('sourceLink').textContent = active ? 'All papers ↓' : 'Catalogue sources →';
    el('examples').firstElementChild.textContent = active ? 'Faru' : 'Ewuro';
  }
  function paperRow({p,name,table,label,language,code}) {
    const line = node('div',null,'citation');
    line.append(node('strong', p.country + ' · ' + credit(p)),node('span','Table ' + table + (code ? ' · ' + code : '')));
    if (label) line.append(node('p',label + ' · ' + (language || 'Language unassigned')));
    line.append(link(p.title + ' ↗',p.url));
    const copy = node('button','Copy Atlas citation');
    const entry = p.entries.find(([n,t,l,g,c]) => n===name && t===table && l===label && g===language && c===code);
    const citation = JSON.stringify(['Sanko Atlas 1',p.doi,entry]);
    const feedback = node('small');
    feedback.setAttribute('role','status');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(citation);
        feedback.textContent = 'Copied · unverified research lead';
      } catch {
        const field = node('textarea');
        field.readOnly = true;
        field.value = citation;
        field.setAttribute('aria-label','Atlas citation for manual copying');
        feedback.replaceChildren(field);
        field.select();
      }
    };
    line.append(copy, feedback);
    return line;
  }
  function researchItem(name, hits) {
    const d = node('details');
    const head = node('summary');
    const labels = unique(hits.map(r => r.label));
    const places = unique(hits.map(r => r.p.country));
    const small = [labels.slice(0,3).join(' / '), places.join(' · ')].filter(Boolean).join('  ·  ');
    const title = node('span');
    title.append(node('i',name),node('small',small));
    const count = new Set(hits.map(r => r.p.doi)).size;
    head.append(title,node('span',count + (count === 1 ? ' paper' : ' papers'),'badge'));
    d.append(head);
    if (taxa[name]) {
      const match = node('p',null,'match');
      match.append(link('Same spelling in the catalogue →',botanical(name)), ' · ' + taxa[name].join(', '));
      d.append(match);
    } else if (aliases[name] || similar[name]) {
      const related = node('p',aliases[name] ? 'Published under this spelling in the catalogue. ' : 'One letter apart. Compare before drawing a conclusion. ','match');
      for (const t of aliases[name] || similar[name]) related.append(link(t + ' →',botanical(t)), ' ');
      d.append(related);
    } else d.append(node('p','No exact catalogue match. Taxonomy review pending.','match'));
    const lookup = link('Check this spelling on GBIF ↗','https://www.gbif.org/species/search?q=' + encodeURIComponent(name));
    lookup.className = 'lookup';
    d.append(lookup);
    for (const hit of hits) d.append(paperRow(hit));
    return d;
  }
  function render(more = false) {
    if (!more) limit = 16;
    const q = fold(query.value);
    const activeCount = filters.filter(id => el(id).value).length + Number(el('voucher').checked);
    if (location.hash === '#nigeria' && (q || activeCount !== 3 || !el('voucher').checked ||
        el('country').value !== 'Nigeria' || el('status').value !== 'unmatched')) {
      history.replaceState(null, '', location.pathname);
    }
    const [country,lang,status] = filters.map(id => el(id).value);
    const names = new Map();
    for (const row of research ? rows : catalogue) {
      if (research && ((country && row.p.country !== country) ||
          (lang && (row.language || 'und') !== lang) || (el('voucher').checked && !row.code) ||
          (status && status !== row.status && !(status === 'unmatched' && row.status === 'similar')))) continue;
      if (q && !row.text.includes(q)) continue;
      if (research && query.value.startsWith('10.') && row.p.doi !== query.value.trim()) continue;
      if (!names.has(row.name)) names.set(row.name,[]);
      names.get(row.name).push(row);
    }
    const sorted = [...names.keys()].sort();
    const results = el('results');
    el('export').hidden = !research || !sorted.length;
    el('export').onclick = () => exportRows(sorted.flatMap(name => names.get(name)));
    const start = more ? limit : 0;
    if (more) limit += 24;
    else results.replaceChildren();
    for (const name of sorted.slice(start,limit)) {
      if (research) results.append(researchItem(name,names.get(name)));
      else {
        const a = link('',botanical(name));
        a.append(node('i',name + ' →'),node('small',taxa[name].join(' · ')));
        results.append(a);
      }
    }
    el('counter').textContent = fmt(sorted.length) + (research ?
      (sorted.length === 1 ? ' spelling' : ' spellings') : (sorted.length === 1 ? ' record' : ' records')) + (activeCount ? ' · ' + activeCount + (activeCount === 1 ? ' filter' : ' filters') : '');
    if (!sorted.length) results.append(node('p','No matches here. Try a shorter spelling, reset the filters or switch collections.'));
    el('more').hidden = sorted.length <= limit;
    if (more) {
      const first = results.children[start];
      (first.querySelector('summary') || first).focus({preventScroll:true});
    }
  }
  function shortlist() {
    setMode(true);
    el('country').value = 'Nigeria';
    el('status').value = 'unmatched';
    el('voucher').checked = true;
    toggleFilters(true);
    render();
    history.replaceState(null, '', '#nigeria');
    el('counter').scrollIntoView({block:'center'});
  }
  el('shortlist').onclick = e => { e.preventDefault(); shortlist(); };
  el('options').onclick = () => toggleFilters(el('filters').hidden);
  el('research').onclick = () => { setMode(true); render(); };
  el('catalogue').onclick = () => { setMode(false); render(); };
  for (const id of [...filters,'voucher']) el(id).onchange = () => render();
  query.oninput = () => render();
  el('clear').onclick = () => { reset(); render(); query.focus(); };
  for (const b of el('examples').querySelectorAll('button')) b.onclick = () => {
    reset(); query.value = b.textContent; render();
  };
  el('more').onclick = () => render(true);
  setMode(true);
  render();
  el('loading').hidden = true;
  el('explore').hidden = false;
  if (location.hash === '#nigeria') shortlist();
  window.addEventListener('hashchange', () => { if (location.hash === '#nigeria') shortlist(); });
}

Promise.all([json('/atlas/papers.json'),json('/atlas/catalogue.json')]).then(start).catch(() => {
  el('loading').textContent = 'The research index could not load. Reload this page or use the catalogue links below.';
});
