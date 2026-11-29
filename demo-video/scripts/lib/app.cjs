'use strict';
/** Shared app setup: fresh browser context on the isolated demo instance. */
const { openrouterKey } = require("./keys.cjs");
const BASE_URL = process.env.BASE_URL || 'http://localhost:3100';
const MODEL = process.env.DEMO_MODEL || 'openrouter/free';
const LIVE_AI = process.env.DEMO_AI === 'live';
// In mock mode a placeholder key only hides the "no key" hint: requests are intercepted and never leave the machine.
const browserKey = () => (LIVE_AI ? { openrouter: openrouterKey() } : { openrouter: 'demo-placeholder', google: 'demo-placeholder', groq: 'demo-placeholder', nvidia: 'demo-placeholder' });

/**
 * STUB_PROFILES=1: profiles live in memory for this browser context instead of
 * the app's database. Lets the screenshots run against a dev server (e.g.
 * BASE_URL=http://localhost:3000) without ever reading or writing real profiles.
 */
async function stubProfiles(ctx) {
  const rows = [];
  let n = 0;
  const now = () => new Date().toISOString();
  await ctx.route('**/api/cv-profiles**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const id = url.pathname.split('/api/cv-profiles/')[1];
    const method = req.method();
    if (method === 'GET' && !id) {
      const locale = url.searchParams.get('locale');
      const slug = url.searchParams.get('slug');
      return route.fulfill({ json: rows.filter((r) => (!locale || r.locale === locale) && (!slug || r.slug === slug)) });
    }
    if (method === 'POST' && !id) {
      const body = req.postDataJSON() || {};
      const row = { id: `demo-${++n}`, locale: 'fr', template: null, cover_letter: null, original_cv: null, is_adaptation: false, parent_id: null, ...body, created_at: now(), updated_at: now() };
      rows.push(row);
      return route.fulfill({ status: 201, json: row });
    }
    const i = rows.findIndex((r) => String(r.id) === decodeURIComponent(id || ''));
    if (method === 'DELETE') {
      if (i >= 0) rows.splice(i, 1);
      return route.fulfill({ json: { ok: true } });
    }
    if (method === 'GET') return route.fulfill(i >= 0 ? { json: rows[i] } : { status: 404, json: { error: 'not found' } });
    const body = req.postDataJSON() || {};
    if (i >= 0) rows[i] = { ...rows[i], ...body, updated_at: now() };
    return route.fulfill({ json: i >= 0 ? rows[i] : { ...body, id } });
  });
}

/** keys: false starts with no API key (mock mode only): the demo then types a fake one on camera. */
async function newAppContext(browser, { scheme = 'dark', width = 1920, height = 1080, scale = 1, keys = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: scheme, locale: 'en-US' });
  if (process.env.STUB_PROFILES === '1') await stubProfiles(ctx);
  await ctx.addInitScript(([model, scheme, key]) => {
    try {
      if (!localStorage.getItem('__demo_init')) {
        localStorage.setItem('__demo_init', '1');
        localStorage.setItem('kompyle_tour_v1', 'done');
        localStorage.setItem('kompyle_seen_version', '999.0.0');
        localStorage.setItem('kompyle_ai_model', model);
        localStorage.setItem('theme', scheme);
        if (key) localStorage.setItem('kompyle.apiKeys', JSON.stringify(key));
      }
    } catch { /* storage unavailable */ }
  }, [MODEL, scheme, keys || LIVE_AI ? browserKey() : null]);
  return ctx;
}

/** Hide dev-only noise (toasts are kept: they are part of the product). */
async function polish(page) {
  await page.addStyleTag({ content: `nextjs-portal{display:none!important} *{scrollbar-width:none!important} ::-webkit-scrollbar{display:none!important}` });
}

module.exports = { BASE_URL, MODEL, LIVE_AI, newAppContext, polish };
