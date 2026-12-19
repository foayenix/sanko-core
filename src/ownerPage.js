'use strict';

function priorities(approvals, signups, readings, icon) {
  const tiles = [
    ['approvals', 'Your approvals', approvals?.total, 'inbox'],
    ['signups', 'Test applications', signups?.counts.pending, 'signup'],
    ['signups', 'Partner enquiries', signups?.counts.unanswered, 'people'],
    ['transcripts', 'Reading checks', readings, 'message'],
  ];
  return '<nav class="owner-priorities" aria-label="Owner tasks">' + tiles.map(([view, label, n, glyph], i) =>
    `<button type="button" data-open-view="${view}" data-priority="${i}"${i === 2 ? ' data-jump="enquiries-table"' : ''}>
       ${icon(glyph)}<span>${label}</span><b>${Number.isSafeInteger(n) ? n : '—'}</b>
     </button>`).join('') + '</nav>';
}

function view(data, esc, date, icon) {
  const ready = data?.state === 'ready';
  const unavailable = data?.state === 'unavailable';
  const heading = '<div class="page-heading"><div><h1 id="approvals-title">Approvals</h1><p>Compare the evidence and record your decision.</p></div><button type="button" class="button secondary" data-refresh>Refresh</button></div>';
  if (!ready) return `<section class="view" data-view="approvals" aria-labelledby="approvals-title">${heading}
    <div class="registry-panel"><h2>${unavailable ? 'Review data unavailable' : 'Owner access required'}</h2>
    <p>${unavailable ? 'Check the database connection and migration 031 before making decisions.' :
      'Use a named operator account whose unique reference matches SANKO_OWNER_REF on the server.'}</p></div></section>`;
  function rows(list) {
    return list.map(item => {
      const title = item.local_name || [item.short_code, item.field].join(' · ');
      const done = Boolean(item.decision);
      const status = done ? (item.decision === 'approved' ? 'Approved' : 'Returned') : 'Waiting';
      return `<button class="owner-row" type="button" data-inspect="${esc(item.id)}" data-kind="${item.local_name ? 'plant' : 'correction'}">
        <span class="owner-glyph">${icon(item.local_name ? 'leaf' : 'archive')}</span>
        <span class="owner-title"><small>${item.local_name ? 'Plant mapping' : 'Vault correction'}</small><strong>${esc(title)}</strong></span>
        <span class="owner-by">${esc(done ? item.decided_by : item.submitted_by)}<small>${esc(date(done ? item.decided_at : item.submitted_at))}</small></span>
        <span class="tag ${status === 'Approved' ? 'good' : 'warn'}">${status}</span>${icon('arrow')}</button>`;
    }).join('');
  }
  return `<section class="view" data-view="approvals" aria-labelledby="approvals-title">${heading}
    <div class="owner-boundary">${icon('lock')}<span>Approval records your editorial judgement. The practitioner controls their Vault. Plant publication and model training have separate checks.</span></div>
    <div class="registry-panel">
      <div class="section-line"><h2>Awaiting your decision · ${esc(data.total)}</h2><span>Oldest first</span></div>
      <div class="owner-filters">${['all','plant','correction'].map((k,i) => `<button type="button" data-owner-filter="${k}" aria-pressed="${i===0}">${['All','Plants','Corrections'][i]}</button>`).join('')}</div>
      <div data-owner-pending>${rows(data.pending)}</div>
      <p data-owner-empty ${data.pending.length ? 'hidden' : ''}>No pending proposals in this selection.</p>
      ${data.total > data.pending.length ? '<p>Showing the oldest 50. Refresh after decisions to see more.</p>' : ''}
    </div>
    <div class="registry-panel owner-ledger"><div class="section-line"><h2>Decision history</h2><span>Latest 50</span></div>
      <div data-owner-history>${rows(data.recent)}</div>
      <p data-history-empty ${data.recent.length ? 'hidden' : ''}>Your decisions will appear here.</p>
    </div>
    </section>
    <dialog id="owner-dialog" aria-labelledby="owner-title">
      <div class="owner-heading"><h2 id="owner-title">Review</h2><button type="button" class="button secondary" data-close>Close</button></div>
      <div data-owner-body></div><p data-owner-error role="alert"></p>
    </dialog>`;
}

