// The Sanko agent — a Claude tool-calling loop that replaces the keyword-driven
// step machine that used to live in router.js.
//
// One entry point, runAgent(), shared by every transport: the WhatsApp webhook
// and the /simulator page both call it with the same shape, so what you test in
// the browser is exactly what runs on WhatsApp.
//
// Replies are pushed through the caller's `send` callback as they are produced
// rather than returned at the end, so a practitioner sees "Let me save that…"
// before a slow database write instead of silence.

const review = require('./review');
const { shortcut } = require('./shortcuts');
const quality = require('./quality');
const log = require('../utils/log');
const handover = require('./handover');
const { envBool } = require('../utils/env');
const { selectTools, executeTool } = require('./tools');
const { loadTemplate } = require('./prompt');
const registration = require('./registration');
const { splitChoices } = require('../utils/choices');
const { whatsappBold } = require('../utils/format');
// Imported as a namespace, not destructured, so tests can substitute individual
// functions on the shared module object.
const db = require('../services/supabase');
const llm = require('../services/llm');

const MAX_TOKENS = Number(process.env.AGENT_MAX_TOKENS ?? 1600);

// How many times the agent may call tools before we force it to answer. Real
// turns use one or two; the cap only exists to stop a loop from running away.
const MAX_TOOL_ITERATIONS = Number(process.env.AGENT_MAX_TOOL_ITERATIONS ?? 8);

// ─── system prompt ────────────────────────────────────────────────────────────

function buildSystemPrompt(practitioner) {
  // Who they are and what registration still needs, from the one module that
  // decides both. Building this string here would let the prompt and the tool
  // gate hold different opinions about whether someone is registered.
  const known = registration.describeForPrompt(practitioner);

  // The plant index used to be interpolated here — 442 mappings, ~4,330 tokens,
  // on every call of every iteration. It is reached through the lookup_plant
  // tool now, and resolved in code by the tools that write records, so neither
  // the prompt nor the model carries it.
  return loadTemplate()
    .replace('{{PRACTITIONER_CONTEXT}}', `${known}\nToday's date: ${new Date().toISOString().slice(0, 10)}`);
}

// ─── conversation history ─────────────────────────────────────────────────────

function _hasBlock(message, type) {
  return Array.isArray(message.content) && message.content.some(b => b?.type === type);
}

// The Anthropic API requires alternating roles and a tool_result for every
// tool_use. A history window can slice through either, so trim to the largest
// span that starts with a clean user turn and ends with a clean assistant turn.
function sanitizeHistory(messages) {
  const out = messages.slice();
  while (out.length && !(out[0].role === 'user' && !_hasBlock(out[0], 'tool_result'))) {
    out.shift();
  }
  while (out.length) {
    const last = out[out.length - 1];
    if (last.role === 'assistant' && !_hasBlock(last, 'tool_use')) break;
    out.pop();
  }
  return out;
}

// Images are 100–500 KB of base64 each. They are worth sending to the model once,
// but storing them in every future context window would blow up both the row size
// and the token bill, so persist a placeholder instead.
function stripImagesForStorage(content) {
  if (!Array.isArray(content)) return content;
  return content.map(block =>
    block?.type === 'image'
      ? { type: 'text', text: '[photo sent by practitioner]' }
      : block
  );
}

// Only a paired, successful read from the previous completed exchange is
// evidence. A failed request, orphaned result or model hint cannot grant it.
function recordsRead(messages) {
  const codes = new Set();
  const start = messages.findLastIndex(m => m.role === 'user' && !_hasBlock(m, 'tool_result'));
  if (start < 0 || messages.at(-1)?.role !== 'assistant') return codes;
  for (let i = start + 1; i < messages.length - 1; i++) {
    const request = messages[i], response = messages[i + 1];
    if (request.role !== 'assistant' || response.role !== 'user' ||
        !Array.isArray(request.content) || !Array.isArray(response.content)) continue;
    for (const call of request.content) {
      if (call?.type !== 'tool_use' || !call.id || !call.input?.short_code) continue;
      const code = String(call.input.short_code).toUpperCase();
      const result = response.content.find(b => b?.type === 'tool_result' && b.tool_use_id === call.id);
      if (!result || result.is_error) continue;
      let data;
      try { data = JSON.parse(result.content); } catch { continue; }
      if (data?.ok !== true || data.short_code !== code) continue;
      if (call.name === 'get_formulation') codes.add(code);
      if (call.name === 'update_formulation') codes.delete(code);
    }
  }
  return codes;
}

