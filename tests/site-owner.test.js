'use strict';
const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const password = crypto.randomBytes(24).toString('hex');
const origin = 'https://www.sanko.africa';
let handle;
before(async () => {
  handle = (await import('../sanko-landing page/public/api/control.js')).default;
  assert.equal((await import('../sanko-site/api/control.js')).default, handle);
  process.env.SANKO_CONTROL_PASSWORD = password;
  process.env.SANKO_CONTROL_MODE = 'private';
});
function invoke(body, cookie, overrides = {}) {
  const req = { method: body ? 'POST' : 'GET', headers: { host: 'www.sanko.africa', origin, cookie,
    'content-type': 'application/x-www-form-urlencoded', ...overrides }, body };
  const headers = {};
  const res = { setHeader: (name,value) => { headers[name] = value; }, end: html => { res.html = html; } };
  handle(req,res);
  assert.match(headers['Cache-Control'],/no-store/);
  assert.ok(!res.html.includes(password));
  return { status: res.statusCode, html: res.html, headers };
}
test('public sign-in contains no private console and refuses cross-site submissions', () => {
  assert.match(invoke().html,/autocomplete="current-password"/);
  assert.doesNotMatch(invoke().html,/data-local|Bot simulator|Approvals/);
  assert.equal(invoke({ action: 'login', password: 'incorrect' }).status,401);
  assert.equal(invoke({ action: 'login', password },null,{ origin: 'https://elsewhere.invalid' }).status,403);
  assert.equal(invoke({ action: 'login', password },null,{ 'content-type': 'text/plain' }).status,415);
});
test('only a signed, unexpired session reaches the console and sign-out clears the cookie', t => {
  const login = invoke({ action: 'login', password });
  assert.equal(login.status,303);
  assert.equal(login.headers.Location,'/control-room');
  const value = login.headers['Set-Cookie'];
  assert.match(value,/^__Host-.*Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800$/);
  const cookie = value.split(';')[0];
  assert.match(invoke(null,cookie).html,/data-local="\/admin\/#approvals"/);
  assert.doesNotMatch(invoke(null,cookie.slice(0,-2)+'XX').html,/data-local/);
  assert.match(invoke({ action:'logout' },cookie).headers['Set-Cookie'],/Max-Age=0$/);
  const now = Date.now();
  t.mock.method(Date,'now',() => now + 1801000);
  assert.doesNotMatch(invoke(null,cookie).html,/data-local/);
});
test('burst protection and missing configuration fail closed', () => {
  const ip = {'x-real-ip':'192.0.2.6'};
  for (let i=0; i<8; i++) assert.equal(invoke({ action:'login', password:'bad' },null,ip).status,401);
  assert.equal(invoke({ action:'login', password },null,ip).status,429);
  delete process.env.SANKO_CONTROL_PASSWORD;
  assert.equal(invoke({ action:'login', password }).status,503);
  assert.doesNotMatch(invoke().html,/data-local/);
});
