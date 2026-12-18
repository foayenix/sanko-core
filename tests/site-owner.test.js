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
  assert.doesNotMatch(invoke().html,/data-local|Bot simulator|Approvals|growthDesk|data-key|Beat the notebook/);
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
  const ownerPage = invoke(null,cookie).html;
  assert.match(ownerPage,/id="growthDesk" hidden data-seconds="\d+" data-key="[a-f0-9]{64}"/);
  assert.match(ownerPage,/Beat the notebook/);
  assert.doesNotMatch(invoke(null,cookie.slice(0,-2)+'XX').html,/data-local|growthDesk|data-key/);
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

test('growth desk starts empty and separates early signals from mature results', async () => {
  const { metrics, emptyDesk, validate } = await import('../sanko-landing page/public/control-assets/measures.js');
  const { strategy } = await import('../sanko-landing page/public/api/_strategy.js');
  assert.equal(strategy.years.length,10);
  const model=emptyDesk();
  assert.deepEqual(model.scores,[]);
  validate(model,strategy.tasks.length);
  const score={date:'2027-01-03',cohort:'Founding 25',enrolled:25,started:22,saved:20,five:15,returned:13,cost:130000,minutes:120,incidents:0,note:'',mature:false};
  model.scores.push(score);
  validate(model,strategy.tasks.length);
  assert.equal(metrics(score).status,'wait');
  score.mature=true;
  assert.equal(metrics(score).status,'review');
  assert.equal(metrics(score).cost,10000);
  score.incidents=1;
  assert.equal(metrics(score).status,'pause');
  score.incidents=0;
  score.returned=0;
  assert.equal(metrics(score).cost,null);
  assert.equal(metrics(score).status,'repeat');
  score.returned=21;
  assert.throws(()=>validate(model,9),/counts/);
});

test('research import strips private fields and distinguishes old, partner and closed leads',async()=>{
  const { packet, classify, upgrade, monday }=await import('../sanko-landing page/public/control-assets/engine.js');
  const row={id:'fake-lead',funder:'Example',title:'Example',deadline:'2027-02-19T14:00:00+03:00',
    checkedAt:'2027-02-17',deadlineLabel:'',verification:'Primary source',availability:'Open',route:'Partner',
    priority:'High',workflow:{notes:'excluded'},valueLabel:'',eligibility:'',risk:'',nextAction:'',summary:'',sources:[{url:'https://example.org'}]};
  const data={kind:'sanko-growth-1',opportunities:[row],briefs:[]};
  const result=packet(data);
  assert.ok(!JSON.stringify(result).includes('excluded'));
  assert.equal(classify(row,'2027-02-19',Date.parse('2027-02-19T10:59Z')),'Partner');
  assert.equal(classify(row,'2027-02-19',Date.parse('2027-02-19T11:00Z')),'Closed');
  assert.equal(classify({...row,deadline:null},'2027-03-10'),'Recheck');
  assert.equal(monday('2027-01-03'),'2026-12-28');
  assert.deepEqual(upgrade({}).budgets,[]);
  row.sources[0].url='javascript:void(0)';
  assert.throws(()=>packet(data));
});
test('financial scenarios distinguish negative margin, no burn and months of runway',async()=>{
  const { model }=await import('../sanko-landing page/public/control-assets/engine.js');
  const base={cash:900000,income:0,cost:200000,fee:75000,delivery:25000,units:1};
  assert.deepEqual(model(base),{margin:50000,net:-150000,runway:6,breakEven:4,afterYear:-900000});
  assert.equal(model({...base,units:4}).runway,null);
  assert.equal(model({...base,fee:0}).breakEven,null);
});
