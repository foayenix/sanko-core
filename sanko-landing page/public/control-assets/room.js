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
  const suggested = 'http://127.0.0.1:7319';
  const key = 'sanko.privateOrigin.v1';
  function valid(raw) {
    const url = new URL(raw);
    const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024;
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !loopback)) throw new Error('Invalid address');
    return url.origin;
  }
  function link(origin) {
    byId('address').value = origin;
    byId('host').textContent = origin ? new URL(origin).host : 'Set up access';
    document.querySelectorAll('[data-local]').forEach(a => {
      if (origin) a.href = origin + a.dataset.local;
      else a.removeAttribute('href');
    });
    byId('settings').open = !origin;
    byId('route').textContent = !origin ? 'Set your server address before opening these links.' :
      origin.startsWith('http:') ? 'Local links work only on the computer running Sanko. Check the port before signing in.' :
        'Check your private server address before signing in. This site does not check the connection.';
  }
  function set(origin) {
    try {
      if (origin) localStorage.setItem(key,origin);
      else localStorage.removeItem(key);
      byId('notice').textContent = origin ? 'Server address saved on this browser.' : 'Address cleared.';
    } catch { byId('notice').textContent = 'Browser storage is off. Changes apply to this visit.'; }
    link(origin);
  }
  try { link(valid(localStorage.getItem(key))); } catch { link(''); }
  byId('local').onclick = () => {
    byId('address').value = suggested;
    byId('notice').textContent = 'Save to update the links. This does not change the port on your server.';
  };
  byId('clear').onclick = () => set('');
  byId('server').onsubmit = event => {
    event.preventDefault();
    try { set(valid(byId('address').value.trim())); }
    catch { byId('notice').textContent = 'Enter a private HTTPS origin or http://127.0.0.1 with a port from 1024 to 65535. Leave out paths and credentials.'; }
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