// ─── main loop ────────────────────────────────────────────────────────────────

// practitioner — the row from the practitioners table (mutated in place by
//                set_profile so later turns in this call see the new name)
// content      — string, or an array of Anthropic content blocks (text/image)
// send         — async (text) => void, called once per assistant text block
// client       — Anthropic client override; defaults to the shared one
//
// Returns { replies, toolCalls, stopped } for tests and the simulator.
async function runAgent(options) {
  const quick = await shortcut(options);
  if (quick) return quick;
  try {
    const handled = await review.receive(options);
    if (handled) return handled;
  } catch {
    const text = 'Review unavailable. Check /recent before retrying. Ask the operator to check migration 032.';
    await options.send(text,[]);
    return { replies:[{text,choices:[]}], toolCalls:[], stopped:'unavailable' };
  }
  const { practitioner, content, channel, sourceMediaIds = [], inboundMessageKey = null,
    send, sendPatientConsent } = options;
  const signals = new Set();
  let finalText = false;
  const userContent = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  const currentUserText = userContent
    .filter(block => block?.type === 'text')
    .map(block => block.text)
    .join('\n');
  const tools = selectTools();

  const history = sanitizeHistory(await db.loadAgentMessages(practitioner.id));
  // The two standard negative buttons must work even when inference is
  // unavailable. Keep the refusal in history and expire any pending read.
  const decline = currentUserText.trim().toLowerCase().replace(/[.!]+$/, '');
  if (options.allowShortcuts !== false && userContent.length === 1 && !sourceMediaIds.length &&
      ['no, leave it', 'no, fix something', 'no, leave it as it is'].includes(decline)) {
    const text = decline === 'no, fix something' ? 'I haven’t saved that draft. What should I correct?' :
      'I’ve left the record unchanged.';
    await send(text, []);
    await db.appendAgentMessages(practitioner.id, [
      { role: 'user', content: userContent },
      { role: 'assistant', content: [{ type: 'text', text }] },
    ], null);
    return { replies: [{ text, choices: [] }], toolCalls: [], stopped: 'end_turn' };
  }
  const enabled = envBool('SANKO_HANDOVER') && registration.state(practitioner).complete;
  let resume = '';
  if (enabled && !history.length) {
    try {
      resume = handover.describe(await db.loadHandover(practitioner.id), practitioner.id);
    } catch {
      log.warn('agent.handover_unavailable', {});
    }
  }
  const readRecords = recordsRead(history);
  const messages = [...history, { role: 'user', content: userContent }];

  // Only the turns produced now get persisted; history is already stored.
  const fresh = [{ role: 'user', content: stripImagesForStorage(userContent) }];
  const replies = [];
  const toolCalls = [];
  let stopped = 'end_turn';

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    const startedAt = Date.now();
    let response;
    try {
      response = await (options.client ?? llm.getClient()).messages.create({
        model: llm.modelName(),
        max_tokens: MAX_TOKENS,
        // cache_control on the last system block caches the system prompt across
        // turns on the hosted provider; Ollama ignores it, which costs nothing.
        system: [{ type: 'text', text: [buildSystemPrompt(practitioner), resume].filter(Boolean).join('\n'), cache_control: { type: 'ephemeral' } }],
        tools,
        messages,
      });
    } catch (error) {
      signals.add('interrupted');
      await quality.record(channel, 'turn', signals);
      throw error;
    }
    const durationMs = Date.now() - startedAt;

    db.logEvent({
      practitioner_id: practitioner.id,
      event_type: 'llm_call',
      payload: {
        type: 'agent',
        op: 'converse',
        provider: llm.providerName(),
        model: llm.modelName(),
        stop_reason: response.stop_reason,
        input_tokens: response.usage?.input_tokens ?? null,
        output_tokens: response.usage?.output_tokens ?? null,
        // Where a turn's time actually goes. `iteration` matters as much as the
        // duration: a turn that feels slow is often four fast calls rather than
        // one slow one, and the two have different fixes.
        duration_ms: durationMs,
        iteration,
        // Output tokens per second, which is the number that tells you whether
        // a model swap or a shorter prompt is the lever. Null when the provider
        // does not report usage.
        output_tps: response.usage?.output_tokens && durationMs
          ? Math.round((response.usage.output_tokens / durationMs) * 1000 * 10) / 10
          : null,
      },
    }).catch(() => {});

    log.info('agent.llm_call', {
      practitioner_id: practitioner.id,
      iteration,
      duration_ms: durationMs,
      input_tokens: response.usage?.input_tokens ?? null,
      output_tokens: response.usage?.output_tokens ?? null,
    });

    // A code in a model-generated receipt must come from this turn's
    // successful writes. Discard premature claims from both chat and history.
    const proposing = response.content.some(b => b.type === 'tool_use' && !review.reads.has(b.name));
    const safeContent = response.content.filter(block => {
      if (proposing && block.type === 'text') return false;
      if (block.type !== 'text') return true;
      if (/\b(?:saved|updated)\s+(?:as\s+)?\**FM-\d+|\b(?:approve|return|use local)\s+[a-f0-9]{10}\b/i.test(block.text)) {
        signals.add('receipt');
        return false;
      }
      return true;
    });
    const toolUses = safeContent.filter(b => b.type === 'tool_use');
    const before = replies.length;
    messages.push({ role: 'assistant', content: safeContent });
    fresh.push({ role: 'assistant', content: safeContent });

    for (const block of safeContent) {
      if (block.type === 'text' && block.text.trim()) {
        // Buttons travel with the message that offers them; send() decides how
        // to render them for its transport.
        const split = splitChoices(block.text);
        const text = whatsappBold(split.text);
        const { choices } = split;
        if (!text) continue;
        replies.push({ text, choices });
        await send(text, choices);
      }
    }

    if (toolUses.length === 0) {
      finalText = replies.length > before;
      if (!finalText) fresh.pop();
      stopped = response.stop_reason ?? 'end_turn';
      break;
    }

    const results = [];
    for (const call of toolUses) {
      const code = String(call.input?.short_code ?? '').toUpperCase();
      let result;
      if (!tools.some(t => t.name === call.name) || call.name === 'delete_account') {
        result = {ok:false,error:'Action unavailable to the model. Account deletion requires a direct typed command.'};
      } else if (call.name === 'update_formulation' && !readRecords.has(code) &&
          toolCalls.some(t => t.name === 'get_formulation' && t.result?.ok && t.result.short_code === code)) {
        signals.add('blocked_edit');
        result = { ok: false, error: 'Show the existing value and proposed change now. Wait for the practitioner to agree in a new message.' };
      } else {
        result = await executeTool(call.name, call.input, {
          practitioner, inboundMessageKey, sourceMediaId: sourceMediaIds.at(-1) ?? null,
          currentUserText, sendPatientConsent, readRecords,
          propose: review.reads.has(call.name) ? null : (name,input,ctx) => review.stage(name,input,ctx,options),
        });
        if (call.name === 'update_formulation' && !readRecords.has(code) && result?.ok === false) signals.add('blocked_edit');
      }
      const entry = { name: call.name, input: call.input, result };
      toolCalls.push(entry);
      if (result.unavailable) {
        const text = 'I could not prepare a private review. No changes applied. Please try again later.';
        await send(text,[]);
        return { replies:[{text,choices:[]}], toolCalls, stopped:'unavailable' };
      }
      if (result.pending) {
        // End inference immediately. Store the draft as plain context for corrections.
        // Never persist a code or a recalled private explanation in model history.
        fresh.pop();
        fresh.push({role:'assistant',content:[{type:'text',text:result.preview+'\nDraft only. Waiting for review.'}]});
        await db.appendAgentMessages(practitioner.id,fresh,null);
        await quality.record(channel,'turn',signals);
        entry.result = {ok:false,pending:true};
        return review.present(options,result,toolCalls);
      }
      results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        content: JSON.stringify(result),
        is_error: result?.ok === false,
      });
    }

    messages.push({ role: 'user', content: results });
    fresh.push({ role: 'user', content: results });

    if (iteration === MAX_TOOL_ITERATIONS - 1) stopped = 'max_iterations';
  }

  if (!finalText || stopped === 'max_tokens') {
    signals.add('fallback');
    const fallback =
      'I couldn’t finish that reply. Send /recent to check your Vault or /help for options.';
    replies.push({ text: fallback, choices: [] });
    await send(fallback, []);
    fresh.push({ role: 'assistant', content: [{ type: 'text', text: fallback }] });
  }

  const hint = enabled ? handover.checkpoint(toolCalls, replies, stopped) : null;
  await db.appendAgentMessages(practitioner.id, fresh, hint);
  await quality.record(channel, 'turn', signals);

  return { replies, toolCalls, stopped, qualitySignals: [...signals] };
}

module.exports = { runAgent, buildSystemPrompt, sanitizeHistory, stripImagesForStorage, recordsRead };
