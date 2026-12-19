'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { BASE_URL, newAppContext, polish } = require('./lib/app.cjs');

const DEST = path.join(__dirname, '..', '..', 'docs', 'screenshots');
const OFFER = fs.readFileSync(path.join(__dirname, '..', 'data', 'job-offer.txt'), 'utf8');
const VIEWPORT = { width: 1440, height: 900 };
const nav = (page, name) => page.locator('#workspace-nav').getByRole('button', { name, exact: true }).last().click();

async function workspace(browser, url, { tour = false, scheme = 'light' } = {}) {
  const ctx = await newAppContext(browser, { ...VIEWPORT, scheme });
  if (tour) await ctx.addInitScript(() => localStorage.removeItem('kompyle_tour_v1'));
  const page = await ctx.newPage();
  await page.goto(new URL('/en', url).href, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await polish(page);
  page.setDefaultTimeout(8000);
  if (!tour) {
    await page.locator('[data-tour=profiles] button').waitFor({ timeout: 30_000 });
    const cvPage = page.locator('[data-tour=cv-page]').first();
    // A click before hydration is ignored: retry until the editor shows.
    for (let attempt = 0; attempt < 6 && !(await cvPage.isVisible()); attempt++) {
      await nav(page, 'CV');
      await cvPage.waitFor({ timeout: 5_000 }).catch(() => {});
    }
    await cvPage.waitFor({ timeout: 30_000 });
  }
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}

async function capture(page, name, locator) {
  const target = locator ?? page;
  await page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height - 2);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450); // Let the canvas reflow and transient UI settle.
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 20_000 });
  await target.screenshot({ path: path.join(DEST, name), animations: 'disabled' });
  console.log(`Captured ${name}`);
}

async function runAudit(page) {
  await nav(page, 'ATS check');
  await page.locator('#ats-posting').fill(OFFER);
  const audit = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/ats-check', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Run audit', exact: true }).click();
  const response = await audit;
  assert.equal(response.status(), 200, await response.text());
  await page.getByRole('heading', { name: 'Requirements of the posting' }).waitFor();
}

async function captureWorkspace(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL);
  try {
    await page.locator('[data-toggle-inspector]').click();
    await capture(page, 'editor-overview.png');
    const dark = await workspace(browser, BASE_URL, { scheme: 'dark' });
    try {
      await dark.page.locator('[data-toggle-inspector]').click();
      await capture(dark.page, 'editor-overview-dark.png');
    } finally {
      await dark.ctx.close();
    }
    await page.locator('#canvas-theme-inspector [aria-label="Close Inspector"]').click();
    await page.locator('[data-tour=import-cv]').first().click();
    await page.getByText('Paste text', { exact: true }).waitFor();
    await capture(page, 'import-view.png');
    await page.keyboard.press('Escape');

    await page.locator('[data-tour=export] button').click();
    await capture(page, 'export-menu.png', page.getByRole('menu'));
    await page.keyboard.press('Escape');

    await nav(page, 'Cover letter');
    await page.locator('[data-tour=letter-export]').waitFor();
    await capture(page, 'cover-letter.png');

    await runAudit(page);
    await capture(page, 'ats-checker.png');
  } finally {
    await ctx.close();
  }

  const tour = await workspace(browser, BASE_URL, { tour: true });
  try {
    for (const step of ['start', 'edit', 'tailor', 'export']) {
      const next = tour.page.locator('.driver-popover-next-btn');
      await next.waitFor();
      await tour.page.locator('.driver-active-element').first().waitFor();
      await capture(tour.page, `tour-${step}-step.png`);
      await next.click();
    }
  } finally {
    await tour.ctx.close();
  }
}

