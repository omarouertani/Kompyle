'use strict';
/** Reads the OpenRouter key from .env.local or the environment without printing it. */
const fs = require('fs');
const path = require('path');
function openrouterKey() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.env.local'), 'utf8');
    const m = raw.match(/^OPENROUTER_API_KEY=(.+)$/m);
    return m ? m[1].trim().replace(/^"|"$/g, '') : '';
  } catch { return ''; }
}
module.exports = { openrouterKey };
