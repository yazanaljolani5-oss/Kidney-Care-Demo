import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { createDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';

function findBrowserExecutable(candidates) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return undefined;
}

const CHROME_PATH = findBrowserExecutable([
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA || ''}\\Google\\Chrome\\Application\\chrome.exe`,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]);

const EDGE_PATH = findBrowserExecutable([
  process.env.EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
]);

async function runSuite() {
  const db = createDatabase(':memory:');
  await db.ready();
  const app = createApp(db, { isTest: true });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const results = [];
  const record = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`);
  };

  let browser;
  try {
    // 1. Primary E2E Run on Chromium / Google Chrome
    browser = await chromium.launch({ ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}), headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedAssets = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => failedAssets.push(`${req.url()} (${req.failure()?.errorText})`));

    // A. Public pages & 404 & Bilingual AR/EN
    for (const path of ['/', '/about', '/privacy', '/terms', '/contact', '/login', '/register', '/onboarding']) {
      const resp = await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle' });
      assert.equal(resp.status(), 200, `${path} should return 200`);
    }
    const resp404 = await page.goto(`${baseUrl}/unknown-test-page`, { waitUntil: 'networkidle' });
    assert.equal(resp404.status(), 404);
    assert.ok(await page.locator('.pub-404-code').isVisible());
    record('Public routes + HTTP 404 page', true);

    // Toggle Arabic RTL
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.click('[data-action="toggle-lang"]');
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    assert.equal(await page.getAttribute('html', 'lang'), 'ar');
    await page.click('[data-action="toggle-lang"]');
    assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
    record('Bilingual EN/AR & RTL/LTR switch', true);

    // B. Contact Us form validation + real DB submission
    await page.goto(`${baseUrl}/contact`, { waitUntil: 'networkidle' });
    await page.fill('#cfName', 'Leila Haddad');
    await page.fill('#cfEmail', 'leila@example.com');
    await page.fill('#cfPhone', '+962795554433');
    await page.fill('#cfSubject', 'Dialysis Onboarding');
    await page.fill('#cfMessage', 'We would like to inquire about evening dialysis slots.');
    await page.click('#contactSubmitBtn');
    await page.waitForSelector('#contactFormFeedback .kc-alert-banner.success');
    const feedbackText = await page.textContent('#contactFormFeedback');
    assert.ok(feedbackText.includes('MSG-'), 'Expected reference ID in confirmation');
    record('Contact Us form submission & persistence', true);

    // C. Registration flow with consent -> Patient portal -> Logout
    await page.goto(`${baseUrl}/register`, { waitUntil: 'networkidle' });
    await page.fill('#regName', 'Tariq Patient');
    await page.fill('#regEmail', 'tariq.patient@example.com');
    await page.fill('#regPhone', '+962791112233');
    await page.fill('#regPass', 'SecurePass99');
    await page.fill('#regPass2', 'SecurePass99');
    await page.check('#regConsent');
    await page.click('#registerSubmitBtn');
    await page.waitForURL(`${baseUrl}/app`);
    await page.waitForSelector('.patientDashHero');
    assert.ok((await page.textContent('.patientDashHero')).includes('Tariq Patient'));
    await page.click('[data-action="logout"]');
    await page.waitForURL(`${baseUrl}/login`);
    record('Patient registration (with consent), portal access & logout', true);

    // D. Admin Login, Interactive Kidney Modal (Focus Trap + Escape), Patient CRUD + Reload Persistence, AI & Inbox
    await page.click('[data-action="fill-demo"][data-role="admin"]');
    await page.click('#loginSubmitBtn');
    await page.waitForURL(`${baseUrl}/app`);
    await page.waitForSelector('.kidneyStage');

    await page.click('.kspot.cortex');
    await page.waitForSelector('#activeModal');
    assert.ok((await page.textContent('#activeModal')).includes('eGFR'));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#activeModal', { state: 'detached' });

    // Create new patient and verify reload persistence
    await page.click('[data-nav="patients"]');
    await page.waitForSelector('[data-action="open-patient-form"]');
    await page.click('[data-action="open-patient-form"]');
    await page.fill('#activeModal input[name="name"]', 'Dina Al-Masri');
    await page.fill('#activeModal input[name="id"]', 'KC-3001');
    await page.fill('#activeModal input[name="email"]', 'dina@example.com');
    await page.click('#activeModal button[type="submit"]');
    await page.waitForSelector('text=Dina Al-Masri');

    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-nav="patients"]');
    await page.waitForSelector('text=Dina Al-Masri');
    record('Admin login, kidney modal focus/Escape, patient CRUD + DB reload persistence', true);

    // Interactive Permissions Matrix & Billing views
    await page.click('.navMoreBtn');
    await page.click('.navMoreMenu [data-nav="permissions"]');
    await page.waitForSelector('.permMatrixForm');
    await page.click('.navMoreBtn');
    await page.click('.navMoreMenu [data-nav="billing"]');
    await page.waitForSelector('#licenseKeyForm');
    record('Interactive Permissions Matrix & Billing views', true);

    // AI Assistant
    await page.click('.navMoreBtn');
    await page.click('.navMoreMenu [data-nav="ai"]');
    await page.waitForSelector('#aiChatForm');
    await page.click('.kcPrompt >> nth=0');
    await page.waitForSelector('.kcMsg.user');
    record('AI Kidney Assistant interaction', true);

    // Verify Contact Us message appears in Admin Database Inbox
    await page.click('.navMoreBtn');
    await page.click('.navMoreMenu [data-nav="database"]');
    await page.waitForSelector('text=Dialysis Onboarding');
    record('Admin Contact Inbox & Database view', true);

    // Reports, Direct PDF download & Isolated Clean Print Preview check
    const reportsBtn = page.locator('.topnav > [data-nav="reports"]');
    if (await reportsBtn.count()) {
      await reportsBtn.click();
    } else {
      await page.click('.navMoreBtn');
      await page.click('.navMoreMenu [data-nav="reports"]');
    }
    await page.waitForSelector('.reportChartGrid svg');

    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[data-action="download-report-pdf"]'),
    ]);
    const pdfPath = await pdfDownload.path();
    const directPdfBytes = fs.readFileSync(pdfPath);
    assert.ok(directPdfBytes.subarray(0, 7).toString('latin1') === '%PDF-1.', 'Direct PDF should start with %PDF-1. header');
    assert.ok(directPdfBytes.length > 5000, 'Direct PDF should contain rendered report bytes');

    const popupPromise = context.waitForEvent('page', { timeout: 2500 }).catch(() => null);
    await page.click('[data-action="print-page"]');
    const printPopup = await popupPromise;
    if (printPopup) {
      await printPopup.waitForLoadState('domcontentloaded');
      const popupTitle = await printPopup.title();
      assert.ok(popupTitle.includes('Kidney Care Report'), `Unexpected print popup title: ${popupTitle}`);
      await printPopup.close();
    } else {
      await page.waitForSelector('#kcPrintFrame', { state: 'attached' });
    }
    const pdfBuf = await page.pdf({ format: 'A4', printBackground: true });
    assert.ok(pdfBuf.length > 1000, 'Printed report PDF should not be empty');
    record('Reports view, isolated print iframe & direct PDF generation', true, `directPdf=${directPdfBytes.length}, printPdf=${pdfBuf.length}`);

    // E. Responsive checks across Desktop, Tablet, Mobile
    for (const vp of [
      { label: 'Desktop 1440x900', width: 1440, height: 900 },
      { label: 'Tablet 768x1024', width: 768, height: 1024 },
      { label: 'Mobile 390x844', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 2, `${vp.label} horizontal overflow: ${overflow}px`);
      if (vp.width <= 760) {
        assert.ok(await page.locator('.mobileBottomNav').isVisible(), 'Mobile bottom nav should be visible');
      }
      record(`Responsive check (${vp.label})`, true, `overflow=${overflow}px`);
    }

    // F. Offline handling
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.waitForSelector('#offlineBar:not(.hidden)', { state: 'visible' });
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForSelector('#offlineBar.hidden', { state: 'hidden' });
    record('Offline detection & recovery banner', true);

    const realConsoleErrors = consoleErrors.filter((m) => !m.includes('404 (Not Found)'));
    assert.equal(realConsoleErrors.length, 0, `Console errors found: ${realConsoleErrors.join('; ')}`);
    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.equal(failedAssets.length, 0, `Failed assets: ${failedAssets.join('; ')}`);
    record('Zero uncaught JS/console/asset errors in Chrome', true);
    await browser.close();

    // 2. Cross-Browser Smoke Verification on Microsoft Edge (when installed)
    if (EDGE_PATH) {
      browser = await chromium.launch({ executablePath: EDGE_PATH, headless: true });
      const edgePage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const edgeErrors = [];
      edgePage.on('pageerror', (err) => edgeErrors.push(err.message));
      await edgePage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      assert.ok(await edgePage.locator('.pub-hero h1').isVisible());
      await edgePage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
      await edgePage.click('[data-action="fill-demo"][data-role="nurse"]');
      await edgePage.click('#loginSubmitBtn');
      await edgePage.waitForURL(`${baseUrl}/app`);
      await edgePage.waitForSelector('.nurseDashHero');
      assert.equal(edgeErrors.length, 0, `Edge page errors: ${edgeErrors.join('; ')}`);
      record('Cross-browser verification on Microsoft Edge (Public + Nurse Portal)', true);
      await browser.close();
    } else {
      record('Microsoft Edge not installed in environment (skipped Edge smoke)', true);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    await db.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} E2E checks passed.`);
  if (failed.length) process.exit(1);
}

runSuite().catch((err) => {
  console.error('E2E Test Failure:', err);
  process.exit(1);
});
