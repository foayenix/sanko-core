'use strict';

// A stated preference may select an engine, but never forces a language
// decoder. Leave the map empty to use the existing Whisper path unchanged.
const { requireLocal } = require('./localPolicy');

function routes(raw = process.env.SANKO_SPEECH_ROUTES || '{}') {
  let map;
  try { map = JSON.parse(raw); } catch { throw new Error('Invalid SANKO_SPEECH_ROUTES JSON'); }
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('Expected speech routes object');
  for (const [lang, route] of Object.entries(map)) {
    if (!['yo', 'ha', 'ig', 'pcm', 'en', 'default'].includes(lang)) throw new Error('Unsupported language route');
    requireLocal(route?.url, 'Speech route');
    if (typeof route.model !== 'string' || !/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(route.model) ||
        /cloud/i.test(route.model)) throw new Error('Invalid local speech model');
  }
  return map;
}

function select(language) {
  const map = routes();
  return Object.hasOwn(map, language) ? map[language] : map.default;
}

module.exports = { routes, select };
