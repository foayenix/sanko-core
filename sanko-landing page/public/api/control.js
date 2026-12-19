/* global process */
// A dedicated website session. Never accept, forward or cache Vault credentials.
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

import { strategy } from './_strategy.js';

const cookie = '__Host-sanko_owner';
const lifetime = 30 * 60;
const path = '/control-room';
const hash = value => createHash('sha256').update(value).digest();
const equal = (a,b) => timingSafeEqual(hash(a), hash(b));
function sign(key, payload) {
  return createHmac('sha256', key).update('sanko-web-v1|' + payload).digest('hex');
}

function session(key, now) {
  const payload = (now + lifetime) + '.' + randomBytes(24).toString('hex');
  return payload + '.' + sign(key, payload);
}

function check(key, header, now) {
  const raw = header?.split(';').map(s => s.trim()).find(s => s.startsWith(cookie + '='))?.slice(cookie.length + 1) || '';
  if (!/^[0-9]{10}\.[0-9a-f]{48}\.[0-9a-f]{64}$/.test(raw)) return false;
  const [expires, nonce, mac] = raw.split('.');
  return Number(expires) > now && Number(expires) <= now + lifetime &&
    equal(sign(key, expires + '.' + nonce), mac) && Number(expires);
}

const logo = '<a class="brand" href="/"><svg viewBox="0 0 75 81" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M0 0H39L49 11V28H75V57H49V81H0Z M19 14H31V27H19Z"/></svg>SANKO</a>';
const icons = {
  Light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  Dark: '<path d="M21 13a9 9 0 1 1-10-10 7.5 7.5 0 0 0 10 10Z"/>',
  System: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
};
const themes = `<div class="themes" role="radiogroup" aria-label="Appearance" hidden>${Object.entries(icons).map(([name,icon]) =>
  `<label title="${name}"><input type="radio" name="theme" value="${name.toLowerCase()}" aria-label="${name}">
  <span><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span>${name}</span></span></label>`).join('')}</div>`;
function page(title, main, authenticated = false) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>${title} · Sanko</title><link rel="icon" href="/favicon.svg">
<script src="/control-assets/theme.js"></script>
<link rel="stylesheet" href="/control-assets/room.css">
<script src="/control-assets/room.js" defer></script>
${authenticated ? '<link rel="stylesheet" href="/control-assets/growth.css"><link rel="stylesheet" href="/control-assets/library.css"><script type="module" src="/control-assets/growth.js"></script><script type="module" src="/control-assets/library.js"></script><link rel="stylesheet" href="/control-assets/field.css"><script type="module" src="/control-assets/field.js"></script>' : ''}</head>
<body class="${authenticated ? 'room' : 'entry'}">
<header><div class="bar">${logo}${themes}${authenticated ?
    '<form method="post" action="/control-room"><input type="hidden" name="action" value="logout"><button class="outline">Sign out</button></form>' :
    '<a href="/">← Back<span class="wide"> to website</span></a>'}</div></header>
${main}</body></html>`;
}

function login(message = '') {
  return page('Owner sign-in', `<main><div class="intro"><div class="kicker">Private access</div><h1>Control Room</h1>
<p>Manage Sanko and open your private workspace.</p></div>
<form class="login" method="post" action="/control-room" autocomplete="on">
<input type="hidden" name="action" value="login">
<input type="text" name="username" hidden value="owner" autocomplete="username">
<label for="password">Website password</label>
<div class="input"><input id="password" name="password" type="password" required maxlength="256" autocomplete="current-password" spellcheck="false" autocapitalize="none">
<button type="button" id="reveal" aria-controls="password" aria-pressed="false">Show</button></div>
${message ? '<p class="error" role="alert">' + message + '</p>' : ''}
<button class="primary">Sign in <span>→</span></button>
<p class="hint">Use your Sanko website password. Keep your home server password separate.</p>
</form></main>`);
}

function room(storageKey, remaining) {
  const configured = process.env.SANKO_RESEARCH_ORIGIN || '';
  const radar = /^https:\/\/[a-z0-9.-]+\.chatgpt\.site$/.test(configured) ? configured : '';
  return page('Control Room', `<main id="console">
