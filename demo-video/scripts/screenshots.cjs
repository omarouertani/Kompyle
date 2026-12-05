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
const EDITOR_BASE_URL = process.env.EDITOR_BASE_URL || BASE_URL;

async function workspace(browser, url, { tour = false, scheme = 'light' } = {}) {
  const ctx = await newAppContext(browser, { ...VIEWPORT, scheme, keys: false });
  if (tour) await ctx.addInitScript(() => localStorage.removeItem('kompyle_tour_v1'));
  const page = await ctx.newPage();
  await page.goto(new URL('/en', url).href, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await polish(page);
  await page.getByRole('tab', { name: 'CV', exact: true }).waitFor();
  await page.locator('[data-tour=cv-page]').first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}

async function capture(page, name, locator) {
  const target = locator ?? page;
  await page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height - 2);
  await target.screenshot({ path: path.join(DEST, name), animations: 'disabled' });
  console.log(`Captured ${name}`);
}

async function runAudit(page) {
  await page.getByRole('tab', { name: 'ATS check', exact: true }).click();
  await page.locator('#ats-posting').fill(OFFER);
  const audit = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/ats-check');
  await page.getByRole('button', { name: 'Run audit', exact: true }).click();
  const response = await audit;
  assert.equal(response.status(), 200, await response.text());
  await page.getByRole('heading', { name: 'Requirements of the posting' }).waitFor();
}

async function captureWorkspace(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL);
  try {
    await capture(page, 'editor-overview.png');
    await page.locator('[data-tour=import-cv]').first().click();
    await page.getByText('Paste text', { exact: true }).waitFor();
    await capture(page, 'import-view.png');
    await page.keyboard.press('Escape');

    await page.locator('[data-tour=export] button').click();
    await capture(page, 'export-menu.png', page.getByRole('menu', { name: 'Export' }));
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Cover letter', exact: true }).click();
    await page.locator('[data-tour=letter-export]').waitFor();
    await capture(page, 'cover-letter.png');

    await runAudit(page);
    await capture(page, 'ats-checker.png');
  } finally {
    await ctx.close();
  }

  const tour = await workspace(browser, BASE_URL, { tour: true });
  try {
    await tour.page.getByRole('button', { name: 'Next', exact: true }).click();
    await tour.page.getByText('Edit right on the page', { exact: true }).waitFor();
    await capture(tour.page, 'tour-edit-step.png');
  } finally {
    await tour.ctx.close();
  }
}

async function captureEditor(browser) {
  const { ctx, page } = await workspace(browser, EDITOR_BASE_URL);
  try {
    await page.getByRole('button', { name: 'Theme', exact: true }).click();
    await page.getByText('Styles', { exact: true }).scrollIntoViewIfNeeded();
    await capture(page, 'cv-styles-v080.png');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Revisions', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Revisions', exact: true });
    await panel.waitFor();
    await panel.getByText('Loading…', { exact: true }).waitFor({ state: 'hidden' });
    if (!(await panel.getByText('CV before tailoring', { exact: true }).count())) {
      await panel.getByRole('textbox', { name: 'Revision name' }).fill('CV before tailoring');
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
    }
    await panel.getByText('CV before tailoring', { exact: true }).first().waitFor();
    await capture(page, 'named-revisions-v080.png');
    await page.keyboard.press('Escape');

    await page.locator('[data-tour=export] button').click();
    await page.getByRole('menuitem', { name: /Preview Word and TXT/ }).click();
    const preview = page.getByRole('alertdialog');
    await preview.getByRole('tab', { name: 'Word (DOCX)', exact: true }).waitFor();
    await capture(page, 'export-preview-v080.png', preview);
  } finally {
    await ctx.close();
  }
}

async function captureApplications(browser) {
  const { ctx, page } = await workspace(browser, BASE_URL, { scheme: 'dark' });
  try {
    const demo = (title, company, stage) => ({
      id: randomUUID(), title, company, stage, url: '', posting: OFFER, contact: '', notes: '',
      followUp: '', interview: '', documentId: null,
    });
    for (const data of [
      demo('Frontend Engineer', 'Atelier Nova', 'preparing'),
      demo('Product Engineer', 'Juniper Studio', 'sent'),
    ]) {
      const response = await page.request.post(new URL('/api/applications', BASE_URL).href, { data });
      assert.equal(response.status(), 201);
    }

    await runAudit(page);
    await page.getByRole('button', { name: 'Save application', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByLabel('Job title').fill('Full-Stack Engineer');
    await dialog.getByLabel('Company').fill('Northwind Pay');
    await dialog.getByLabel('Posting URL').fill('https://example.com/jobs/full-stack');
    const created = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/applications');
    await dialog.getByRole('button', { name: 'Save application', exact: true }).click();
    const application = await (await created).json();
    assert.ok(application.id);
    const applicationUrl = new URL(`/api/applications/${application.id}`, BASE_URL).href;
    const submission = await page.request.post(`${applicationUrl}/submissions`, { multipart: {
      id: randomUUID(),
      sentOn: '2026-12-03',
      files: { name: 'Jane-Doe-CV.txt', mimeType: 'text/plain', buffer: Buffer.from('Jane Doe\nFull-Stack Engineer\nFictional demo document.\n') },
    } });
    assert.equal(submission.status(), 201);
    const followUp = await page.request.patch(applicationUrl, { data: {
      action: 'edit', revision: application.revision + 1,
      data: { ...application, stage: 'interview', contact: 'Alex Morgan · Recruiting', followUp: '2026-12-09',
        interview: '2026-12-10T14:30', notes: 'Prepare a walkthrough of the payment integration project.' },
    } });
    assert.equal(followUp.status(), 200);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await polish(page);
    await page.getByRole('tab', { name: 'Applications', exact: true }).click();
    await page.getByRole('button', { name: /Full-Stack Engineer Northwind Pay Interview/ }).last().click();
    await page.getByRole('link', { name: 'Jane-Doe-CV.txt' }).waitFor();
    await capture(page, 'applications-v090.png');
    await page.getByRole('button', { name: 'Edit tracking' }).click();
    await page.getByRole('alertdialog', { name: 'Edit tracking' }).waitFor();
    await capture(page, 'application-tracking-v090.png');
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
    if (!scene || scene === 'editor') await captureEditor(browser);
    if (!scene || scene === 'workspace') await captureWorkspace(browser);
    if (!scene || scene === 'applications') await captureApplications(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
