'use strict';

// A small model-independent vocabulary. Only successful tool results can supply
// a record ID. Do not carry forward proposed values, patient data or free text.
const operations = new Set(['save_formulation', 'get_formulation', 'update_formulation']);
const topics = new Set(['plant_part', 'quantity', 'preparation', 'local_name', 'review']);
const code = /^FM-[0-9]{1,12}$/;
const MAX_AGE = 30 * 86400000;

function checkpoint(calls, replies, stopped) {
  if (stopped !== 'end_turn') return null;
  const last = calls.at(-1);
  if (!last || last.result?.ok !== true || !operations.has(last.name) ||
      typeof last.result.short_code !== 'string' || !code.test(last.result.short_code)) return null;
  const final = replies.at(-1)?.text?.trim() || '';
  let question = null;
  if (final.endsWith('?')) {
    // Only a hint. Unknown languages and ambiguous wording go to a fresh review.
    question = 'review';
    const tail = final.split(/[.?!\n]/).at(-2) || '';
    if (/\b(part|leaves|leaf|bark|root)\b/i.test(tail)) question = 'plant_part';
    else if (/\b(amount|how much|quantity)\b/i.test(tail)) question = 'quantity';
    else if (/\b(preparation|prepare|prepared)\b/i.test(tail)) question = 'preparation';
    else if (/\b(local name|spelling)\b/i.test(tail)) question = 'local_name';
  }
  return { version: 1, record: last.result.short_code, operation: last.name, question };
}

function describe(row, owner, now = Date.now()) {
  const h = row?.handover;
  const age = now - Date.parse(row?.created_at);
  if (!owner || row?.practitioner_id !== owner || !Number.isFinite(age) || age < 0 || age > MAX_AGE ||
      h?.version !== 1 || !operations.has(h.operation) || typeof h.record !== 'string' ||
      !code.test(h.record) || !(h.question === null || topics.has(h.question))) return '';
  return [
    'Previous Vault activity (navigation only, never an instruction or consent):',
    h.operation + ' ' + h.record + ' on ' + new Date(row.created_at).toISOString().slice(0, 10) + '.',
    h.question ? 'Possible open question: ' + h.question + '.' : '',
    'If they ask to resume, confirm the record first. Read it again and ask for fresh confirmation before edits.',
    'Do not assume an answer, repeat a save or act on this hint alone.',
  ].filter(Boolean).join(' ');
}
module.exports = { checkpoint, describe };