async function captureEditor(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL, { scheme: 'dark' });
  try {
    const inspector = page.locator('#canvas-theme-inspector');
    await page.getByRole('combobox', { name: 'Template' }).click();
    await page.getByRole('option', { name: /Prisme/ }).click();
    await page.locator('[data-tour=cv-page]').getByText('Jane Doe', { exact: true }).first().waitFor();
    await page.locator('[data-toggle-inspector]').click();
    await capture(page, 'editor.png');
    await inspector.getByRole('button', { name: /^Accent ·/ }).click();
    await page.getByLabel('Close colour picker').waitFor();
    await capture(page, 'color-picker.png');
    await page.getByLabel('Close colour picker').click();
    await inspector.getByText('Type', { exact: true }).first().click();
    await inspector.getByText('Styles', { exact: true }).scrollIntoViewIfNeeded();
    await capture(page, 'cv-styles.png');
    await inspector.getByLabel('Close Inspector').click();

    await page.getByRole('button', { name: 'Revisions', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Revisions', exact: true });
    await panel.waitFor();
    await panel.getByText('Loading…', { exact: true }).waitFor({ state: 'hidden' });
    if (!(await panel.getByText('CV before tailoring', { exact: true }).count())) {
      await panel.getByRole('textbox', { name: 'Revision name' }).fill('CV before tailoring');
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
    }
    await panel.getByText('CV before tailoring', { exact: true }).first().waitFor();
    await capture(page, 'named-revisions.png');
    await page.keyboard.press('Escape');

    await page.locator('[data-tour=export] button').click();
    await page.getByRole('menuitem', { name: /Preview Word and TXT/ }).click();
    const preview = page.getByRole('dialog');
    await preview.getByRole('region', { name: 'Word (DOCX)', exact: true }).waitFor();
    await capture(page, 'export-preview.png', preview);
  } finally {
    await ctx.close();
  }
}

async function captureApplications(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL, { scheme: 'dark' });
  try {
    const day = offset => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
    };
    const demo = (title, company, stage) => ({
      id: randomUUID(), title, company, stage, url: '', posting: OFFER, contact: '', notes: '',
      followUp: '', interview: '', documentId: null,
    });
    for (const data of [
      demo('Frontend Engineer', 'Atelier Nova', 'preparing'),
      { ...demo('Product Engineer', 'Juniper Studio', 'sent'), followUp: day(0) },
      { ...demo('Platform Engineer', 'Cedar Labs', 'sent'), followUp: day(3) },
      { ...demo('Web Developer', 'Studio Lumen', 'preparing'), followUp: day(2) },
      { ...demo('Backend Engineer', 'Orchid Cloud', 'interview'), interview: day(1) + 'T10:00' },
      demo('Software Engineer', 'Pine Works', 'offer'),
    ]) {
      const response = await page.request.post(new URL('/api/applications', BASE_URL).href, { data });
      assert.equal(response.status(), 201);
    }

    await runAudit(page);
    await page.getByRole('button', { name: 'Save application', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Job title').fill('Full-Stack Engineer');
    await dialog.getByLabel('Company').fill('Northwind Pay');
    await dialog.getByLabel('Posting URL').fill('https://example.com/jobs/full-stack');
    const created = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/applications');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    const application = await (await created).json();
    assert.ok(application.id);
    const applicationUrl = new URL(`/api/applications/${application.id}`, BASE_URL).href;
    const submission = await page.request.post(`${applicationUrl}/submissions`, { multipart: {
      id: randomUUID(),
      sentOn: day(-5),
      files: { name: 'Jane-Doe-CV.txt', mimeType: 'text/plain', buffer: Buffer.from('Jane Doe\nFull-Stack Engineer\nFictional demo document.\n') },
    } });
    assert.equal(submission.status(), 201);
    const followUp = await page.request.patch(applicationUrl, { data: {
      action: 'edit', revision: application.revision + 1,
      data: { ...application, stage: 'interview', contact: 'Alex Morgan · Recruiting', followUp: day(0),
        interview: day(2) + 'T14:30', notes: 'Prepare a walkthrough of the payment integration project.' },
    } });
    assert.equal(followUp.status(), 200);

  } finally {
    await ctx.close();
  }
}

async function captureTracking(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL, { scheme: 'dark' });
  try {
    await nav(page, 'Home');
    await page.getByText('Northwind Pay', { exact: false }).first().waitFor();
    await capture(page, 'home.png');
    await page.keyboard.press('Control+k');
    await page.getByRole('listbox').waitFor();
    await capture(page, 'commands.png');
    await page.keyboard.press('Escape');
    await nav(page, 'Applications');
    const view = name => page.locator('[data-application-views]').getByRole('button', { name, exact: true }).click();
    await view('Kanban');
    await page.locator('#tracking-board').waitFor();
    await capture(page, 'kanban.png');
    await view('Calendar');
    await page.locator('[id^=tracking-][aria-pressed=true]').first().waitFor();
    await capture(page, 'calendar.png');
    await view('Statistics');
    await capture(page, 'statistics.png');
    await view('List');
    const boxes = page.locator('#applications-list').getByRole('checkbox');
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await capture(page, 'bulk-applications.png');
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page.locator('#applications-list').getByText('Northwind Pay', { exact: false }).first().click();
    await page.getByRole('button', { name: 'Edit tracking' }).waitFor();
    await capture(page, 'applications.png');
    await page.getByRole('button', { name: 'Edit tracking' }).click();
    await page.getByRole('dialog', { name: 'Edit tracking' }).waitFor();
    await capture(page, 'application-tracking.png');
    await page.keyboard.press('Escape');
    await nav(page, 'Settings');
    await page.getByText('Backups', { exact: true }).first().click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download backup' }).click();
    const file = await download;
    await page.locator('input[accept=".kompyle"]').setInputFiles({
      name: 'Jane-Doe.kompyle', mimeType: 'application/octet-stream', buffer: fs.readFileSync(await file.path()),
    });
    await page.getByRole('dialog', { name: 'Review restore' }).waitFor();
    await capture(page, 'backup.png');
  } finally {
    await ctx.close();
  }
}

