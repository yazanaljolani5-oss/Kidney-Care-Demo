import crypto from 'node:crypto';
import express from 'express';
import { config } from '../config.js';
import {
  DEFAULT_PERMISSIONS,
  getPermissionsMap,
  invalidatePermissionsCache,
  seedClinicalCollections,
  writeAudit,
} from '../db/database.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { createCheckoutOrSwitchPlan, getTenantEntitlements } from '../services/billing.js';
import { listLocalBackups, runEncryptedBackup } from '../services/backup.js';
import { sendUpcomingAppointmentReminders } from '../services/notifications.js';
import { generateId, hashPassword } from '../utils/security.js';
import {
  cleanStr,
  enumCheck,
  hasSuspiciousPayload,
  isValidBloodPressure,
  isValidDateISO,
  isValidDurationHM,
  isValidEmail,
  isValidOptionalNumber,
  isValidPhone,
  isValidTimeHM,
  toNullableNumber,
} from '../utils/validate.js';

const COLLECTION_TABLES = {
  kcPatients_v1: 'patients',
  kcAppointments_v1: 'appointments',
  kcDoctors_v1: 'doctors',
  kcDialysisSessions_v1: 'dialysis_sessions',
  kcStaff_v1: 'staff',
  kcMachines_v1: 'machines',
  kcLabRecords_v1: 'lab_records',
  kcMedications_v1: 'medications',
};

function assertCleanFields(fields) {
  if (fields.some((v) => v && hasSuspiciousPayload(v))) {
    throw new Error('Import rejected: disallowed HTML/script payload detected.');
  }
}

