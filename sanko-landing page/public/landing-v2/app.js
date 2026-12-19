/* Sanko landing v2 — minimal behaviour.
   Local example, navigation and contact forms. */
(function () {
  'use strict';

  var root = document.documentElement;
  root.classList.add('js');

  /* Live plant-mapping count (set by ../landing/plant-count.js) */
  var count = window.SANKO_PLANT_MAPPING_COUNT;
  if (typeof count === 'number' && isFinite(count)) {
    document.querySelectorAll('[data-plant-count]').forEach(function (el) {
      el.textContent = count.toLocaleString('en-GB');
    });
  }

  /* Disclosure menu */
  var btn = document.getElementById('menu-btn');
  var panel = document.getElementById('menu-panel');

  function closeMenu() {
    if (!btn || !panel) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  if (btn && panel) {
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') === 'true';
      panel.hidden = open;
      btn.setAttribute('aria-expanded', String(!open));
    });
    panel.addEventListener('click', function (e) {
      if (e.target.closest('a')) closeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
        closeMenu();
        btn.focus();
      }
    });
  }

  // Keep the mobile action out of the keyboard order until it is useful.
  var dock = document.getElementById('dock');
  var hero = document.querySelector('.hero');
  var contact = document.getElementById('whatsapp-test');
  if (dock && hero && contact && 'IntersectionObserver' in window) {
    var syncDock = function () {
      dock.hidden = hero.getBoundingClientRect().bottom > 0 ||
        contact.getBoundingClientRect().top < window.innerHeight;
    };
    var observer = new IntersectionObserver(syncDock);
    observer.observe(hero);
    observer.observe(contact);
    syncDock();
  }

  // One fictional entry, with no network calls or persisted state.
  var advance = document.getElementById('advance');
  if (advance) {
    var reset = document.getElementById('restart');
    var part = document.getElementById('part');
    var status = document.getElementById('demo-state');
    var stages = [
      ['Fresh leaves', 'Draft · Waiting for your correction', 'Change to dried leaves'],
      ['Dried leaves', 'Corrected · Ready to confirm', 'Confirm demo entry'],
      ['Dried leaves', 'Confirmed · Try finding it six months later.', 'Find Efirin from October'],
      ['Dried leaves', 'Found · Efirin, dried leaves · 14 October 2026', 'Try again']
    ];
    var current = 0;
    function showStage(index) {
      current = index;
      part.textContent = stages[index][0];
      status.textContent = stages[index][1];
      advance.textContent = stages[index][2];
      reset.hidden = index === 0 || index === stages.length - 1;
    }
    advance.addEventListener('click', function () {
      showStage((current + 1) % stages.length);
    });
    reset.addEventListener('click', function () {
      showStage(0);
      advance.focus();
    });
    advance.parentElement.hidden = false;
  }

  /* Forms post straight to PostgREST with the public anon key. Migration 016
     grants anon INSERT and no SELECT, so the row cannot be read back: asking for
     it returns 42501. A plain POST already returns nothing, so this header states
     the intent rather than rescuing the request — but it must never become
     `return=representation`, which the grant cannot satisfy. */
  var DB_URL = (window.SANKO_SUPABASE_URL || '').replace(/\/+$/, '');
  var DB_KEY = window.SANKO_SUPABASE_ANON_KEY || '';
  var DB_READY = Boolean(DB_URL && DB_KEY);

  function submitRow(table, row) {
    return fetch(DB_URL + '/rest/v1/' + table, {
      method: 'POST',
      headers: {
        'apikey': DB_KEY,
        'Authorization': 'Bearer ' + DB_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(row)
    }).then(function (res) {
      if (!res.ok) throw new Error('insert failed: ' + res.status);
    });
  }

  function value(form, name) {
    var el = form.elements[name];
    return el ? el.value.trim() : '';
  }

  var FORMS = [
    {
      id: 'apply-form',
      table: 'test_applications',
      trap: 'company',
      sending: 'Sending…',
      done: 'Thank you. We review each application before granting access, and will contact you with next steps.',
      build: function (form) {
        var name = value(form, 'name');
        var phone = value(form, 'phone');
        if (!name) return { error: 'Please add your name.' };
        if ((phone.match(/\d/g) || []).length < 7) {
          return { error: 'Please add a WhatsApp number, including your country code.' };
        }
        return { row: { name: name, phone_number: phone, intended_use: value(form, 'role') || null } };
      }
    },
    {
      id: 'partner-form',
      table: 'partnership_enquiries',
      trap: 'website',
      sending: 'Sending…',
      done: 'Thank you. We will come back to you at the address you gave.',
      build: function (form) {
        var name = value(form, 'name');
        var email = value(form, 'email');
        if (!name) return { error: 'Please add your name.' };
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Please check your work email.' };
        return {
          row: {
            name: name,
            email: email,
            organisation: value(form, 'organisation') || null,
            message: value(form, 'message') || null
          }
        };
      }
    }
  ];

  FORMS.forEach(function (spec) {
    var form = document.getElementById(spec.id);
    if (!form || !DB_READY) return;
    var note = form.querySelector('.form-note');
    var button = form.querySelector('button[type="submit"]');

    function say(text) { if (note) note.textContent = text; }

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      /* A filled honeypot is a bot. Report success and post nothing. */
      if (value(form, spec.trap)) { say(spec.done); form.reset(); return; }


      var built = spec.build(form);
      if (built.error) { say(built.error); return; }

      if (button) button.disabled = true;
      say(spec.sending);

      submitRow(spec.table, built.row).then(function () {
        form.reset();
        say(spec.done);
      }).catch(function () {
        say('That did not send. Please try again, or email us if it keeps failing.');
      }).then(function () {
        if (button) button.disabled = false;
      });
    });
    form.hidden = false;
  });
})();
