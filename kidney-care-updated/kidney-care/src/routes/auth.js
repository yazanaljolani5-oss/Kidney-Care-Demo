import crypto from 'node:crypto';
import express from 'express';
import { config } from '../config.js';
import { DEFAULT_TENANT_ID, ensureTenantDefaults, getPermissionsMap, writeAudit } from '../db/database.js';
import { CSRF_COOKIE, requireAuth, SESSION_COOKIE } from '../middleware/auth.js';
import { sendEmail } from '../services/email.js';
import {
  createSessionToken,
  generateId,
  generateTotpSecret,
  hashPassword,
  hashSessionToken,
  verifyPassword,
  verifyTotpCode,
} from '../utils/security.js';
import { cleanStr, hasSuspiciousPayload, isValidEmail } from '../utils/validate.js';

const LOGIN_ALIASES = {
  admin: 'admin@kidneycare.demo',
  doctor: 'doctor@kidneycare.demo',
  nurse: 'nurse@kidneycare.demo',
  patient: 'patient@kidneycare.demo',
};

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

function setSessionCookies(res, token, csrfToken, remember) {
  const maxAgeMs = (remember ? config.rememberTtlDays : config.sessionTtlDays) * 24 * 60 * 60 * 1000;
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: maxAgeMs,
    path: '/',
  });
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: maxAgeMs,
    path: '/',
  });
}

function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.clearCookie(CSRF_COOKIE, { path: '/' });
}

