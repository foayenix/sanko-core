'use strict';

const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const db = require('../services/supabase');
const llm = require('../services/llm');
const governance = require('../services/governance');
const { promptVersion } = require('./prompt');
const { executeTool, selectTools, resolveBotanical, _normalisePatientPhone, DELETE_CONFIRMATION, _saidByPractitioner } = require('./tools');

// Model calls are read-only by default. New tools must have an explicit policy.
const reads = new Set(['list_formulations','get_formulation','lookup_plant','list_specimens',
  'find_patient','list_patients','get_patient','list_due_follow_ups','get_evidence_request','list_evidence_reports']);
const actions = {
  set_profile: 'Change your name or language',
  set_practice_details: 'Change your practice details',
  save_formulation: 'Add one Vault record',
  update_formulation: 'Edit one Vault record',
  save_specimen: 'Attach a name to your photo',
  start_evidence_request: 'Prepare an evidence request for separate review',
  accept_contributor_terms: 'Record your decision about contribution',
  create_patient: 'Create a pending patient and send a consent invitation',
  log_treatment: 'Add a treatment record',
  update_treatment: 'Edit a treatment record',
  export_account: 'Create a private account download link for one hour',
};
const blocked = error => ({ ok: false, error });
const changed = 'This draft no longer matches the record or settings. Ask for a fresh review.';
const fields = ['condition_local','condition_std','plants','preparation','dosage','notes'];
const subset = (row, keys) => Object.fromEntries(keys.map(key => [key, row[key] ?? null]));
const readable = value => JSON.stringify(value).replace(/[\u202a-\u202e\u2066-\u2069]/g,'�');
function call(options, action, code, draft, reason) {
  return db.practitionerReview(options.practitioner.id, options.channel || 'local', action, code, draft, reason);
}
async function snapshot(name, input, ctx) {
  const p = ctx.practitioner;
  const media = ctx.sourceMediaId || (Date.now() - Date.parse(p.pending_source_media_at) <= 86400000 ?
    p.pending_source_media_id : null) || null;
  const details = { model: llm.modelName(), provider: llm.providerName(), prompt: promptVersion() };
  const before = {};
  if (name === 'update_formulation' || name === 'update_treatment') {
    const row = name === 'update_formulation' ? await db.getFormulationByShortCode(input.short_code,p.id) :
      await db.getTreatmentByShortCode(input.short_code,p.id);
    if (!row) return null;
    details.record = row.id;
    details.updated = row.updated_at ?? null;
    if (name === 'update_treatment' && input.formulation_short_code) {
      details.formulation = row.formulation_id ?? null;
      row.formulation_short_code = row.formulations?.short_code ?? null;
    }
    Object.assign(before, subset(row,Object.keys(input).filter(k => k !== 'short_code')));
  }
  if (name === 'set_profile' || name === 'set_practice_details') Object.assign(before,subset(p,Object.keys(input)));
  if (name === 'create_patient') {
    details.destination = _normalisePatientPhone(input.phone_number);
    if (!details.destination) return null;
    details.sender = p.display_name ?? 'your practitioner';
  }
  if (name === 'accept_contributor_terms') details.terms = governance.currentTerms().hash;
  if (name === 'save_formulation' || name === 'save_specimen') {
    details.media = media;
    details.language = input.language ?? input.original_language ?? p.preferred_language ?? null;
    details.region = p.region ?? null;
  }
  const plants = name === 'save_specimen' ? [{ local_name: input.local_name }] : input.plants;
  if (plants) {
    details.language ??= p.preferred_language ?? null;
    details.region = p.region ?? null;
    details.index = plants.map(plant => resolveBotanical(plant,ctx.localOnly));
  }
  return { before, details };
}

