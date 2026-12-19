// Resolve the preference before loading the stylesheet, including on sign-in.
(() => {
  const key = 'sanko.ownerTheme.v1';
  const device = window.matchMedia('(prefers-color-scheme: dark)');
  let mode;
  function apply(value) {
    mode = ['light','dark'].includes(value) ? value : 'system';
    document.documentElement.dataset.theme = mode === 'system' ? (device.matches ? 'dark' : 'light') : mode;
    const selected = document.querySelector('.themes input[value="'+mode+'"]');
    if (selected) selected.checked = true;
  }
  try { apply(localStorage.getItem(key)); } catch { apply('system'); }
  device.addEventListener('change', () => { if (mode === 'system') apply(mode); });
  window.addEventListener('storage', e => {
    if (e.key === key || e.key === null) apply(e.newValue);
  });
  document.addEventListener('DOMContentLoaded', () => {
    const picker = document.querySelector('.themes');
    apply(mode);
    picker.hidden = false;
    picker.addEventListener('change', event => {
      apply(event.target.value);
      try { localStorage.setItem(key, mode); } catch { /* Keep the selection for this page. */ }
    });
  });
})();