<div class="welcome"><div><div class="kicker">Owner workspace</div><h1>Control Room</h1></div><p>Website session · 30 minutes</p></div>
<div class="desks"><a class="growth-link" href="#growth"><div><div class="kicker">Founder tools</div><strong>Growth desk</strong><p>Launch tasks, partnerships, experiments and the ten-year plan</p></div><span>Open →</span></a>
<a class="growth-link library-link" href="#library"><div><div class="kicker">Company documents</div><strong>Sanko Library</strong><p>Review every suggestion, teach the Custodian and find originals</p></div><span>Open →</span></a>
<a class="growth-link field-link" href="#field"><div><div class="kicker">Field operations</div><strong>Sanko Field</strong><p>Rehearse a visit, check consent and review fictional records</p></div><span>Open →</span></a></div>
<div class="layout"><div>
<section class="private">
<div class="kicker">Private workspace</div><h2>Home server</h2>
<p>Open the full Control Room on your own server. You’ll sign in there separately. Practitioner records stay on the server.</p>
<details id="settings"><summary>Server address · <span id="host">Set up access</span></summary>
<p>On this computer, enter the address and port your Sanko server uses. From another device, use your private HTTPS address. Only save addresses you control.</p>
<form id="server"><label for="address">Server URL</label>
<input type="url" id="address" required placeholder="http://127.0.0.1:7319" autocomplete="off">
<div class="port-help"><button type="button" id="local">Use port 7319</button>
<span>Port 3000 busy? Set <code>PORT=7319</code> in your server’s <code>.env</code> and restart Sanko first.</span></div>
<button class="secondary">Save on this browser</button> <button type="button" id="clear">Reset</button>
<p role="status" id="notice"></p></form></details>
<p class="hint" id="route">Set your server address before opening these links.</p>
<a class="primary" data-local="/admin/" target="_blank" rel="noopener noreferrer">Open Control Room <span>↗</span></a>
<div class="tools">
${[['approvals','Approvals'],['review','Flagged items'],['vault','Vault records'],['transcripts','Readings'],['signups','Applications'],['quality','Bot quality'],['plants','Plant proposals'],['system','System health']].map(([id,label]) =>
    '<a data-local="/admin/#' + id + '" target="_blank" rel="noopener noreferrer">' + label + ' <span>↗</span></a>').join('')}