const styles = `
.sidebar{overflow-y:auto}.nav-list>a{color:var(--mineral);font-size:14px;padding:12px 14px;text-decoration:none}.nav-list>a:hover{color:var(--signal)}
[data-view="approvals"] .registry-panel{padding:clamp(14px,2vw,24px)}
[data-view="approvals"] .section-line{flex-wrap:wrap;gap:8px}
.owner-ledger .section-line{margin-bottom:14px}.toast:not(.is-visible){visibility:hidden}
.nav-list{flex-shrink:0}.preview-banner{flex-wrap:wrap}
.owner-priorities{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid var(--ink);margin-bottom:20px;background:var(--paper)}
.owner-priorities button,.owner-row{color:inherit;background:transparent;display:flex;align-items:center;text-align:left;border:0;gap:12px;padding:18px 16px;cursor:pointer;font:inherit;min-width:0}
.owner-priorities button{font-weight:600;font-size:14px;border-right:1px solid var(--ink)}
.owner-priorities button:first-child{background:var(--indigo);color:white}.owner-priorities button:first-child b{color:var(--signal)}
.owner-priorities button:last-child{border:0}.owner-priorities b{margin-left:auto;font-size:26px;letter-spacing:-.04em}
.owner-priorities svg,.owner-row svg,.owner-boundary svg{width:20px;flex-shrink:0}
.owner-priorities button:hover,.owner-row:hover{box-shadow:inset 0 -4px 0 var(--copper)}
.owner-boundary{border-left:4px solid var(--signal);display:flex;align-items:center;gap:12px;background:var(--indigo);color:white;padding:16px 20px;font-size:14px;line-height:1.55;margin-bottom:20px}
.owner-row{width:100%;border-top:1px solid var(--line);font-size:14px;gap:18px;padding:17px 6px}
.owner-row:hover{background:var(--mineral)}.owner-row small{display:block;color:var(--muted);font-size:12px;line-height:1.7}
.owner-title{flex:1;overflow-wrap:anywhere}.owner-title strong{font-size:18px}.owner-by{width:25%}
.owner-glyph{display:grid;place-items:center;background:var(--mineral);width:42px;height:42px;border:1px solid var(--line)}
.owner-ledger{margin-top:24px}.owner-filters{display:flex;gap:6px;margin:12px 0 16px;flex-wrap:wrap}
.owner-filters button{cursor:pointer;background:var(--paper);border:1px solid var(--line);padding:7px 12px;color:var(--ink);font:inherit;font-size:13px}
.owner-filters [aria-pressed=true]{color:white;background:var(--indigo)}
#owner-dialog{background:var(--paper);color:var(--ink);padding:24px;border:1px solid var(--ink);width:min(640px,95vw);max-height:88dvh;overflow:auto}
#owner-dialog::backdrop{background:#0b093094}.owner-heading,.owner-buttons{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:16px}
#owner-dialog h2{font-size:24px;overflow-wrap:anywhere;margin:0}
#owner-dialog label{display:grid;gap:8px;font-size:13px;font-weight:600;margin:14px 0}
#owner-dialog select,#owner-dialog textarea{width:100%;font:inherit;font-weight:400;padding:10px;border:1px solid var(--line);background:white;color:var(--ink)}
#owner-dialog p,.owner-ledger p,[data-owner-empty]{font-size:14px;line-height:1.55;overflow-wrap:anywhere;margin:12px 0}
#owner-dialog [role=alert]{color:var(--copper-ink);font-weight:600}
.owner-diff{display:grid;grid-template-columns:1fr 1fr;gap:8px}.owner-value{padding:14px;min-width:0;background:var(--mineral);border:1px solid var(--line);margin:8px 0}
.owner-value small{font-weight:600;color:var(--muted)}.owner-value pre{margin:8px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.45}
.owner-diff .owner-value:last-child{background:#edf5d8}.owner-buttons{margin:16px 0 0;flex-wrap:wrap}
@media(max-width:1180px){.owner-priorities{grid-template-columns:repeat(2,minmax(0,1fr))}.owner-priorities button:nth-child(2){border-right:0}.owner-priorities button:nth-child(-n+2){border-bottom:1px solid var(--ink)}}
@media(max-width:640px){.owner-priorities button{padding:13px 10px;gap:6px;font-size:13px}.owner-priorities svg,.owner-glyph,.owner-row>svg{display:none}.owner-row{display:grid;grid-template-columns:1fr auto;gap:6px}.owner-row .tag{grid-row:1;grid-column:2}.owner-by{width:auto;grid-column:1/3;display:flex;align-items:center;gap:9px;font-size:12px}.owner-title strong{font-size:16px}.owner-diff{grid-template-columns:1fr;gap:0}#owner-dialog{padding:16px}.owner-heading .button{width:auto}}
`;