async function stage(name, input, ctx, options) {
  if (!Object.hasOwn(actions,name)) return blocked('No approval workflow for this action.');
  if (name === 'update_formulation' && (!ctx.readRecords.has(input.short_code.toUpperCase()) ||
      !fields.some(k => Object.hasOwn(input,k)))) return blocked('You have not read this record or supplied a change. Read it first and ask about the change in a new message.');
  if (name === 'save_specimen' && !_saidByPractitioner(input.local_name, ctx.currentUserText)) {
    return blocked('You have not been told this name. Ask the practitioner for the plant name in their own words.');
  }
  const state = await snapshot(name,input,ctx);
  if (!state || (name === 'save_specimen' && !state.details.media)) return blocked('Check the original record or resend the photo.');
  const { before, details } = state;
  const names = details.index?.map(p => p.local_name.trim().normalize('NFC').toLowerCase()).sort();
  if (names?.includes('')) return blocked('Ask for a local name before review.');
  // Retrieve lessons only for the exact set of names and local context. No patient,
  // account, media or formulation identifiers in the matching key.
  const topic = names?.length ? JSON.stringify([names,details.language ?? ctx.practitioner.preferred_language ?? null,
    ctx.practitioner.region ?? null]) : null;
  const lines = ['*Review · ' + actions[name] + '*'];
  for (const [key,value] of Object.entries(input)) {
    if (key === 'confidence_score') {
      if (value < 0.75) lines.push('Uncertain reading · check the words and quantities carefully.');
      continue;
    }
    lines.push(key.replaceAll('_',' ') + ' · ' + (Object.hasOwn(before,key) ? readable(before[key]) + ' → ' : '') + readable(value));
  }
  if (details.destination) lines.push('Invite ' + details.destination + ' on behalf of ' + readable(details.sender));
  if (details.language) lines.push('Language · ' + readable(details.language));
  if (details.region) lines.push('Region · ' + readable(details.region));
  if (details.media) lines.push('Attached source · ' + details.media);
  if (details.terms) lines.push(governance.currentTerms().summary);
  if (ctx.localOnly) lines.push('Local names only · all botanical matches will be left blank in this record.');
  else for (const plant of details.index || []) lines.push('Index suggestion only · ' + readable(plant.local_name) +
    ' → ' + (plant.botanical || 'unresolved, keep the original name'));
  const preview = lines.join('\n');
  if (preview.length > 3700) return blocked('Too long for one review. Split the entry into smaller parts. Nothing saved.');
  const code = randomBytes(5).toString('hex').toUpperCase();
  let lessons;
  try { lessons = await call(options,'stage',code,{ name,input,state,topic,localOnly:ctx.localOnly === true, spoken:name === 'save_specimen' ? ctx.currentUserText : null }); }
  catch { return {ok:false, unavailable:true}; }
  if (!Array.isArray(lessons)) return {ok:false, unavailable:true};
  return { ok: false, pending: true, preview, code, lessons, topic: Boolean(topic), matched:details.index?.some(p => p.botanical) };
}

async function present(options, pending, toolCalls) {
  const { preview, code, lessons, topic } = pending;
  const replies = [];
  async function send(text, choices = []) {
    await options.send(text,choices);
    replies.push({ text,choices });
  }
  if (lessons.length) await send('Your earlier decisions for these names. Check whether they apply here.\n' + lessons.map(readable).join('\n'));
  await send(preview);
  const choices = ['Approve '+code, 'Return '+code];
  if (pending.matched) choices.push('Use local '+code);
  await send('Nothing applied. Choose within 10 minutes or send a correction to replace this draft.\n' +
    choices.join('\n') + (pending.matched ? '\nUse local prepares a new draft without any botanical matches.' : '') +
    (topic ? '\nTo remember why, type the command followed by | and your reason. Leave out personal details.' : ''),choices);
  return { replies, toolCalls, stopped:'review' };
}

