'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'sanko-landing page', 'public');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('pilot pages link to existing local routes and keep structured data valid', () => {
  const { rewrites } = JSON.parse(read('vercel.json'));
  const owner = rewrites.find(rule => rule.source === '/control-room');
  assert.equal(owner?.destination, '/api/control');
  assert.ok(existsSync(path.join(root, owner.destination + '.js')));
  for (const route of ['landing-v2', 'practitioners', 'about', 'partners', 'research',
    'programmes', 'atlas', 'journal', 'handbook']) {
    const html = read(route + '/index.html');
    assert.doesNotMatch(html, /href\s*=\s*["'][^"']*\/(?:control-room|admin|api\/control)(?:[/?#'"])/i,
      route + ' must not advertise owner access');
    for (const [, href] of html.matchAll(/href="(\/[^"#]*)/g)) {
      const target = href.endsWith('/') && href !== '/' ? href + 'index.html' : href;
      assert.ok(existsSync(path.join(root, target)), route + ' links to ' + href);
    }
    for (const [, schema] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      assert.ok(JSON.parse(schema)['@context']);
    }
  }
});

test('an unconfigured pilot has two contact routes without exposing dead forms', () => {
  const html = read('landing-v2/index.html');
  assert.equal((html.match(/<form [^>]* hidden/g) ?? []).length, 2);
  assert.equal((html.match(/href="mailto:/g) ?? []).length, 2);
  assert.doesNotMatch(html, /not connected in this preview/);
  assert.match(html, /data-plant-count/);
  assert.doesNotMatch(read('about/index.html'), /0 records leaving|347 local names/);
});

test('handbook file processing is isolated from network and account storage', () => {
  const html = read('handbook/index.html');
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.doesNotMatch(html, /\.innerHTML|localStorage|sessionStorage|<script src|fetch\(/);
  assert.match(html, /article:not\(\.selected\)/);
});

test('the landing page keeps the magazine, demo and preview routes accessible', () => {
  const html = read('landing-v2/index.html');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(ids.includes(id), 'missing local target #' + id);
  }
  for (const [, src] of html.matchAll(/\bsrc="(\/[^"]+)"/g)) {
    assert.ok(existsSync(path.join(root, src)), 'missing landing asset ' + src);
  }
  assert.match(html, /href="\/Meet-Sanko\.pdf"/);
  assert.match(html, /href="\/plants\/efirin\/"/);
  assert.match(html, /Fictional previews/);
  assert.match(html, /id="demo-state" role="status"/);
  assert.match(html, /class="demo-controls" hidden/);
});
