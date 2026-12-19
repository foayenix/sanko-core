'use strict';

const { executeTool } = require('./tools');
const quality = require('./quality');

const home = ['/recent', '/feedback'];
const reports = ['/feedback plant', '/feedback voice', '/feedback reply'];

// Exact commands only. A transcript, caption or model response must never
// operate a shortcut. These out-of-band reads do not authorise an edit.
async function shortcut({ content, practitioner, sourceMediaIds, channel, send, allowShortcuts = true }) {
  if (!allowShortcuts || sourceMediaIds?.length) return null;
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  if (blocks.length !== 1 || blocks[0]?.type !== 'text') return null;
  const command = blocks[0].text.trim().toLowerCase();
  const toolCalls = [];
  async function answer(text, choices = []) {
    await send(text, choices);
    return { replies: [{ text, choices }], toolCalls, stopped: 'shortcut' };
  }

  if (command === '/help') {
    return answer('Tell me one plant name in your own words, send a voice note, or photograph a notebook page. Review each draft with its own Approve or Return code. A correction needs a new review.\n\n/recent shows your last three records.\n/feedback reports a problem.', home);
  }
  if (/^\/feedback(?:\s|$)/.test(command)) {
    if (!quality.enabled()) return answer('Problem reports are off. You can still ask me to correct a record.');
    if (!reports.includes(command)) {
      return answer('What went wrong? Choose a category below. The quality report only counts the category and channel. It leaves your records unchanged.\n' + reports.join('\n'), reports);
    }
    const code = command.split(' ')[1];
    const recorded = await quality.record(channel, 'report', [code]);
    const next = {
      plant: 'Type the local name as you know it and tell me where it is used.',
      voice: 'Type the words or quantity I misheard.',
      reply: 'Tell me what you wanted me to do.',
    };
    return answer((recorded ? 'Thank you. I counted that report.' : 'I couldn’t log that report.') +
      ' Your records haven’t changed. ' + next[code]);
  }
  const view = /^\/view (fm-\d{5})$/.exec(command);
  if (!view && command !== '/recent') return null;
  const name = view ? 'get_formulation' : 'list_formulations';
  const input = view ? { short_code: view[1].toUpperCase() } : { limit: 3 };
  const result = await executeTool(name, input, { practitioner });
  toolCalls.push({ name, input, result });
  if (result.ok === false) return answer('I couldn’t open that in your Vault. Try /recent to check your records.');
  if (view) {
    const names = (result.plants || []).map(p => p.local_name).filter(Boolean).join(', ');
    return answer(['*' + result.short_code + '*', result.condition_local || result.condition_std,
      names && 'Plants · ' + names].filter(Boolean).join('\n').slice(0, 800) +
      '\nFor a correction, send the record code and what needs changing.', home);
  }
  if (!result.count) return answer('Your Vault has no saved formulations yet. Send /help to get started.', ['/help']);
  const buttons = result.formulations.map(r => '/view ' + r.short_code);
  const lines = result.formulations.map((r, i) => buttons[i] + ' · ' + r.saved_on);
  return answer('Your latest records. Choose a code to check the plants.\n' + lines.join('\n'), buttons);
}

module.exports = { shortcut };
