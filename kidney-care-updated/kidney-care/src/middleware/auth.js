import crypto from 'node:crypto';
import { hashSessionToken } from '../utils/security.js';
import { DEFAULT_TENANT_ID, getPermissionsMap } from '../db/database.js';

export const SESSION_COOKIE = 'kc_session';
export const CSRF_COOKIE = 'kc_csrf';

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function attachAuthMiddleware(db) {
  return function authContext(req, _res, next) {
    (async () => {
      req.user = null;
      req.permissions = {};
      req.sessionCsrfToken = '';
      const token = req.cookies?.[SESSION_COOKIE];
      if (!token) return;

      const tokenHash = hashSessionToken(token);
      const row = await db.get(
        `SELECT u.id, u.tenant_id, u.email, u.full_name, u.role, u.patient_id, u.doctor_id,
                u.is_active, u.email_verified, u.totp_enabled,
                s.csrf_token, s.expires_at,
                t.name AS tenant_name, t.status AS tenant_status, t.onboarding_completed
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN tenants t ON t.id = u.tenant_id
         WHERE s.token_hash = ?`,
        tokenHash
      );

      if (!row || !row.is_active || row.tenant_status === 'suspended') return;
      if (new Date(row.expires_at).getTime() <= Date.now()) {
        await db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
        return;
      }

      const tenantId = row.tenant_id || DEFAULT_TENANT_ID;
      const permsMap = await getPermissionsMap(db, tenantId);
      req.user = {
        id: row.id,
        tenantId,
        tenantName: row.tenant_name || 'Kidney Care Center',
        onboardingCompleted: Boolean(row.onboarding_completed),
        email: row.email,
        name: row.full_name,
        role: row.role,
        patientId: row.patient_id,
        doctorId: row.doctor_id || null,
        emailVerified: Boolean(row.email_verified),
        totpEnabled: Boolean(row.totp_enabled),
      };
      req.permissions = permsMap[row.role] || {};
      req.sessionTokenHash = tokenHash;
      req.sessionCsrfToken = row.csrf_token || '';
    })().then(() => next(), next);
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  return next();
}

export function requirePermission(resource, action = 'view') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const allowed = req.permissions?.[resource];
    if (!Array.isArray(allowed) || !allowed.includes(action)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

/**
 * Verify X-Requested-With on all mutating API calls and session-bound CSRF token when authenticated.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path === '/billing/webhook' || req.path === '/v1/billing/webhook') return next();

  const xrw = req.get('x-requested-with');
  if (xrw !== 'KidneyCare') {
    return res.status(403).json({ error: 'CSRF protection: missing X-Requested-With header.' });
  }

  if (req.user && req.sessionCsrfToken) {
    const headerToken = req.get('x-csrf-token') || '';
    if (!timingSafeEqualStr(headerToken, req.sessionCsrfToken)) {
      return res.status(403).json({ error: 'CSRF protection: invalid or missing session CSRF token.' });
    }
  }
  return next();
}

export async function getVisiblePatientIds(db, user) {
  if (!user) return [];
  const tenantId = user.tenantId || DEFAULT_TENANT_ID;
  if (user.role === 'admin' || user.role === 'nurse') return null;
  if (user.role === 'patient') {
    const rows = await db.all(
      'SELECT id FROM patients WHERE tenant_id = ? AND (LOWER(email) = LOWER(?) OR id = ?)',
      tenantId,
      user.email,
      user.patientId || ''
    );
    return rows.map((r) => r.id);
  }
  if (user.role === 'doctor') {
    const rows = await db.all(
      'SELECT id FROM patients WHERE tenant_id = ? AND (doctor_id = ? OR LOWER(doctor) = LOWER(?))',
      tenantId,
      user.doctorId || '',
      user.name
    );
    return rows.map((r) => r.id);
  }
  return [];
}

export async function canUserAccessPatient(db, user, patientIdOrName) {
  if (!user) return false;
  const tenantId = user.tenantId || DEFAULT_TENANT_ID;
  if (user.role === 'admin' || user.role === 'nurse') {
    if (!patientIdOrName) return true;
    const pat = await db.get(
      'SELECT id FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)',
      tenantId,
      patientIdOrName,
      patientIdOrName
    );
    return !!pat;
  }
  const visible = await getVisiblePatientIds(db, user);
  if (visible === null) return true;
  if (!patientIdOrName) return false;
  if (visible.includes(patientIdOrName)) return true;
  const pat = await db.get(
    'SELECT id FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)',
    tenantId,
    patientIdOrName,
    patientIdOrName
  );
  return !!(pat && visible.includes(pat.id));
}