// Called in the browser by the control room. Dynamic values go through
// textContent, including JSON, cited sources, operator notes and errors.
/* global document, location, confirm */
function client(post, showToast, openView) {
  const dialog = document.querySelector('#owner-dialog');
  if (!dialog) return;
  const panel = dialog.querySelector('[data-owner-body]');
  const error = dialog.querySelector('[data-owner-error]');
  const close = dialog.querySelector('[data-close]');
  let sequence = 0;
  function element(tag, text, parent = panel, cls = '') {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  }
  function display(val) {
    return val == null ? 'No value recorded' : typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val);
  }
  function value(label, data, parent = panel) {
    const box = element('div', null, parent, 'owner-value');
    element('small', label, box);
    return element('pre', display(data), box);
  }
  function textarea(label, required = true, limit = 600) {
    const field = element('textarea', null, element('label', label));
    field.required = required;
    field.maxLength = limit;
    field.rows = 3;
    return field;
  }
  function show(title) {
    sequence++;
    dialog.querySelector('h2').textContent = title;
    panel.replaceChildren();
    error.textContent = '';
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    return sequence;
  }
  close.onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (close.disabled) event.preventDefault(); });
  function reload() {
    location.hash = 'approvals';
    location.reload();
  }
  async function commit(path, data) {
    if (close.disabled) return;
    close.disabled = true;
    const controls = panel.querySelectorAll('button:not(:disabled), textarea, select');
    controls.forEach(el => { el.disabled = true; });
    try {
      await post('/admin/api/' + path, data);
      reload();
    } catch (e) {
      error.textContent = e.message;
      controls.forEach(el => { el.disabled = false; });
      close.disabled = false;
    }
  }
  async function load(title, path, body, render) {
    const seq = show(title);
    element('p', 'Loading…');
    try {
      const row = await post('/admin/api/owner/' + path, body);
      if (sequence !== seq || !dialog.open) return;
      panel.replaceChildren();
      render(row);
    } catch (e) {
      if (sequence === seq) {
        panel.replaceChildren();
        error.textContent = e.message;
      }
    }
  }
  function propose(code, initial) {
    load(code + ' · Vault correction', 'record', { code }, values => {
      element('p', 'Compare the original with your suggestion. Only the practitioner can change the saved record.');
      const field = element('select', null, element('label', 'Field to review'));
      Object.keys(values).forEach(key => { element('option', key.replaceAll('_', ' '), field).value = key; });
      if (initial?.field) field.value = initial.field;
      const original = value('Original field', values[field.value]);
      const next = textarea('Proposed value', true, 6000);
      next.value = initial?.value || '';
      const note = textarea('Source or reason');
      note.value = initial?.note || '';
      field.onchange = () => {
        original.textContent = display(values[field.value]);
        next.value = '';
        note.value = '';
      };
      const save = element('button', 'Submit for approval', panel, 'button primary');
      save.onclick = () => {
        if (!next.reportValidity() || !note.reportValidity()) return;
        let after = next.value.trim();
        if (!after || !note.value.trim() || display(values[field.value]) === after) {
          error.textContent = 'Provide a different value and explain the change.';
          return;
        }
        if (['plants', 'preparation', 'dosage'].includes(field.value)) {
          try { after = JSON.parse(after); } catch { /* a prose suggestion is permitted */ }
        }
        commit('review/correction', { short_code: code, field: field.value, expected_before: values[field.value] ?? null, after_value: after, note: note.value.trim() });
      };
    });
  }
  const form = document.querySelector('[data-plant-form]');
  const importer = document.querySelector('[data-atlas-import]');
  let attached = null;
  function attach(atlas, source) {
    attached = atlas || null;
    importer.querySelector('[data-atlas-source]').textContent = attached ? 'As published · ' + source : '';
    importer.querySelector('[data-atlas-clear]').hidden = !attached;
    importer.querySelector('[data-atlas-paste]').value = '';
    document.querySelector('[data-plant-preview]').hidden = true;
  }
  if (importer && form) {
    importer.hidden = false;
    importer.querySelector('[data-atlas-clear]').onclick = () => attach(null);
    importer.querySelector('[data-atlas-check]').onclick = () => {
      const atlas = importer.querySelector('[data-atlas-paste]').value.trim();
      load('Check Atlas citation', 'atlas', { atlas }, plant => {
        value('As published', plant.source);
        element('p', 'This is a research lead. Check the full name and local context. Loading it replaces the draft fields only.');
        element('button', 'Use in draft', panel, 'button primary').onclick = () => {
          for (const key of ['local_name','botanical','language','region','source']) form.elements.namedItem(key).value = plant[key];
          attach(plant.atlas, plant.source);
          dialog.close();
          form.elements.namedItem('local_name').focus();
        };
      });
    };
  }
  function inspect(id) {
    load('Review proposal', 'detail', { id }, row => {
      dialog.querySelector('h2').textContent = row.plant?.local_name || row.code + ' · ' + row.field;
      element('p', 'Submitted by ' + row.submitted_by + ' · ' + new Date(row.submitted_at).toLocaleString('en-GB'));
      if (row.plant) {
        const p = row.plant;
        value('Proposed botanical name', p.botanical || 'Unconfirmed');
        value('Language and region', [p.language, p.region].filter(Boolean).join(' · ') || null);
        value('Source', p.source);
        if (p.atlas) value('As published', row.original || 'Citation changed. Return for a new source.');
        if (row.lessons?.length) {
          element('h3','Earlier decisions for this name, language and region');
          const names = new Set([p.botanical,...row.lessons.map(r => r.plant.botanical)].filter(Boolean));
          if (names.size > 1) element('p','Different botanical names appear here. Check the original sources before deciding.');
          for (const item of row.lessons) {
            value(item.decision + ' · ' + (item.plant.botanical || 'unresolved'), item.reason);
          }
        }
        element('p', 'Approval keeps this suggestion for botanical review. It does not publish a plant or change how the bot identifies it.');
      } else {
        const diff = element('div', null, panel, 'owner-diff');
        value('At submission', row.before, diff);
        value('Proposed', row.after, diff);
        value('Source or reason', row.note);
        if (row.lessons?.length) {
          element('h3','Earlier decisions on this field of this record');
          for (const item of row.lessons) value(item.decision, item.reason);
        }
        element('p', 'This suggestion stays separate from the practitioner’s Vault. No message is sent.');
      }
      if (row.decision) {
        value((row.decision === 'approved' ? 'Approved' : 'Returned') + ' by ' + row.decided_by +
          ' · ' + new Date(row.decided_at).toLocaleString('en-GB'), row.reason);
        if (row.decision === 'returned') {
          element('button', 'Revise as a new proposal', panel, 'button primary').onclick = () => {
            if (!row.plant) return propose(row.code, { field: row.field, value: display(row.after), note: row.note });
            dialog.close();
            openView('plants', 'plant-name');
            const form = document.querySelector('[data-plant-form]');
            attach(row.original ? row.plant.atlas : null, row.original);
            form.reset();
            for (const [k,v] of Object.entries(row.plant)) if (form.elements.namedItem(k)) form.elements.namedItem(k).value = v;
            document.querySelector('[data-plant-preview]').hidden = true;
          };
        }
        return;
      }
      const blocked = row.stale || (row.plant && (!row.plant.botanical || (row.plant.atlas && !row.original)));
      if (blocked) element('p', row.stale ? 'The original field changed or is no longer active. Return for review.' : 'Return for a botanical name before approval.');
      const reason = textarea('Decision reason · required');
      const actions = element('div', null, panel, 'owner-buttons');
      for (const [decision, label] of [['returned','Return for revision'], ['approved','Approve proposal']]) {
        const button = element('button', label, actions, 'button ' + (decision === 'approved' ? 'primary' : 'secondary'));
        if (blocked && decision === 'approved') button.disabled = true;
        button.onclick = () => {
          if (!reason.reportValidity() || !reason.value.trim()) return;
          if (!confirm(label + ' for ' + dialog.querySelector('h2').textContent + '? This decision will be recorded in history.')) return;
          commit('owner/decision', { id, decision, reason: reason.value.trim() });
        };
      }
    });
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.inspect) inspect(button.dataset.inspect);
    if (button.dataset.vaultCode) propose(button.dataset.vaultCode);
    if (button.dataset.ownerFilter) {
      const kind = button.dataset.ownerFilter;
      document.querySelectorAll('[data-owner-filter]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
      const rows = [...document.querySelectorAll('[data-owner-pending] .owner-row')];
      const search = document.querySelector('[data-global-search]').value.trim().toLowerCase();
      const matches = r => r.textContent.toLowerCase().includes(search);
      rows.forEach(r => { r.hidden = (kind !== 'all' && r.dataset.kind !== kind) || !matches(r); });
      const history = [...document.querySelectorAll('[data-owner-history] .owner-row')];
      history.forEach(r => { r.hidden = !matches(r); });
      const empty = document.querySelector('[data-history-empty]');
      empty.hidden = history.some(r => !r.hidden);
      empty.textContent = search ? 'No matching decisions.' : 'Your decisions will appear here.';
      document.querySelector('[data-owner-empty]').hidden = rows.some(r => !r.hidden);
    }
    if (button.hasAttribute('data-submit-plant')) {
      const form = document.querySelector('[data-plant-form]');
      if (!form.reportValidity()) return;
      const plant = Object.fromEntries(new FormData(form));
      if (!plant.local_name.trim() || !plant.source.trim()) return showToast('Add a local name and a source.');
      show('Submit plant proposal');
      value('Local name', plant.local_name);
      value('Botanical name', plant.botanical || 'Unconfirmed');
      value('Language and region', [plant.language, plant.region].filter(Boolean).join(' · '));
      value('Source', plant.source);
      if (attached) {
        plant.atlas = attached;
        value('Atlas citation', importer.querySelector('[data-atlas-source]').textContent);
      }
      element('button', 'Submit for approval', panel, 'button primary').onclick = () => commit('owner/plant', plant);
    }
  });
  document.querySelector('[data-plant-form]')?.addEventListener('input', () => {
    document.querySelector('[data-plant-preview]').hidden = true;
  });
  return propose;
}

module.exports = { priorities, view, styles, client };