export function createAdminRouter(db) {
  const router = express.Router();

  // Stripe Billing Webhook (unauthenticated, verified by Stripe-Signature when configured)
  router.post('/billing/webhook', async (req, res, next) => {
    try {
      const sig = req.get('stripe-signature') || '';
      if (config.stripeWebhookSecret) {
        if (!sig) return res.status(400).json({ error: 'Missing Stripe signature.' });
        const parts = Object.fromEntries(sig.split(',').map((kv) => kv.split('=')));
        const signedPayload = `${parts.t}.${JSON.stringify(req.body)}`;
        const expected = crypto.createHmac('sha256', config.stripeWebhookSecret).update(signedPayload).digest('hex');
        if (!parts.v1 || parts.v1 !== expected) {
          return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
        }
      }
      const event = req.body;
      const obj = event?.data?.object || {};
      const tenantId = obj?.metadata?.tenant_id;
      const planId = obj?.metadata?.plan_id;
      if (tenantId && event?.type === 'checkout.session.completed' && planId) {
        await createCheckoutOrSwitchPlan(db, { tenantId, planId });
      } else if (tenantId && event?.type === 'invoice.payment_failed') {
        await db.run('UPDATE tenant_subscriptions SET status = ?, updated_at = ? WHERE tenant_id = ?', 'past_due', new Date().toISOString(), tenantId);
      } else if (tenantId && event?.type === 'customer.subscription.deleted') {
        await db.run('UPDATE tenant_subscriptions SET status = ?, updated_at = ? WHERE tenant_id = ?', 'cancelled', new Date().toISOString(), tenantId);
      }
      return res.json({ received: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/permissions', requirePermission('permissions', 'view'), async (req, res, next) => {
    try {
      const permissions = await getPermissionsMap(db, req.user.tenantId);
      return res.json({ permissions });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/users', requirePermission('permissions', 'view'), async (req, res, next) => {
    try {
      const users = await db.all(
        `SELECT id, email, full_name AS name, role, patient_id AS patientId, doctor_id AS doctorId,
                is_active AS isActive, email_verified AS emailVerified, totp_enabled AS totpEnabled, created_at AS createdAt
         FROM users WHERE tenant_id = ? ORDER BY created_at DESC`,
        req.user.tenantId
      );
      return res.json({ users });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/users', requirePermission('permissions', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const fullName = cleanStr(req.body?.fullName || req.body?.name, 120);
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      const role = enumCheck(req.body?.role, ['admin', 'doctor', 'nurse', 'patient'], null);
      const password = String(req.body?.password || '');
      let patientId = cleanStr(req.body?.patientId, 30) || null;
      let doctorId = cleanStr(req.body?.doctorId, 30) || null;

      if (!fullName || fullName.length < 2) return res.status(400).json({ error: 'Full name is required.' });
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required.' });
      if (!role) return res.status(400).json({ error: 'Valid role (admin, doctor, nurse, patient) is required.' });
      if (hasSuspiciousPayload(fullName)) return res.status(400).json({ error: 'Invalid characters.' });
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return res.status(400).json({ error: 'Password must be at least 8 characters with letters and numbers.' });
      }
      if (await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', email)) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      if (patientId) {
        const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
        if (!pat) return res.status(400).json({ error: 'Linked patient ID does not exist.' });
      }
      if (doctorId) {
        const doc = await db.get('SELECT id FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, doctorId);
        if (!doc) return res.status(400).json({ error: 'Linked doctor ID does not exist.' });
      }

      const id = generateId('USR');
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, patient_id, doctor_id, is_active, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
        id, tenantId, email, hashPassword(password), fullName, role, patientId, doctorId, now, now
      );

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'create',
        resource: 'user',
        details: `${fullName} (${role}) · ${email}`,
        ip: req.ip || '',
      });

      return res.status(201).json({
        user: { id, email, name: fullName, role, patientId, doctorId, isActive: 1, emailVerified: 1, totpEnabled: 0, createdAt: now },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/users/:id', requirePermission('permissions', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM users WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'User account not found.' });

      const fullName = req.body?.fullName || req.body?.name ? cleanStr(req.body.fullName || req.body.name, 120) : existing.full_name;
      const role = req.body?.role ? enumCheck(req.body.role, ['admin', 'doctor', 'nurse', 'patient'], null) : existing.role;
      const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;
      const patientId = req.body?.patientId !== undefined ? (cleanStr(req.body.patientId, 30) || null) : existing.patient_id;
      const doctorId = req.body?.doctorId !== undefined ? (cleanStr(req.body.doctorId, 30) || null) : existing.doctor_id;
      const newPassword = req.body?.password ? String(req.body.password) : '';

      if (!fullName || fullName.length < 2) return res.status(400).json({ error: 'Full name is required.' });
      if (!role) return res.status(400).json({ error: 'Invalid role.' });
      if (hasSuspiciousPayload(fullName)) return res.status(400).json({ error: 'Invalid characters.' });
      if (id === req.user.id && isActive === 0) {
        return res.status(400).json({ error: 'You cannot disable your own active administrator account.' });
      }
      if (newPassword && (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))) {
        return res.status(400).json({ error: 'New password must be 8+ characters with letters and numbers.' });
      }
      if (patientId) {
        const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
        if (!pat) return res.status(400).json({ error: 'Linked patient ID does not exist.' });
      }
      if (doctorId) {
        const doc = await db.get('SELECT id FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, doctorId);
        if (!doc) return res.status(400).json({ error: 'Linked doctor ID does not exist.' });
      }

      const now = new Date().toISOString();
      const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;
      const shouldRevokeSessions = !isActive || Boolean(newPassword) || role !== existing.role;

      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE users SET full_name = ?, role = ?, is_active = ?, patient_id = ?, doctor_id = ?, password_hash = ?, updated_at = ?
           WHERE tenant_id = ? AND id = ?`,
          fullName, role, isActive, patientId, doctorId, passwordHash, now, tenantId, id
        );
        if (shouldRevokeSessions) {
          await tx.run('DELETE FROM sessions WHERE user_id = ?', id);
        }
      });

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'edit',
        resource: 'user',
        details: `${existing.email} · active=${isActive} · role=${role}${newPassword ? ' · password_reset' : ''}`,
        ip: req.ip || '',
      });

      return res.json({
        user: {
          id,
          email: existing.email,
          name: fullName,
          role,
          patientId,
          doctorId,
          isActive,
          emailVerified: existing.email_verified,
          totpEnabled: existing.totp_enabled,
          createdAt: existing.created_at,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/users/:id', requirePermission('permissions', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      if (id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account.' });
      const existing = await db.get('SELECT id, email FROM users WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'User not found.' });
      await db.run('DELETE FROM users WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'delete',
        resource: 'user',
        details: existing.email,
        ip: req.ip || '',
      });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/database/backups', requirePermission('database', 'export'), (_req, res) => {
    return res.json({ backups: listLocalBackups(), s3Configured: Boolean(config.s3Endpoint && config.s3Bucket) });
  });

  router.post('/database/backup-now', requirePermission('database', 'export'), async (req, res, next) => {
    try {
      const result = await runEncryptedBackup(db);
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'backup',
        resource: 'database',
        details: `${result.destination}: ${result.fileName}`,
        ip: req.ip || '',
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.put('/permissions/:role', requirePermission('permissions', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const role = String(req.params.role || '');
      if (!['doctor', 'nurse', 'patient'].includes(role)) {
        return res.status(400).json({ error: 'Only doctor, nurse, and patient permissions can be modified.' });
      }
      const incoming = req.body?.permissions;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        return res.status(400).json({ error: 'Invalid permissions payload.' });
      }
      const validResources = Object.keys(DEFAULT_PERMISSIONS.admin);
      const sanitized = {};
      for (const [resKey, actions] of Object.entries(incoming)) {
        if (!validResources.includes(resKey) || !Array.isArray(actions)) continue;
        const cleanActions = actions.filter((a) => ['view', 'create', 'edit', 'delete', 'cancel', 'export', 'import', 'reset'].includes(a));
        if (cleanActions.length) sanitized[resKey] = cleanActions;
      }

      await db.run(
        `INSERT INTO role_permissions (tenant_id, role, permissions_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(tenant_id, role) DO UPDATE SET permissions_json = excluded.permissions_json, updated_at = excluded.updated_at`,
        tenantId,
        role,
        JSON.stringify(sanitized),
        new Date().toISOString()
      );
      invalidatePermissionsCache(db, tenantId);

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'edit',
        resource: 'permissions',
        details: role,
        ip: req.ip || '',
      });

      const permissions = await getPermissionsMap(db, tenantId);
      return res.json({ permissions });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/audit', requirePermission('database', 'view'), async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, parseInt(req.query?.limit, 10) || 60));
      const offset = Math.max(0, parseInt(req.query?.offset, 10) || 0);
      const rows = await db.all(
        'SELECT id, actor, actor_role AS actorRole, action, resource, details, created_at AS time FROM audit_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
        req.user.tenantId,
        limit,
        offset
      );
      return res.json({ logs: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/database/summary', requirePermission('database', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const counts = {};
      for (const [key, table] of Object.entries(COLLECTION_TABLES)) {
        const row = await db.get(`SELECT COUNT(*) AS c FROM ${table} WHERE tenant_id = ?`, tenantId);
        counts[key] = Number(row?.c || 0);
      }
      counts.contactMessages = Number((await db.get('SELECT COUNT(*) AS c FROM contact_messages WHERE tenant_id = ?', tenantId))?.c || 0);
      counts.users = Number((await db.get('SELECT COUNT(*) AS c FROM users WHERE tenant_id = ?', tenantId))?.c || 0);
      return res.json({ counts, engine: db.engine });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/database/export', requirePermission('database', 'export'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const data = {
        kcPatients_v1: await db.all('SELECT id, name, email, phone, doctor_id AS doctorId, doctor, status, schedule, vascular_access AS vascularAccess, notes FROM patients WHERE tenant_id = ?', tenantId),
        kcDoctors_v1: await db.all('SELECT id, name, specialty, phone, email, room, status FROM doctors WHERE tenant_id = ?', tenantId),
        kcAppointments_v1: await db.all('SELECT id, date, time, duration, patient, patient_id AS patientId, doctor_id AS doctorId, doctor, chair, type, status, notes FROM appointments WHERE tenant_id = ?', tenantId),
        kcDialysisSessions_v1: await db.all('SELECT id, date, start, duration, patient, patient_id AS patientId, doctor_id AS doctorId, doctor, chair, status, pre_weight AS preWeight, post_weight AS postWeight, fluid_removed AS fluidRemoved, notes FROM dialysis_sessions WHERE tenant_id = ?', tenantId),
        kcStaff_v1: await db.all('SELECT id, name, role, department, phone, email, status FROM staff WHERE tenant_id = ?', tenantId),
        kcMachines_v1: await db.all('SELECT id, model, chair, room, status, last_maintenance AS lastMaintenance, next_maintenance AS nextMaintenance, notes FROM machines WHERE tenant_id = ?', tenantId),
        kcLabRecords_v1: await db.all('SELECT id, patient_id AS patientId, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes FROM lab_records WHERE tenant_id = ?', tenantId),
        kcMedications_v1: await db.all('SELECT id, patient_id AS patientId, name, dose, time, status, note FROM medications WHERE tenant_id = ?', tenantId),
        rolePermissions: await db.all('SELECT role, permissions_json AS permissionsJson, updated_at AS updatedAt FROM role_permissions WHERE tenant_id = ?', tenantId),
        contactMessages: await db.all('SELECT id, name, email, phone, subject, message, lang, status, created_at AS createdAt FROM contact_messages WHERE tenant_id = ?', tenantId),
        users: await db.all('SELECT id, email, full_name AS name, role, patient_id AS patientId, doctor_id AS doctorId, is_active AS isActive, email_verified AS emailVerified, created_at AS createdAt FROM users WHERE tenant_id = ?', tenantId),
        specialistsDirectory: await db.all('SELECT * FROM specialists_directory WHERE tenant_id = ?', tenantId),
        centersDirectory: await db.all('SELECT * FROM centers_directory WHERE tenant_id = ?', tenantId),
        patientConsents: await db.all('SELECT id, user_id AS userId, patient_id AS patientId, terms_version AS termsVersion, privacy_version AS privacyVersion, accepted_at AS acceptedAt FROM patient_consents WHERE tenant_id = ?', tenantId),
        auditLogs: await db.all('SELECT id, actor, actor_role AS actorRole, action, resource, details, created_at AS createdAt FROM audit_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 500', tenantId),
      };

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'export',
        resource: 'database',
        details: 'Full JSON backup (clinical + governance)',
        ip: req.ip || '',
      });

      return res.json({
        app: 'Kidney Care',
        version: '2.0.0',
        tenantId,
        exportedAt: new Date().toISOString(),
        data,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/database/import', requirePermission('database', 'import'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const payload = req.body?.data;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return res.status(400).json({ error: 'Invalid backup JSON format.' });
      }
      const now = new Date().toISOString();
      let importedCollections = 0;

      await db.transaction(async (tx) => {
        if (Array.isArray(payload.kcDoctors_v1)) {
          importedCollections++;
          for (const d of payload.kcDoctors_v1) {
            const id = cleanStr(d?.id, 30);
            const name = cleanStr(d?.name, 120);
            if (!id || !name) throw new Error('Invalid doctor record in backup.');
            const specialty = cleanStr(d?.specialty, 120) || 'Nephrology';
            const phone = cleanStr(d?.phone, 30) || 'Not recorded';
            const email = cleanStr(d?.email, 160) || 'Not recorded';
            const room = cleanStr(d?.room, 80) || 'Not assigned';
            const status = enumCheck(d?.status, ['Available', 'On leave'], 'Available');
            if (email !== 'Not recorded' && !isValidEmail(email)) throw new Error(`Invalid doctor email for ${id}`);
            if (!isValidPhone(phone)) throw new Error(`Invalid doctor phone for ${id}`);
            assertCleanFields([id, name, specialty, room]);

            await tx.run(
              `INSERT INTO doctors (id, tenant_id, name, specialty, phone, email, room, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name, specialty = excluded.specialty, phone = excluded.phone,
                 email = excluded.email, room = excluded.room, status = excluded.status, updated_at = excluded.updated_at`,
              id, tenantId, name, specialty, phone, email, room, status, now, now
            );
          }
        }

        if (Array.isArray(payload.kcPatients_v1)) {
          importedCollections++;
          for (const p of payload.kcPatients_v1) {
            const id = cleanStr(p?.id, 30);
            const name = cleanStr(p?.name, 120);
            if (!id || !name || !/^[A-Za-z0-9_-]{2,30}$/.test(id)) throw new Error(`Invalid patient record: ${id || 'missing id'}`);
            const email = cleanStr(p?.email, 160) || 'Not recorded';
            const phone = cleanStr(p?.phone, 30) || 'Not recorded';
            const doctor = cleanStr(p?.doctor, 120) || 'Not assigned';
            const doctorId = cleanStr(p?.doctorId, 30) || null;
            const status = enumCheck(p?.status, ['Active', 'Review', 'Paused'], 'Active');
            const schedule = cleanStr(p?.schedule, 120) || 'Not scheduled';
            const vascularAccess = cleanStr(p?.vascularAccess, 120) || 'Not recorded';
            const notes = cleanStr(p?.notes, 500);
            if (email !== 'Not recorded' && !isValidEmail(email)) throw new Error(`Invalid patient email for ${id}`);
            if (!isValidPhone(phone)) throw new Error(`Invalid patient phone for ${id}`);
            assertCleanFields([name, doctor, schedule, vascularAccess, notes]);

            await tx.run(
              `INSERT INTO patients (id, tenant_id, name, email, phone, doctor_id, doctor, status, schedule, vascular_access, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name, email = excluded.email, phone = excluded.phone,
                 doctor_id = excluded.doctor_id, doctor = excluded.doctor, status = excluded.status,
                 schedule = excluded.schedule, vascular_access = excluded.vascular_access, notes = excluded.notes,
                 updated_at = excluded.updated_at`,
              id, tenantId, name, email, phone, doctorId, doctor, status, schedule, vascularAccess, notes, now, now
            );
          }
        }

        if (Array.isArray(payload.kcStaff_v1)) {
          importedCollections++;
          for (const s of payload.kcStaff_v1) {
            const id = cleanStr(s?.id, 30);
            const name = cleanStr(s?.name, 120);
            if (!id || !name) throw new Error('Invalid staff record in backup.');
            const role = enumCheck(s?.role, ['Nurse', 'Technician', 'Administrator'], 'Nurse');
            const department = cleanStr(s?.department, 120);
            const phone = cleanStr(s?.phone, 30);
            const email = cleanStr(s?.email, 160);
            const status = enumCheck(s?.status, ['Active', 'On leave'], 'Active');
            if (email && !isValidEmail(email)) throw new Error(`Invalid staff email for ${id}`);
            if (!isValidPhone(phone)) throw new Error(`Invalid staff phone for ${id}`);
            assertCleanFields([id, name, department]);

            await tx.run(
              `INSERT INTO staff (id, tenant_id, name, role, department, phone, email, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name, role = excluded.role, department = excluded.department,
                 phone = excluded.phone, email = excluded.email, status = excluded.status, updated_at = excluded.updated_at`,
              id, tenantId, name, role, department, phone, email, status, now, now
            );
          }
        }

        if (Array.isArray(payload.kcMachines_v1)) {
          importedCollections++;
          for (const m of payload.kcMachines_v1) {
            const id = cleanStr(m?.id, 30);
            const model = cleanStr(m?.model, 120);
            if (!id || !model) throw new Error('Invalid machine record in backup.');
            const chair = cleanStr(m?.chair, 30);
            const room = cleanStr(m?.room, 80);
            const status = enumCheck(m?.status, ['Available', 'In Use', 'Maintenance', 'Offline'], 'Available');
            const lastMaintenance = cleanStr(m?.lastMaintenance, 20);
            const nextMaintenance = cleanStr(m?.nextMaintenance, 20);
            const notes = cleanStr(m?.notes, 500);
            if (lastMaintenance && !isValidDateISO(lastMaintenance)) throw new Error(`Invalid machine maintenance date for ${id}`);
            if (nextMaintenance && !isValidDateISO(nextMaintenance)) throw new Error(`Invalid machine maintenance date for ${id}`);
            assertCleanFields([id, model, chair, room, notes]);

            await tx.run(
              `INSERT INTO machines (id, tenant_id, model, chair, room, status, last_maintenance, next_maintenance, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 model = excluded.model, chair = excluded.chair, room = excluded.room, status = excluded.status,
                 last_maintenance = excluded.last_maintenance, next_maintenance = excluded.next_maintenance,
                 notes = excluded.notes, updated_at = excluded.updated_at`,
              id, tenantId, model, chair, room, status, lastMaintenance, nextMaintenance, notes, now, now
            );
          }
        }

        if (Array.isArray(payload.kcAppointments_v1)) {
          importedCollections++;
          for (const a of payload.kcAppointments_v1) {
            const id = cleanStr(a?.id, 40);
            const patientName = cleanStr(a?.patient, 120);
            const date = cleanStr(a?.date, 20);
            const time = cleanStr(a?.time, 10);
            const duration = cleanStr(a?.duration, 10) || '01:00';
            if (!id || !patientName || !isValidDateISO(date) || !isValidTimeHM(time) || !isValidDurationHM(duration)) {
              throw new Error(`Invalid appointment record: ${id || 'unknown'}`);
            }
            const doctor = cleanStr(a?.doctor, 120) || 'Dr. Ahmad';
            const chair = cleanStr(a?.chair, 30) || 'C-01';
            const type = enumCheck(a?.type, ['Dialysis', 'Doctor review', 'Consultation'], 'Dialysis');
            const status = enumCheck(a?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], 'Scheduled');
            const notes = cleanStr(a?.notes, 500);
            assertCleanFields([id, patientName, doctor, chair, notes]);

            const pat = await tx.get('SELECT id FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, cleanStr(a?.patientId, 30), patientName);
            await tx.run(
              `INSERT INTO appointments (id, tenant_id, date, time, duration, patient, patient_id, doctor_id, doctor, chair, type, status, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 date = excluded.date, time = excluded.time, duration = excluded.duration, patient = excluded.patient,
                 patient_id = excluded.patient_id, doctor = excluded.doctor, chair = excluded.chair,
                 type = excluded.type, status = excluded.status, notes = excluded.notes, updated_at = excluded.updated_at`,
              id, tenantId, date, time, duration, patientName, pat?.id || null, cleanStr(a?.doctorId, 30) || null, doctor, chair, type, status, notes, now, now
            );
          }
        }

        if (Array.isArray(payload.kcDialysisSessions_v1)) {
          importedCollections++;
          for (const ds of payload.kcDialysisSessions_v1) {
            const id = cleanStr(ds?.id, 40);
            const date = cleanStr(ds?.date, 20);
            const start = cleanStr(ds?.start, 10);
            const duration = cleanStr(ds?.duration, 10) || '02:30';
            if (!id || !isValidDateISO(date) || !isValidTimeHM(start) || !isValidDurationHM(duration)) {
              throw new Error(`Invalid dialysis session record: ${id || 'unknown'}`);
            }
            const patientName = cleanStr(ds?.patient, 120);
            const doctor = cleanStr(ds?.doctor, 120);
            const chair = cleanStr(ds?.chair, 30) || 'C-01';
            const status = enumCheck(ds?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], 'Scheduled');
            const notes = cleanStr(ds?.notes, 500);
            if (!isValidOptionalNumber(ds?.preWeight, 15, 350) || !isValidOptionalNumber(ds?.postWeight, 15, 350) || !isValidOptionalNumber(ds?.fluidRemoved, 0, 15)) {
              throw new Error(`Invalid numeric measurement in dialysis session ${id}`);
            }
            assertCleanFields([id, patientName, doctor, chair, notes]);

            const pat = await tx.get('SELECT id FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, cleanStr(ds?.patientId, 30), patientName);
            await tx.run(
              `INSERT INTO dialysis_sessions (id, tenant_id, date, start, duration, patient, patient_id, doctor_id, doctor, chair, status, pre_weight, post_weight, fluid_removed, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 date = excluded.date, start = excluded.start, duration = excluded.duration, patient = excluded.patient,
                 patient_id = excluded.patient_id, doctor = excluded.doctor, chair = excluded.chair, status = excluded.status,
                 pre_weight = excluded.pre_weight, post_weight = excluded.post_weight, fluid_removed = excluded.fluid_removed,
                 notes = excluded.notes, updated_at = excluded.updated_at`,
              id, tenantId, date, start, duration, patientName, pat?.id || null, cleanStr(ds?.doctorId, 30) || null, doctor, chair, status,
              toNullableNumber(ds?.preWeight), toNullableNumber(ds?.postWeight), toNullableNumber(ds?.fluidRemoved), notes, now, now
            );
          }
        }

        if (Array.isArray(payload.kcLabRecords_v1)) {
          importedCollections++;
          for (const l of payload.kcLabRecords_v1) {
            const id = cleanStr(l?.id, 40);
            const patientId = cleanStr(l?.patientId, 30);
            const date = cleanStr(l?.date, 20);
            if (!id || !patientId || !isValidDateISO(date)) throw new Error(`Invalid lab record: ${id || 'unknown'}`);
            const pat = await tx.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
            if (!pat) continue;
            if (!isValidOptionalNumber(l?.creatinine, 0, 50) || !isValidOptionalNumber(l?.egfr, 0, 200) ||
                !isValidOptionalNumber(l?.potassium, 1, 12) || !isValidOptionalNumber(l?.sodium, 90, 180) ||
                !isValidOptionalNumber(l?.phosphate, 0.5, 25) || !isValidOptionalNumber(l?.weight, 15, 350)) {
              throw new Error(`Invalid lab numeric values in ${id}`);
            }
            const bp = cleanStr(l?.bp, 20);
            if (!isValidBloodPressure(bp)) throw new Error(`Invalid BP format in lab ${id}`);
            const notes = cleanStr(l?.notes, 500);
            assertCleanFields([id, notes]);

            await tx.run(
              `INSERT INTO lab_records (id, tenant_id, patient_id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 patient_id = excluded.patient_id, date = excluded.date, creatinine = excluded.creatinine,
                 egfr = excluded.egfr, potassium = excluded.potassium, sodium = excluded.sodium,
                 phosphate = excluded.phosphate, weight = excluded.weight, bp = excluded.bp,
                 notes = excluded.notes, updated_at = excluded.updated_at`,
              id, tenantId, pat.id, date, toNullableNumber(l?.creatinine), toNullableNumber(l?.egfr),
              toNullableNumber(l?.potassium), toNullableNumber(l?.sodium), toNullableNumber(l?.phosphate),
              toNullableNumber(l?.weight), bp, notes, now, now
            );
          }
        }

        if (Array.isArray(payload.kcMedications_v1)) {
          importedCollections++;
          for (const med of payload.kcMedications_v1) {
            const id = cleanStr(med?.id, 40);
            const patientId = cleanStr(med?.patientId, 30);
            const name = cleanStr(med?.name, 140);
            if (!id || !patientId || !name) throw new Error(`Invalid medication record: ${id || 'unknown'}`);
            const pat = await tx.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
            if (!pat) continue;
            const dose = cleanStr(med?.dose, 80);
            const time = cleanStr(med?.time, 80);
            const status = enumCheck(med?.status, ['Active', 'Stopped'], 'Active');
            const note = cleanStr(med?.note, 500);
            assertCleanFields([id, name, dose, time, note]);

            await tx.run(
              `INSERT INTO medications (id, tenant_id, patient_id, name, dose, time, status, note, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 patient_id = excluded.patient_id, name = excluded.name, dose = excluded.dose,
                 time = excluded.time, status = excluded.status, note = excluded.note, updated_at = excluded.updated_at`,
              id, tenantId, pat.id, name, dose, time, status, note, now, now
            );
          }
        }

        if (!importedCollections) {
          throw new Error('No recognized collections in backup.');
        }
      });

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'import',
        resource: 'database',
        details: `${importedCollections} collections upserted safely`,
        ip: req.ip || '',
      });

      return res.json({ ok: true, importedCollections });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Import failed.' });
    }
  });

  router.post('/database/reset', requirePermission('database', 'reset'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      await seedClinicalCollections(db, true, tenantId);
      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'reset',
        resource: 'database',
        details: 'Starter clinical dataset restored',
        ip: req.ip || '',
      });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/database/backups', requirePermission('database', 'export'), (_req, res) => {
    return res.json({ backups: listLocalBackups(), s3Configured: Boolean(config.s3Endpoint && config.s3Bucket) });
  });

  router.post('/database/backup-now', requirePermission('database', 'export'), async (req, res, next) => {
    try {
      const result = await runEncryptedBackup(db);
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'backup',
        resource: 'database',
        details: `${result.destination}: ${result.fileName}`,
        ip: req.ip || '',
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  // ==================== BILLING & SUBSCRIPTIONS ====================
  router.get('/billing/plans', requireAuth, async (_req, res, next) => {
    try {
      const plans = await db.all('SELECT * FROM subscription_plans ORDER BY price_monthly_usd ASC');
      return res.json({
        plans: plans.map((p) => ({
          id: p.id,
          name: p.name,
          nameAr: p.name_ar,
          priceMonthlyUsd: Number(p.price_monthly_usd),
          maxPatients: Number(p.max_patients),
          maxMachines: Number(p.max_machines),
          maxStaff: Number(p.max_staff),
          aiEnabled: Boolean(p.ai_enabled),
          features: (() => {
            try { return JSON.parse(p.features_json); } catch { return []; }
          })(),
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/billing/subscription', requirePermission('billing', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const subscription = await getTenantEntitlements(db, tenantId);
      const usage = {
        patients: Number((await db.get('SELECT COUNT(*) AS c FROM patients WHERE tenant_id = ?', tenantId))?.c || 0),
        machines: Number((await db.get('SELECT COUNT(*) AS c FROM machines WHERE tenant_id = ?', tenantId))?.c || 0),
        staff: Number((await db.get('SELECT COUNT(*) AS c FROM staff WHERE tenant_id = ?', tenantId))?.c || 0),
      };
      return res.json({ subscription, usage });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/billing/checkout', requirePermission('billing', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const planId = cleanStr(req.body?.planId, 30);
      const licenseKey = cleanStr(req.body?.licenseKey, 120);
      const result = await createCheckoutOrSwitchPlan(db, { tenantId, planId, licenseKey });
      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'billing',
        resource: 'subscription',
        details: `${planId} (${result.provider})`,
        ip: req.ip || '',
      });
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // ==================== NOTIFICATIONS & APPOINTMENT REMINDERS ====================
  router.get('/notifications', requireAuth, async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const rows =
        req.user.role === 'admin'
          ? await db.all('SELECT * FROM notifications WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50', tenantId)
          : await db.all(
              'SELECT * FROM notifications WHERE tenant_id = ? AND (user_id = ? OR recipient_email = ?) ORDER BY created_at DESC LIMIT 50',
              tenantId,
              req.user.id,
              req.user.email
            );
      return res.json({ notifications: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/notifications/send-reminders', requirePermission('appointments', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const sent = await sendUpcomingAppointmentReminders(db, tenantId);

      await writeAudit(db, {
        tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'remind',
        resource: 'notifications',
        details: `${sent} appointment reminder(s) queued`,
        ip: req.ip || '',
      });

      return res.json({ ok: true, remindersSent: sent });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/notifications/:id', requireAuth, async (req, res, next) => {
    try {
      const id = cleanStr(req.params.id, 40);
      const status = enumCheck(req.body?.status, ['read', 'unread'], 'read');
      await db.run(
        'UPDATE notifications SET status = ? WHERE tenant_id = ? AND id = ?',
        status,
        req.user.tenantId,
        id
      );
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
