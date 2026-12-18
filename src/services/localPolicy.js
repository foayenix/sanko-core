'use strict';

const { env } = require('../utils/env');

function strict() {
  const value = env('SANKO_LOCAL_ONLY', 'false').toLowerCase();
  if (!['true', 'false'].includes(value)) throw new Error('SANKO_LOCAL_ONLY must be true or false');
  return value === 'true';
}

function loopback(url) {
  try {
    const u = new URL(url);
    return ['http:', 'https:'].includes(u.protocol) &&
      ['127.0.0.1', '[::1]'].includes(u.hostname) &&
      !u.username && !u.password && !u.search && !u.hash;
  } catch {
    return false;
  }
}

function requireLocal(url, name) {
  if (!loopback(url)) throw new Error(name + ' requires a numeric loopback HTTP(S) endpoint');
}

// No system proxy, redirects or cloud model tags for private inference.
// This controls the app's destination, not the internals of a local service.
function inference(url, model, alwaysLocal = false) {
  if (!alwaysLocal && !strict()) return {};
  requireLocal(url, 'Inference');
  if (!model || /cloud/i.test(model)) throw new Error('Choose a local model without a cloud tag');
  return { proxy: false, maxRedirects: 0 };
}

async function inspectModel(base, model) {
  const { data } = await require('axios').post(base + '/api/show', { model },
    { timeout: 10000, ...inference(base, model, true) });
  if (data?.remote_host || data?.remote_model || !Array.isArray(data?.capabilities))
    throw new Error('Cannot verify local model capabilities');
  return data.capabilities;
}

function supabaseOptions() {
  if (!strict()) return {};
  requireLocal(process.env.SUPABASE_URL, 'Supabase');
  return {
    global: {
      fetch(input, init) {
        const target = new URL(input?.url ?? input);
        // PostgREST uses query strings for filters, including practitioner IDs.
        if (target.origin !== new URL(process.env.SUPABASE_URL).origin || target.username || target.password)
          throw new Error('Unexpected Supabase destination');
        return fetch(input, { ...init, redirect: 'error' });
      },
    },
  };
}

function check() {
  if (!strict()) return;
  if (env('LLM_PROVIDER', 'ollama').toLowerCase() !== 'ollama') throw new Error('Local mode requires Ollama');
  const url = env('OLLAMA_BASE_URL', 'http://127.0.0.1:11434');
  inference(url, env('OLLAMA_MODEL', 'default'));
  const vision = env('VISION_BACKEND', 'ollama').toLowerCase();
  if (!['ollama', 'none', 'off', 'false'].includes(vision)) throw new Error('Remote vision disabled');
  if (vision === 'ollama') inference(url, env('VISION_MODEL', 'default'));
  const speech = env('WHISPER_BACKEND', 'cli').toLowerCase();
  if (!['cli', 'http'].includes(speech)) throw new Error('Unknown Whisper backend');
  if (speech === 'http') inference(env('WHISPER_BASE_URL', 'http://127.0.0.1:8080/v1'), env('WHISPER_MODEL', 'whisper-1'));
  if (env('ALERT_WEBHOOK_URL')) throw new Error('Disable webhook alerts in local mode');
  supabaseOptions();
}

module.exports = { strict, check, inspectModel, inference, loopback, requireLocal, supabaseOptions };