<a data-local="/admin/field/" target="_blank" rel="noopener noreferrer">Field practice <span>↗</span></a>
<a data-local="/admin/mail/" target="_blank" rel="noopener noreferrer">Company inbox <span>↗</span></a>
<a data-local="/simulator" target="_blank" rel="noopener noreferrer">Bot simulator <span>↗</span></a></div>
</section>
<section class="atlas"><div class="kicker">Published sources</div><h2>Atlas overview</h2>
<div class="stats"><a href="/atlas/"><b id="taxa">—</b>Catalogue names</a><a href="/atlas/#nigeria"><b id="names">—</b>Research spellings</a><a href="/atlas/#sources"><b id="papers">—</b>Source papers</a></div>
<p class="hint" id="scope">Research spellings can include synonyms. Check each identification against its source.</p>
</section></div>
<aside><section><div class="kicker">Sanko.africa</div><h2>Public website</h2>
<nav>${[['/','Homepage'],['/Meet-Sanko.pdf','Meet Sanko · PDF'],['/atlas/','Plant Atlas'],['/plants/','Plant names'],['/handbook/','Personal handbook'],['/practitioners/','Practitioner guide'],['/partners/','Partner brief'],['/research/','Research'],['/programmes/','Programmes'],['/journal/','Journal'],['/about/','Our story'],['/privacy/','Privacy']].map(([url,title]) => '<a href="' + url + '">' + title + ' <span>→</span></a>').join('')}</nav></section></aside>
</div>
</main>
<main id="sanko-field" data-mode="demo" data-room hidden></main>
<main id="library" hidden>
<a class="back" href="#control">← Control Room</a>
<div class="connection"><div><strong>Your private Library</strong><p id="destination"></p></div>
<a class="primary" id="openLibrary" hidden target="_blank" rel="noopener noreferrer">Open Library ↗</a>
<button type="button" class="secondary" id="connectLibrary">Set address</button></div>
<form id="libraryConnection" hidden><label for="libraryUrl">Private Library server</label>
<input type="url" id="libraryUrl" required autocomplete="off" placeholder="http://127.0.0.1:7319">
<button class="secondary">Save Library address</button>
<button type="button" id="resetLibrary">Use Control Room server</button>
<p class="hint" role="status" id="libraryNotice">Use an address you control. Enter just the origin, without /admin/library/.</p></form>
<details class="setup"><summary>First time? Set up Paperless on your computer</summary>
<p>On your home server, use the Sanko repository with Node 24 and Docker Compose. From the project folder, run <code>npm ci</code> and then <code>npm run library</code>. Follow the terminal prompts to create your local owner sign-in.</p>
<p>Select Set address and save http://127.0.0.1:7319 here if you used the default port. A local address works only on that computer. Use a private HTTPS address on other devices.</p>
<a href="https://github.com/foayenix/sanko-core/blob/codex/knowledge-lives-on/docs/LIBRARY.md" target="_blank" rel="noopener noreferrer">Read the setup guide ↗</a></details>
<div id="catalogue"></div></main>
<main id="growthDesk" hidden data-seconds="${remaining}" data-key="${storageKey}" data-radar="${radar}">
<script type="application/json" id="strategy">${JSON.stringify(strategy).replaceAll('<','\\u003c')}</script>
<div id="desk"></div><dialog id="edit"></dialog><p role="status" id="saved" hidden></p>
</main>`, true);
}

export default function handler(req, res) {
  const headers = {
    'Cache-Control':'private, no-store, max-age=0', 'Vercel-CDN-Cache-Control':'no-store',
    'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow, noarchive',
    'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff', 'Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  };
  for (const [name,value] of Object.entries(headers)) res.setHeader(name,value);
  const finish = (code, body = '') => { res.statusCode = code; res.end(req.method === 'HEAD' ? '' : body); };
  const key = process.env.SANKO_CONTROL_PASSWORD;
  const enabled = process.env.SANKO_CONTROL_MODE === 'private' && key && key.length >= 16 && key.length <= 256;
  const now = Math.floor(Date.now()/1000);
  if (req.method === 'GET' || req.method === 'HEAD') {
    const expiry = enabled && check(key, req.headers.cookie, now);
    if (expiry) return finish(200,room(sign(key, 'growth-storage-v1'), expiry - now));
    return finish(200,login(enabled ? '' : 'Sign-in is unavailable on this deployment.'));
  }
  if (req.method !== 'POST') return finish(405);
  const host = req.headers.host;
  if (!['www.sanko.africa','sanko.africa'].includes(host) || req.headers.origin !== 'https://' + host) return finish(403);
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return finish(415);
  if (Number(req.headers['content-length']) > 4096) return finish(413);
  const form = typeof req.body === 'string' ? Object.fromEntries(new URLSearchParams(req.body)) : req.body;
  const logout = form?.action === 'logout';
  if (!logout) {
    if (!enabled) return finish(503,login('Sign-in is unavailable on this deployment.'));
    const ip = String(req.headers['x-real-ip'] || 'unknown');
    if (!allowed(ip,now)) return finish(429,login('Too many attempts. Wait a few minutes and try again.'));
    if (form?.action !== 'login' || typeof form.password !== 'string' || form.password.length > 256 || !equal(form.password,key)) {
      return finish(401,login('That password didn’t match. Try again.'));
    }
    attempts.delete(ip);
  }
  res.setHeader('Set-Cookie',cookie + '=' + (logout ? '' : session(key,now)) +
    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (logout ? 0 : lifetime));
  res.setHeader('Location',path);
  return finish(303);
}

// Best effort per warm function. A platform-level limit can cover multiple instances.
const attempts = new Map();
function allowed(ip, now) {
  let row = attempts.get(ip);
  if (!row || row.until <= now) {
    if (attempts.size >= 4096) attempts.delete(attempts.keys().next().value);
    row = { until:now + 300, count:0 };
    attempts.set(ip,row);
  }
  return ++row.count <= 8;
}