export function createAuthRouter(db, authLimiter, options = {}) {
  const router = express.Router();
  const isTestEnv = Boolean(options.isTest ?? config.isTest);

  router.get('/me', (req, res) => {
    const meta = {
      demoMode: config.enableDemoMode,
      legalEntityName: config.legalEntityName,
      dpoEmail: config.dpoEmail,
      termsVersion: config.termsVersion,
      privacyVersion: config.privacyVersion,
    };
    if (!req.user) {
      return res.json({ authenticated: false, user: null, permissions: {}, csrfToken: '', ...meta });
    }
    return res.json({
      authenticated: true,
      user: req.user,
      permissions: req.permissions,
      csrfToken: req.sessionCsrfToken || '',
      ...meta,
    });
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    try {
      const rawEmail = cleanStr(req.body?.email, 160).toLowerCase();
      const password = String(req.body?.password || '');
      const selectedRole = cleanStr(req.body?.role, 20).toLowerCase();
      const totpCode = cleanStr(req.body?.totpCode, 12);
      const remember = Boolean(req.body?.remember);

      const email = (config.enableDemoMode && LOGIN_ALIASES[rawEmail]) || rawEmail;
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const user = await db.get(
        `SELECT id, tenant_id, email, password_hash, full_name, role, patient_id, doctor_id,
                is_active, email_verified, failed_login_attempts, locked_until, totp_secret, totp_enabled
         FROM users WHERE LOWER(email) = LOWER(?)`,
        email
      );

      if (user?.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await writeAudit(db, {
          tenantId: user.tenant_id || DEFAULT_TENANT_ID,
          actor: email,
          actorRole: user.role,
          action: 'login_locked',
          resource: 'auth',
          details: 'Account temporarily locked due to repeated failed attempts',
          ip: req.ip || '',
        });
        return res.status(423).json({
          error: 'Account temporarily locked due to repeated failed login attempts. Try again in 15 minutes.',
        });
      }

      if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
        if (user) {
          const attempts = Number(user.failed_login_attempts || 0) + 1;
          const lockedUntil =
            attempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString() : null;
          await db.run(
            'UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?',
            attempts,
            lockedUntil,
            new Date().toISOString(),
            user.id
          );
        }
        await writeAudit(db, {
          tenantId: user?.tenant_id || DEFAULT_TENANT_ID,
          actor: email,
          actorRole: user?.role || 'anonymous',
          action: 'login_failed',
          resource: 'auth',
          details: user ? `Failed attempt (${Number(user.failed_login_attempts || 0) + 1})` : 'Unknown email',
          ip: req.ip || '',
        });
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (selectedRole && user.role !== selectedRole) {
        return res.status(403).json({ error: 'Selected role does not match this account.' });
      }

      if (user.totp_enabled && user.totp_secret) {
        if (!totpCode) {
          return res.status(403).json({
            error: 'Two-factor authentication code is required.',
            requires2fa: true,
          });
        }
        if (!verifyTotpCode(user.totp_secret, totpCode)) {
          await writeAudit(db, {
            tenantId: user.tenant_id || DEFAULT_TENANT_ID,
            actor: `${user.full_name} (${user.role})`,
            actorRole: user.role,
            action: '2fa_failed',
            resource: 'auth',
            details: user.email,
            ip: req.ip || '',
          });
          return res.status(401).json({ error: 'Invalid two-factor authentication code.', requires2fa: true });
        }
      }

      const tenantId = user.tenant_id || DEFAULT_TENANT_ID;
      const tenant = await db.get('SELECT id, name, status, onboarding_completed FROM tenants WHERE id = ?', tenantId);
      if (tenant && tenant.status === 'suspended') {
        return res.status(403).json({ error: 'This center workspace is suspended. Contact billing support.' });
      }

      const now = new Date().toISOString();
      if (user.failed_login_attempts || user.locked_until) {
        await db.run('UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?', now, user.id);
      }

      const { token, tokenHash, csrfToken } = createSessionToken();
      const ttlDays = remember ? config.rememberTtlDays : config.sessionTtlDays;
      const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

      await db.run(
        'INSERT INTO sessions (token_hash, user_id, tenant_id, csrf_token, expires_at, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        tokenHash,
        user.id,
        tenantId,
        csrfToken,
        expiresAt,
        req.ip || '',
        cleanStr(req.get('user-agent'), 240),
        now
      );

      setSessionCookies(res, token, csrfToken, remember);
      await writeAudit(db, {
        tenantId,
        actor: `${user.full_name} (${user.role})`,
        actorRole: user.role,
        action: 'login',
        resource: 'auth',
        details: user.email,
        ip: req.ip || '',
      });

      const permsMap = await getPermissionsMap(db, tenantId);
      return res.json({
        csrfToken,
        user: {
          id: user.id,
          tenantId,
          tenantName: tenant?.name || 'Kidney Care Center',
          onboardingCompleted: Boolean(tenant?.onboarding_completed),
          email: user.email,
          name: user.full_name,
          role: user.role,
          patientId: user.patient_id,
          doctorId: user.doctor_id || null,
          emailVerified: Boolean(user.email_verified),
          totpEnabled: Boolean(user.totp_enabled),
        },
        permissions: permsMap[user.role] || {},
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/register', authLimiter, async (req, res, next) => {
    try {
      const fullName = cleanStr(req.body?.fullName || req.body?.name, 120);
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      const phone = cleanStr(req.body?.phone, 30) || 'Not recorded';
      const password = String(req.body?.password || '');
      const acceptTerms = req.body?.acceptTerms === true || req.body?.acceptTerms === 'true' || req.body?.acceptTerms === 'on';
      const tenantSlug = cleanStr(req.body?.tenantSlug, 60).toLowerCase();

      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (hasSuspiciousPayload(fullName) || hasSuspiciousPayload(phone)) {
        return res.status(400).json({ error: 'Input contains disallowed characters.' });
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return res.status(400).json({ error: 'Password must be at least 8 characters and include letters and numbers.' });
      }
      if (!acceptTerms) {
        return res.status(400).json({ error: 'You must accept the Privacy Policy and Terms of Use to register.' });
      }

      const existing = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      let tenantId = DEFAULT_TENANT_ID;
      let tenantName = 'Kidney Care Flagship Center';
      if (tenantSlug) {
        const tenant = await db.get('SELECT id, name FROM tenants WHERE slug = ? AND status != ?', tenantSlug, 'suspended');
        if (!tenant) {
          return res.status(404).json({ error: 'Requested dialysis center workspace was not found.' });
        }
        tenantId = tenant.id;
        tenantName = tenant.name;
      }

      const now = new Date().toISOString();
      const userId = generateId('USR');
      const passwordHash = hashPassword(password);
      const verifyToken = crypto.randomBytes(24).toString('base64url');
      const verifyTokenHash = hashSessionToken(verifyToken);

      const linkedPatient = await db.get(
        'SELECT id FROM patients WHERE tenant_id = ? AND LOWER(email) = LOWER(?)',
        tenantId,
        email
      );
      let patientId = linkedPatient?.id || null;

      const { token, tokenHash, csrfToken } = createSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();

      await db.transaction(async (tx) => {
        if (!patientId) {
          const patRows = await tx.all('SELECT id FROM patients');
          const nums = patRows.map((r) => parseInt(String(r.id).replace(/\D+/g, ''), 10)).filter(Number.isFinite);
          const nextNum = (nums.length ? Math.max(...nums) : 1005) + 1;
          patientId = `KC-${nextNum}`;
          await tx.run(
            `INSERT INTO patients (id, tenant_id, name, email, phone, doctor, status, schedule, vascular_access, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'Not assigned', 'Active', 'Not scheduled', 'Not recorded', 'Self-registered patient account', ?, ?)`,
            patientId,
            tenantId,
            fullName,
            email,
            phone,
            now,
            now
          );
        }

        await tx.run(
          `INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, patient_id, is_active, email_verified, email_verification_token_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'patient', ?, 1, 0, ?, ?, ?)`,
          userId,
          tenantId,
          email,
          passwordHash,
          fullName,
          patientId,
          verifyTokenHash,
          now,
          now
        );

        await tx.run(
          `INSERT INTO patient_consents (id, tenant_id, user_id, patient_id, terms_version, privacy_version, ip, user_agent, accepted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          generateId('CNS'),
          tenantId,
          userId,
          patientId,
          config.termsVersion,
          config.privacyVersion,
          req.ip || '',
          cleanStr(req.get('user-agent'), 240),
          now
        );

        await tx.run(
          'INSERT INTO sessions (token_hash, user_id, tenant_id, csrf_token, expires_at, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          tokenHash,
          userId,
          tenantId,
          csrfToken,
          expiresAt,
          req.ip || '',
          cleanStr(req.get('user-agent'), 240),
          now
        );
      });

      setSessionCookies(res, token, csrfToken, false);
      sendEmail({
        to: email,
        subject: 'Verify your Kidney Care email address',
        text: `Welcome ${fullName}. Your verification code is: ${verifyToken}`,
      }).catch(() => {});

      await writeAudit(db, {
        tenantId,
        actor: `${fullName} (patient)`,
        actorRole: 'patient',
        action: 'register',
        resource: 'auth',
        details: `${email} -> ${patientId} (consent v${config.termsVersion})`,
        ip: req.ip || '',
      });

      const permsMap = await getPermissionsMap(db, tenantId);
      return res.status(201).json({
        csrfToken,
        ...(isTestEnv ? { devVerificationToken: verifyToken } : {}),
        user: {
          id: userId,
          tenantId,
          tenantName,
          email,
          name: fullName,
          role: 'patient',
          patientId,
          doctorId: null,
          emailVerified: false,
          totpEnabled: false,
        },
        permissions: permsMap.patient || {},
      });
    } catch (err) {
      return next(err);
    }
  });

  // Self-service Center Onboarding (creates a new isolated tenant + initial Center Admin)
  router.post('/onboarding', authLimiter, async (req, res, next) => {
    try {
      const centerName = cleanStr(req.body?.centerName, 140);
      const city = cleanStr(req.body?.city, 80) || 'Amman';
      const country = cleanStr(req.body?.country, 80) || 'Jordan';
      const phone = cleanStr(req.body?.phone, 30);
      const adminName = cleanStr(req.body?.adminName || req.body?.fullName, 120);
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      const password = String(req.body?.password || '');
      const planId = ['starter', 'pro', 'enterprise'].includes(req.body?.planId) ? req.body.planId : 'starter';
      const acceptTerms = req.body?.acceptTerms === true || req.body?.acceptTerms === 'true';

      if (!centerName || centerName.length < 3) return res.status(400).json({ error: 'Center name is required (3+ characters).' });
      if (!adminName || adminName.length < 2) return res.status(400).json({ error: 'Administrator name is required.' });
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid administrator email is required.' });
      if ([centerName, city, country, phone, adminName].some(hasSuspiciousPayload)) {
        return res.status(400).json({ error: 'Input contains disallowed characters.' });
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return res.status(400).json({ error: 'Password must be 8+ characters with letters and numbers.' });
      }
      if (!acceptTerms) return res.status(400).json({ error: 'Terms and privacy consent is required.' });

      if (await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', email)) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const tenantId = generateId('TEN');
      const slugBase = centerName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'center';
      const slug = `${slugBase.slice(0, 32)}-${crypto.randomBytes(2).toString('hex')}`;
      await ensureTenantDefaults(db, { id: tenantId, name: centerName, slug, country, city, phone, email, planId });

      const userId = generateId('USR');
      const now = new Date().toISOString();
      const { token, tokenHash, csrfToken } = createSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, is_active, email_verified, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'admin', 1, 1, ?, ?)`,
          userId,
          tenantId,
          email,
          hashPassword(password),
          adminName,
          now,
          now
        );
        await tx.run(
          `INSERT INTO patient_consents (id, tenant_id, user_id, terms_version, privacy_version, ip, user_agent, accepted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          generateId('CNS'),
          tenantId,
          userId,
          config.termsVersion,
          config.privacyVersion,
          req.ip || '',
          cleanStr(req.get('user-agent'), 240),
          now
        );
        await tx.run(
          'INSERT INTO sessions (token_hash, user_id, tenant_id, csrf_token, expires_at, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          tokenHash,
          userId,
          tenantId,
          csrfToken,
          expiresAt,
          req.ip || '',
          cleanStr(req.get('user-agent'), 240),
          now
        );
      });

      setSessionCookies(res, token, csrfToken, false);
      await writeAudit(db, {
        tenantId,
        actor: `${adminName} (admin)`,
        actorRole: 'admin',
        action: 'onboard',
        resource: 'tenant',
        details: `${centerName} (${slug}) · ${planId}`,
        ip: req.ip || '',
      });

      const permsMap = await getPermissionsMap(db, tenantId);
      return res.status(201).json({
        csrfToken,
        tenant: { id: tenantId, name: centerName, slug, planId },
        user: {
          id: userId,
          tenantId,
          tenantName: centerName,
          onboardingCompleted: true,
          email,
          name: adminName,
          role: 'admin',
          patientId: null,
          doctorId: null,
          emailVerified: true,
          totpEnabled: false,
        },
        permissions: permsMap.admin || {},
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const token = req.cookies?.[SESSION_COOKIE];
      if (token) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', hashSessionToken(token));
      }
      clearSessionCookies(res);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!currentPassword || newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return res.status(400).json({ error: 'New password must be at least 8 characters with letters and numbers.' });
      }
      const row = await db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
      if (!row || !verifyPassword(currentPassword, row.password_hash)) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const now = new Date().toISOString();
      const { token, tokenHash, csrfToken } = createSessionToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000).toISOString();

      // Invalidate ALL prior sessions for this user and rotate the active session token
      await db.transaction(async (tx) => {
        await tx.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(newPassword), now, req.user.id);
        await tx.run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
        await tx.run(
          'INSERT INTO sessions (token_hash, user_id, tenant_id, csrf_token, expires_at, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          tokenHash,
          req.user.id,
          req.user.tenantId,
          csrfToken,
          expiresAt,
          req.ip || '',
          cleanStr(req.get('user-agent'), 240),
          now
        );
      });

      setSessionCookies(res, token, csrfToken, false);
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'edit',
        resource: 'password',
        details: `${req.user.email} (all prior sessions invalidated)`,
        ip: req.ip || '',
      });
      return res.json({ ok: true, csrfToken });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/forgot-password', authLimiter, async (req, res, next) => {
    try {
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      const user = await db.get('SELECT id, tenant_id, full_name, email, is_active FROM users WHERE LOWER(email) = LOWER(?)', email);
      let devResetToken = null;
      if (user && user.is_active) {
        const rawToken = crypto.randomBytes(20).toString('hex');
        const tokenHash = hashSessionToken(rawToken);
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        await db.run('DELETE FROM password_resets WHERE user_id = ?', user.id);
        await db.run(
          'INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
          generateId('RST'),
          user.id,
          tokenHash,
          expiresAt,
          now
        );
        await sendEmail({
          to: user.email,
          subject: 'Kidney Care — Password Reset Request',
          text: `Hello ${user.full_name}, use this 30-minute reset code: ${rawToken}`,
        });
        await writeAudit(db, {
          tenantId: user.tenant_id || DEFAULT_TENANT_ID,
          actor: user.email,
          actorRole: 'user',
          action: 'request_reset',
          resource: 'password',
          details: 'Password reset token issued',
          ip: req.ip || '',
        });
        if (isTestEnv) devResetToken = rawToken;
      }
      return res.json({
        ok: true,
        message: 'If an active account exists for this email, a password reset code has been sent.',
        ...(devResetToken ? { devResetToken } : {}),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/reset-password', authLimiter, async (req, res, next) => {
    try {
      const token = cleanStr(req.body?.token, 128);
      const newPassword = String(req.body?.newPassword || '');
      if (!token) return res.status(400).json({ error: 'Reset code is required.' });
      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return res.status(400).json({ error: 'New password must be 8+ characters with letters and numbers.' });
      }

      const tokenHash = hashSessionToken(token);
      const row = await db.get(
        `SELECT pr.id, pr.user_id, pr.expires_at, pr.used_at, u.email, u.tenant_id, u.role
         FROM password_resets pr
         JOIN users u ON u.id = pr.user_id
         WHERE pr.token_hash = ?`,
        tokenHash
      );

      if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Reset code is invalid or has expired.' });
      }

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        await tx.run('UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?', hashPassword(newPassword), now, row.user_id);
        await tx.run('UPDATE password_resets SET used_at = ? WHERE id = ?', now, row.id);
        await tx.run('DELETE FROM sessions WHERE user_id = ?', row.user_id);
      });

      await writeAudit(db, {
        tenantId: row.tenant_id || DEFAULT_TENANT_ID,
        actor: row.email,
        actorRole: row.role,
        action: 'reset',
        resource: 'password',
        details: 'Password reset completed; all sessions revoked',
        ip: req.ip || '',
      });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/verify-email', authLimiter, async (req, res, next) => {
    try {
      const token = cleanStr(req.body?.token, 128);
      if (!token) return res.status(400).json({ error: 'Verification token is required.' });
      const tokenHash = hashSessionToken(token);
      const user = await db.get('SELECT id, tenant_id, email, role FROM users WHERE email_verification_token_hash = ?', tokenHash);
      if (!user) return res.status(400).json({ error: 'Invalid or already used verification token.' });

      await db.run(
        'UPDATE users SET email_verified = 1, email_verification_token_hash = NULL, updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        user.id
      );
      await writeAudit(db, {
        tenantId: user.tenant_id || DEFAULT_TENANT_ID,
        actor: user.email,
        actorRole: user.role,
        action: 'verify',
        resource: 'email',
        details: 'Email verified',
        ip: req.ip || '',
      });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/resend-verification', requireAuth, async (req, res, next) => {
    try {
      if (req.user.emailVerified) return res.json({ ok: true, alreadyVerified: true });
      const verifyToken = crypto.randomBytes(24).toString('base64url');
      await db.run(
        'UPDATE users SET email_verification_token_hash = ?, updated_at = ? WHERE id = ?',
        hashSessionToken(verifyToken),
        new Date().toISOString(),
        req.user.id
      );
      await sendEmail({
        to: req.user.email,
        subject: 'Kidney Care — Email Verification Code',
        text: `Hello ${req.user.name}, your verification code is: ${verifyToken}`,
      });
      return res.json({ ok: true, ...(isTestEnv ? { devVerificationToken: verifyToken } : {}) });
    } catch (err) {
      return next(err);
    }
  });

  // 2FA / TOTP Setup & Toggle
  router.post('/2fa/setup', requireAuth, async (req, res, next) => {
    try {
      const secret = generateTotpSecret();
      await db.run('UPDATE users SET totp_secret = ?, updated_at = ? WHERE id = ?', secret, new Date().toISOString(), req.user.id);
      const issuer = encodeURIComponent('Kidney Care');
      const label = encodeURIComponent(req.user.email);
      const otpauthUrl = `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}`;
      return res.json({ secret, otpauthUrl });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/2fa/enable', requireAuth, async (req, res, next) => {
    try {
      const code = cleanStr(req.body?.code, 12);
      const user = await db.get('SELECT totp_secret FROM users WHERE id = ?', req.user.id);
      if (!user?.totp_secret) return res.status(400).json({ error: 'Run 2FA setup first.' });
      if (!verifyTotpCode(user.totp_secret, code)) {
        return res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
      }
      await db.run('UPDATE users SET totp_enabled = 1, updated_at = ? WHERE id = ?', new Date().toISOString(), req.user.id);
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'enable',
        resource: '2fa',
        details: req.user.email,
        ip: req.ip || '',
      });
      return res.json({ ok: true, totpEnabled: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/2fa/disable', requireAuth, async (req, res, next) => {
    try {
      const password = String(req.body?.password || '');
      const user = await db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Current password is required to disable 2FA.' });
      }
      await db.run(
        'UPDATE users SET totp_enabled = 0, totp_secret = NULL, updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        req.user.id
      );
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'disable',
        resource: '2fa',
        details: req.user.email,
        ip: req.ip || '',
      });
      return res.json({ ok: true, totpEnabled: false });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