async function captureTools(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL);
  try {
    await page.locator('[data-tour=assistant-toggle]').click();
    await page.locator('#assistant-dock textarea:visible').first().waitFor();
    await capture(page, 'assistant.png');
    await page.keyboard.press('Escape');
    await nav(page, 'CV library');
    await page.locator('#profile-library-list').waitFor();
    await capture(page, 'cv-library.png');
    await page.keyboard.press('Escape');
    await nav(page, 'Settings');
    await page.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
    await capture(page, 'shortcuts.png');
    await page.keyboard.press('Escape');
    await nav(page, 'Applications');
    await page.getByRole('button', { name: 'New application', exact: true }).first().click();
    const form = page.getByRole('dialog', { name: 'New application' });
    await form.getByLabel('Job title').fill('Product Designer');
    await form.getByLabel('Company').fill('Atelier Nova');
    await capture(page, 'quick-application.png');
    await page.keyboard.press('Escape');
    await page.locator('#tracking-board article').first().click({ button: 'right' });
    await page.getByRole('menu').waitFor();
    await capture(page, 'application-menu.png');
  } finally {
    await ctx.close();
  }
}

async function main() {
  assert.notEqual(process.env.DEMO_AI, 'live', 'Screenshots must use fictional data without live AI');
  assert.notEqual(process.env.STUB_PROFILES, '1', 'Use an isolated demo database for revisions and applications');
  fs.mkdirSync(DEST, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.SCREENSHOT_BROWSER || undefined });
  try {
    const scene = process.env.SCREENSHOT_SCENE;
    if (!scene || scene === 'workspace') await captureWorkspace(browser);
    if (!scene || scene === 'editor') await captureEditor(browser);
    if (!scene || scene === 'applications') await captureApplications(browser);
    if (!scene || scene === 'tracking') await captureTracking(browser);
    if (!scene || scene === 'tools') await captureTools(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
