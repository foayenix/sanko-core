'use strict';

const db = require('../services/supabase');
const { envBool } = require('../utils/env');

// Both the input vocabulary and the regression cases are controlled here.
// Never pass a request, error, phone number or tool input to the event store.
const issues = {
  plant: ['Plant name reported', 'Check local spelling and unresolved names with a speaker.', '57-uncertain-name'],
  voice: ['Voice note reported', 'Compare approved audio in Speech Lab and check uncertain numbers.', '58-uncertain-number'],
  reply: ['Reply reported', 'Check how the bot responds when someone declines an edit.', '59-decline-edit'],
  blocked_edit: ['Edit without a prior read blocked', 'Check the correction and confirmation sequence.', '55-buttons-on-correction-confirmation'],
  duplicate: ['Repeated write blocked', 'Test separate records and a repeated save.', '60-one-save'],
  fallback: ['Incomplete reply', 'Check the tool loop and response limit.', '36-list-recent-formulations'],
  interrupted: ['Model call interrupted', 'Check the local model connection before testing a greeting.', '35-greeting-no-tool'],
  receipt: ['Unverified receipt intercepted', 'Check that a draft stays unsaved.', '33-explicit-draft-do-not-save'],
};
const channels = ['whatsapp', 'simulator'];
const WEEK = 7 * 86400000;
function enabled() { return envBool('SANKO_BOT_QUALITY', true); }

async function record(channel, kind, signals) {
  if (!enabled() || !channels.includes(channel) || !['turn', 'report'].includes(kind)) return false;
  const codes = [...new Set(signals)].filter(s => typeof s === 'string' && Object.hasOwn(issues, s));
  if (kind === 'report' && !codes.length) return false;
  try {
    const stored = await db.logEvent({
      practitioner_id: null, event_type: 'bot_quality',
      payload: { channel, kind, codes },
    });
    return stored === true;
  } catch {
    return false;
  }
}

function summarize(rows, now = Date.now()) {
  const groups = channels.map(channel => ({
    channel, turns: [0, 0],
    items: Object.entries(issues).map(([code, [label, action, scenario]]) =>
      ({ code, label, action, scenario, counts: [0, 0] })),
  }));
  for (const { created_at, payload } of rows) {
    const age = now - Date.parse(created_at);
    const group = groups.find(g => g.channel === payload?.channel);
    if (!group || !(age >= 0 && age < WEEK * 2) ||
        !['report', 'turn'].includes(payload.kind) || !Array.isArray(payload.codes)) continue;
    const week = age < WEEK ? 0 : 1;
    if (payload.kind === 'turn') group.turns[week]++;
    for (const item of group.items) if (payload.codes.includes(item.code)) item.counts[week]++;
  }
  for (const group of groups) {
    group.items = group.items.filter(i => i.counts.some(Boolean))
      .sort((a, b) => b.counts[0] - a.counts[0]);
  }
  return groups;
}

async function review() {
  const now = Date.now();
  const { rows, truncated } = await db.botQualityEvents(new Date(now - 2 * WEEK).toISOString());
  return { enabled: enabled(), truncated, groups: summarize(rows, now) };
}

function priorities(groups) {
  return [...new Set(groups.flatMap(g => g.items.filter(i => i.counts[0] >= 2).map(i => i.scenario)))];
}

module.exports = { enabled, record, summarize, review, priorities, issues };
