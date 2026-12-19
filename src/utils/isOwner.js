'use strict';
const { accounts } = require('./adminAccounts');
const { env } = require('./env');

function isOwner(operator) {
  const ref = env('SANKO_OWNER_REF');
  if (!ref || operator?.legacy !== false || operator.ref !== ref) return false;
  const matches = accounts().filter(a => a.ref === ref);
  return matches.length === 1 && matches[0].username === operator.username;
}

module.exports = { isOwner };
