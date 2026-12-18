'use strict';
const byId = id => document.getElementById(id);
byId('reveal')?.addEventListener('click', () => {
  const field = byId('password');
  const show = field.type === 'password';
  field.type = show ? 'text' : 'password';
  byId('reveal').textContent = show ? 'Hide' : 'Show';
  byId('reveal').setAttribute('aria-pressed',String(show));
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
if (byId('server')) {
  const standard = 'http://127.0.0.1:3000';
  const key = 'sanko.privateOrigin.v1';
  function valid(raw) {
    const url = new URL(raw);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && url.origin !== standard)) throw new Error('Invalid address');
    return url.origin;
  }
  function link(origin) {
    byId('address').value = origin;
    byId('host').textContent = new URL(origin).host;
    document.querySelectorAll('[data-local]').forEach(a => { a.href = origin + a.dataset.local; });
    byId('route').textContent = origin === standard ?
      'These links only work on the computer running Sanko. Change the server address above for access from another device.' :
      'Check your private server address before signing in. This site does not check the connection.';
  }
  function set(origin) {
    try {
      if (origin === standard) localStorage.removeItem(key);
      else localStorage.setItem(key,origin);
      byId('notice').textContent = 'Server address saved on this browser.';
    } catch { byId('notice').textContent = 'Browser storage is off. Address set for this visit.'; }
    link(origin);
  }
  try { link(valid(localStorage.getItem(key) || standard)); } catch { link(standard); }
  byId('clear').onclick = () => set(standard);
  byId('server').onsubmit = event => {
    event.preventDefault();
    try { set(valid(byId('address').value.trim())); }
    catch { byId('notice').textContent = 'Use the HTTPS origin only, without a path, password or query.'; }
  };
  Promise.all(['catalogue','papers'].map(async file => {
    const response = await fetch('/atlas/'+file+'.json');
    if (!response.ok) throw new Error('Unavailable');
    return response.json();
  })).then(([catalogue,papers]) => {
    const names = new Set(papers.flatMap(p => p.entries.map(e => e[0])));
    byId('taxa').textContent = Object.keys(catalogue.taxa).length.toLocaleString('en-GB');
    byId('papers').textContent = papers.length.toLocaleString('en-GB');
    byId('names').textContent = names.size.toLocaleString('en-GB');
  }).catch(() => { byId('scope').textContent = 'Counts unavailable. Open the Atlas to retry.'; });
}
if (/^#growth(?:-[a-z]+)?$/.test(location.hash) && byId('password')) {
  byId('password').form.action = '/control-room'+location.hash;
}