async function receive(options) {
  const { practitioner, content, sourceMediaIds, allowShortcuts, send } = options;
  const blocks = typeof content === 'string' ? [{ type:'text', text:content }] : content;
  const direct = allowShortcuts !== false && !sourceMediaIds?.length && blocks.length === 1 && blocks[0].type === 'text';
  const text = direct ? blocks[0].text.trim() : '';
  const match = /^(approve|return|use local)\s+([a-f0-9]{10})(?: +\| +([^\r\n]+))?$/i.exec(text);
  async function answer(message,toolCalls = [],stopped = 'review') {
    await send(message,[]);
    return { replies:[{text:message,choices:[]}],toolCalls,stopped };
  }
  if (!match) {
    if (/^(approve|return|use local)\s+[a-f0-9]{6,}/i.test(text)) return answer('Check the review code and send it on its own.');
    if (options.typedMessage !== false && text.toUpperCase() === DELETE_CONFIRMATION) {
      const result = await executeTool('delete_account',{confirmation:DELETE_CONFIRMATION},{practitioner,currentUserText:text});
      return result.account_deleted ? answer('Your Sanko account, records, conversation history, and archived media have been permanently deleted.',
        [{ name:'delete_account',result }],'account_deleted') : answer('Could not verify deletion. Please check your account.');
    }
    await call(options,'clear');
    return null;
  }
  const reason = match[3]?.trim() || null;
  if (reason && (reason.length > 400 || reason.includes('\0'))) return answer('Keep your explanation to 400 characters and try again.');
  const decision = match[1].toLowerCase() === 'approve' ? 'approved' : 'returned';
  const draft = await call(options,decision,match[2].toUpperCase(),null,reason);
  if (!draft) return answer('No matching open review here. Request a fresh draft.');
  const { name,input,state } = draft;
  const revise = match[1].toLowerCase() === 'use local';
  if (decision === 'returned' && !revise) return answer('Returned without applying. Tell me what to correct for a new review.');
  if (!Object.hasOwn(actions,name) || !selectTools().some(t => t.name === name)) return answer(changed);
  const ctx = { practitioner, inboundMessageKey:options.inboundMessageKey, currentUserText:draft.spoken || '',
    readRecords:new Set([input.short_code?.toUpperCase()]), sendPatientConsent:options.sendPatientConsent,
    reviewed:state, localOnly:draft.localOnly === true };
  // A photo attached in the proposal turn can be used only while still current.
  if (state.details.media && practitioner.pending_source_media_id !== state.details.media) return answer(changed);
  if (!isDeepStrictEqual(state,await snapshot(name,input,ctx))) return answer(changed);
  if (revise) {
    if (!state.details.index?.some(p => p.botanical)) return answer('No match to remove. Request a fresh review.');
    const revision = await stage(name,input,{...ctx,localOnly:true},options);
    if (!revision.pending) return answer('Could not prepare the revision. Nothing applied.');
    return present(options,revision,[]);
  }
  const result = await executeTool(name,input,ctx);
  let receipt = 'Could not confirm completion. Check the original before trying again.';
  if (result.ok) {
    if (result.download_url) receipt = 'Private download · ' + result.download_url;
    else if (result.portal) receipt = 'Request prepared. Review the recipe and notice in your private portal · ' + result.portal;
    else {
      const action = name.startsWith('update_') ? 'Updated' : result.already_recorded ? 'Already recorded' : 'Saved';
      receipt = action + (result.short_code ? ' *'+result.short_code+'*' : '') + '.';
      if (name === 'create_patient') receipt += ' Invitation sent. Tracking waits for patient consent.';
      if (ctx.localOnly) receipt += result.already_recorded ? ' The existing specimen is unchanged.' : ' Botanical identification left open.';
      if (name === 'save_specimen') receipt += ' The photo alone cannot confirm a botanical identity.';
      if (name === 'save_formulation') receipt += ' Send /recent to check your Vault.';
      if (name === 'set_profile' && !result.registered) receipt += ' Where do you practise?';
    }
  }
  // Signed links, approval tokens and lessons never enter model history.
  if (result.ok && !result.download_url) await db.appendAgentMessages(practitioner.id,[
    {role:'user',content:[{type:'text',text:'I approved the reviewed draft.'}]},
    {role:'assistant',content:[{type:'text',text:receipt}]},
  ],null);
  return answer(receipt,[{name,input,result}],'end_turn');
}
module.exports = { reads, actions, receive, present, stage };
