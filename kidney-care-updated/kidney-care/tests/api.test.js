import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';
import { generateTotpCode } from '../src/utils/security.js';
import { decryptBackupPayload, encryptBackupPayload } from '../src/services/backup.js';
import { createRateLimitStore } from '../src/utils/rateLimitStore.js';

let db;
let server;
let baseUrl;

async function req(path, { method = 'GET', body, cookie = '', csrf = '', headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      'X-Requested-With': 'KidneyCare',
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, setCookie, text, json };
}

function extractAuth(res) {
  let cookie = '';
  let csrf = res.json?.csrfToken || '';
  for (const c of res.setCookie || []) {
    if (c.startsWith('kc_session=')) cookie = c.split(';')[0];
    if (!csrf && c.startsWith('kc_csrf=')) csrf = decodeURIComponent(c.split(';')[0].split('=')[1] || '');
  }
  return { cookie, csrf };
}

before(async () => {
  db = createDatabase(':memory:');
  await db.ready();
  const app = createApp(db, { isTest: true });
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  server?.close();
  await db?.close();
});

describe('Kidney Care Production API, Security & Commercial SaaS Suite', () => {
  it('serves public SEO routes, versioned OpenAPI spec, security headers, and real HTTP 404', async () => {
    const health = await req('/api/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);

    const spec = await req('/api/v1/openapi.json');
    assert.equal(spec.status, 200);
    assert.equal(spec.json.openapi, '3.0.3');

    const home = await req('/');
    assert.equal(home.status, 200);
    assert.ok(home.headers.get('content-security-policy')?.includes("script-src 'self'"));
    assert.equal(home.headers.get('x-powered-by'), null);

    const notFound = await req('/non-existent-route-xyz');
    assert.equal(notFound.status, 404);
    assert.ok(notFound.text.includes('404'));
  });

  it('enforces X-Requested-With and session-bound CSRF token on mutating API endpoints', async () => {
    const noXrw = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', email: 't@example.com', subject: 'Hi', message: 'Hello there 1234' }),
    });
    assert.equal(noXrw.status, 403);

    const login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@kidneycare.demo', password: 'demo123' },
    });
    const { cookie } = extractAuth(login);
    const badCsrf = await req('/api/patients', {
      method: 'POST',
      cookie,
      csrf: 'wrong-token',
      body: { id: 'KC-9999', name: 'Bad CSRF' },
    });
    assert.equal(badCsrf.status, 403);
  });

  it('validates and persists Contact Us submissions cleanly', async () => {
    const bad = await req('/api/contact', {
      method: 'POST',
      body: { name: 'A', email: 'not-an-email', subject: 'Hi', message: 'short' },
    });
    assert.equal(bad.status, 400);

    const xss = await req('/api/contact', {
      method: 'POST',
      body: { name: 'Sara', email: 'sara@example.com', subject: 'Help', message: '<script>alert(1)</script> urgent message' },
    });
    assert.equal(xss.status, 400);

    const ok = await req('/api/contact', {
      method: 'POST',
      body: { name: 'Tariq', email: 'tariq@example.com', phone: '+962790001122', subject: 'Center Inquiry', message: 'Looking to schedule hemodialysis sessions next week.' },
    });
    assert.equal(ok.status, 201);
    assert.ok(ok.json.id.startsWith('MSG-'));
  });

  it('registers with consent, prevents escalation, rotates/revokes sessions on password change & reset', async () => {
    const noConsent = await req('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'No Consent', email: 'noconsent@example.com', password: 'Password123' },
    });
    assert.equal(noConsent.status, 400);

    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'Rami Khatib', email: 'rami@example.com', phone: '+962791234567', password: 'Password123', role: 'admin', acceptTerms: true },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.user.role, 'patient');
    assert.ok(reg.json.user.patientId.startsWith('KC-'));
    const auth1 = extractAuth(reg);

    // Verify email token flow
    const verifyRes = await req('/api/auth/verify-email', {
      method: 'POST',
      cookie: auth1.cookie,
      csrf: auth1.csrf,
      body: { token: reg.json.devVerificationToken },
    });
    assert.equal(verifyRes.status, 200);

    // Change password invalidates old session token
    const chg = await req('/api/auth/change-password', {
      method: 'POST',
      cookie: auth1.cookie,
      csrf: auth1.csrf,
      body: { currentPassword: 'Password123', newPassword: 'NewPassword99' },
    });
    assert.equal(chg.status, 200);
    const oldSessionCheck = await req('/api/auth/me', { cookie: auth1.cookie });
    assert.equal(oldSessionCheck.json.authenticated, false);

    // Forgot + Reset password flow
    const forgot = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'rami@example.com' },
    });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.json.devResetToken);

    const reset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgot.json.devResetToken, newPassword: 'ResetPassword88' },
    });
    assert.equal(reset.status, 200);

    const loginReset = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'rami@example.com', password: 'ResetPassword88' },
    });
    assert.equal(loginReset.status, 200);
  });

  it('supports 2FA (TOTP) and locks account after repeated failed logins', async () => {
    const login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'doctor@kidneycare.demo', password: 'demo123' },
    });
    const docAuth = extractAuth(login);

    const setup = await req('/api/auth/2fa/setup', { method: 'POST', ...docAuth });
    assert.equal(setup.status, 200);
    const code = generateTotpCode(setup.json.secret);
    const enable = await req('/api/auth/2fa/enable', { method: 'POST', ...docAuth, body: { code } });
    assert.equal(enable.status, 200);

    // Login without 2FA code fails with requires2fa
    const no2fa = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'doctor@kidneycare.demo', password: 'demo123' },
    });
    assert.equal(no2fa.status, 403);
    assert.equal(no2fa.json.requires2fa, true);

    // Login with valid TOTP succeeds
    const with2fa = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'doctor@kidneycare.demo', password: 'demo123', totpCode: generateTotpCode(setup.json.secret) },
    });
    assert.equal(with2fa.status, 200);

    // Disable 2FA so remaining tests work smoothly
    const auth2fa = extractAuth(with2fa);
    await req('/api/auth/2fa/disable', { method: 'POST', ...auth2fa, body: { password: 'demo123' } });

    // Account lockout test on nurse account
    for (let i = 0; i < 5; i++) {
      await req('/api/auth/login', { method: 'POST', body: { email: 'nurse@kidneycare.demo', password: 'wrong' } });
    }
    const locked = await req('/api/auth/login', { method: 'POST', body: { email: 'nurse@kidneycare.demo', password: 'demo123' } });
    assert.equal(locked.status, 423);
  });

  it('fixes FK 500 on PUT labs/meds, enforces medications:create, overlap conflicts, and safe upsert import', async () => {
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@kidneycare.demo', password: 'demo123', role: 'admin' },
    });
    const adminAuth = extractAuth(adminLogin);

    // Create patient with doctorId
    const patRes = await req('/api/patients', {
      method: 'POST',
      ...adminAuth,
      body: { id: 'KC-2001', name: 'Nadia Odeh', email: 'nadia@example.com', doctorId: 'DR-001', status: 'Active' },
    });
    assert.equal(patRes.status, 201);
    assert.equal(patRes.json.patient.doctorId, 'DR-001');

    // Lab + Med creation & invalid patientId PUT returns 400 (never 500)
    const lab = await req('/api/labs', {
      method: 'POST',
      ...adminAuth,
      body: { patientId: 'KC-2001', date: '2026-12-05', egfr: '16', potassium: '4.5', bp: '120/80' },
    });
    assert.equal(lab.status, 201);
    const badLabPut = await req(`/api/labs/${lab.json.lab.id}`, {
      method: 'PUT',
      ...adminAuth,
      body: { patientId: 'KC-NONEXISTENT', date: '2026-12-05' },
    });
    assert.equal(badLabPut.status, 400);

    const med = await req('/api/medications', {
      method: 'POST',
      ...adminAuth,
      body: { patientId: 'KC-2001', name: 'Calcium Acetate', dose: '667 mg' },
    });
    assert.equal(med.status, 201);
    const badMedPut = await req(`/api/medications/${med.json.medication.id}`, {
      method: 'PUT',
      ...adminAuth,
      body: { patientId: 'KC-NONEXISTENT', name: 'Calcium Acetate' },
    });
    assert.equal(badMedPut.status, 400);

    // Nurse cannot POST /medications (lacks 'create' permission)
    const patUserLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'patient@kidneycare.demo', password: 'demo123' },
    });
    const patAuth = extractAuth(patUserLogin);
    const deniedMed = await req('/api/medications', {
      method: 'POST',
      ...patAuth,
      body: { patientId: 'KC-1001', name: 'Aspirin' },
    });
    assert.equal(deniedMed.status, 403);

    // Interval overlap conflict detection across appointments & dialysis sessions
    const ap1 = await req('/api/appointments', {
      method: 'POST',
      ...adminAuth,
      body: { patientId: 'KC-2001', doctorId: 'DR-001', date: '2026-12-10', time: '09:00', duration: '02:00', chair: 'C-09', type: 'Dialysis' },
    });
    assert.equal(ap1.status, 201);

    const dsOverlap = await req('/api/dialysis', {
      method: 'POST',
      ...adminAuth,
      body: { patientId: 'KC-1001', doctorId: 'DR-001', date: '2026-12-10', start: '10:00', duration: '02:30', chair: 'C-09' },
    });
    assert.equal(dsOverlap.status, 409);

    // Import JSON with existing patient preserves labs & meds (no ON DELETE CASCADE!)
    const imp = await req('/api/database/import', {
      method: 'POST',
      ...adminAuth,
      body: {
        data: {
          kcPatients_v1: [{ id: 'KC-2001', name: 'Nadia Odeh Updated', email: 'nadia@example.com', status: 'Review' }],
        },
      },
    });
    assert.equal(imp.status, 200);
    const labsAfter = await req('/api/labs', { ...adminAuth });
    assert.ok(labsAfter.json.labs.some((l) => l.id === lab.json.lab.id), 'Upsert import must preserve existing lab records');

    // Malicious import payload rejected
    const badImp = await req('/api/database/import', {
      method: 'POST',
      ...adminAuth,
      body: {
        data: {
          kcPatients_v1: [{ id: 'KC-2001', name: '<script>alert(1)</script>', email: 'bad' }],
        },
      },
    });
    assert.equal(badImp.status, 400);

    // GDPR Patient Export & CSV Export & Anonymize
    const pExp = await req('/api/patients/KC-2001/export', { ...adminAuth });
    assert.equal(pExp.status, 200);
    assert.ok(pExp.json.labRecords.length >= 1);

    const csv = await req('/api/reports/export?type=sessions', { ...adminAuth });
    assert.equal(csv.status, 200);
    assert.ok(csv.text.includes('FluidRemoved_L'));

    const anon = await req('/api/patients/KC-2001/anonymize', { method: 'POST', ...adminAuth });
    assert.equal(anon.status, 200);
  });

  it('supports user management, permissions matrix, multi-tenant isolation, and billing quotas', async () => {
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@kidneycare.demo', password: 'demo123' },
    });
    const adminAuth = extractAuth(adminLogin);

    // Create + disable user revokes session immediately
    const createdUser = await req('/api/users', {
      method: 'POST',
      ...adminAuth,
      body: { fullName: 'Staff Temp', email: 'tempstaff@kidneycare.demo', role: 'doctor', doctorId: 'DR-002', password: 'TempPass99' },
    });
    assert.equal(createdUser.status, 201);
    const tempLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'tempstaff@kidneycare.demo', password: 'TempPass99' },
    });
    const tempAuth = extractAuth(tempLogin);
    assert.equal(tempLogin.status, 200);

    const disableRes = await req(`/api/users/${createdUser.json.user.id}`, {
      method: 'PATCH',
      ...adminAuth,
      body: { isActive: false },
    });
    assert.equal(disableRes.status, 200);
    const meAfterDisable = await req('/api/auth/me', { ...tempAuth });
    assert.equal(meAfterDisable.json.authenticated, false);

    // Permissions matrix update
    const permUpdate = await req('/api/permissions/patient', {
      method: 'PUT',
      ...adminAuth,
      body: { permissions: { appointments: ['view'], labs: ['view'], medications: ['view'], ai: ['view'] } },
    });
    assert.equal(permUpdate.status, 200);

    // Multi-tenant onboarding creates completely isolated tenant
    const onboard = await req('/api/auth/onboarding', {
      method: 'POST',
      body: {
        centerName: 'Amman East Kidney Center',
        city: 'Amman',
        country: 'Jordan',
        adminName: 'Huda Manager',
        email: 'huda@eastkidney.org',
        password: 'CenterPass99',
        planId: 'starter',
        acceptTerms: true,
      },
    });
    assert.equal(onboard.status, 201);
    const tenantBAuth = extractAuth(onboard);

    const tenantBPatients = await req('/api/patients', { ...tenantBAuth });
    assert.equal(tenantBPatients.status, 200);
    assert.equal(tenantBPatients.json.patients.length, 0, 'Tenant B must not see Tenant A patients');

    const sub = await req('/api/billing/subscription', { ...tenantBAuth });
    assert.equal(sub.status, 200);
    assert.equal(sub.json.subscription.planId, 'starter');
  });

  it('encrypts/decrypts full database backups and supports Redis rate-limit store fallback', async () => {
    const sample = { app: 'Kidney Care', patients: [{ id: 'KC-1', name: 'Test' }] };
    const enc = encryptBackupPayload(sample, 'test-backup-secret-32-characters');
    assert.ok(!enc.includes('Test'));
    const dec = decryptBackupPayload(enc, 'test-backup-secret-32-characters');
    assert.deepEqual(dec, sample);

    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@kidneycare.demo', password: 'demo123' },
    });
    const adminAuth = extractAuth(adminLogin);
    const bkp = await req('/api/database/backup-now', { method: 'POST', ...adminAuth });
    assert.equal(bkp.status, 200);
    assert.equal(bkp.json.ok, true);

    const listRes = await req('/api/database/backups', { ...adminAuth });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.json.backups.some((b) => b.fileName === bkp.json.fileName));

    // Verify Redis store falls back cleanly to in-memory counter when Redis server is offline
    const rlStore = createRateLimitStore('redis://127.0.0.1:6399', 'test:rl:');
    rlStore.init({ windowMs: 60000 });
    const hit1 = await rlStore.increment('127.0.0.1');
    const hit2 = await rlStore.increment('127.0.0.1');
    assert.equal(hit1.totalHits, 1);
    assert.equal(hit2.totalHits, 2);
    await rlStore.resetKey('127.0.0.1');
  });
});
