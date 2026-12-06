import express from 'express';
import { writeAudit } from '../db/database.js';
import { canUserAccessPatient, getVisiblePatientIds, requireAuth, requirePermission } from '../middleware/auth.js';
import { checkQuota } from '../services/billing.js';
import { generateId } from '../utils/security.js';
import {
  cleanStr,
  durationToMinutes,
  enumCheck,
  hasSuspiciousPayload,
  intervalsOverlap,
  isValidBloodPressure,
  isValidDateISO,
  isValidDurationHM,
  isValidEmail,
  isValidOptionalNumber,
  isValidPhone,
  isValidTimeHM,
  toNullableNumber,
} from '../utils/validate.js';

function bad(res, msg) {
  return res.status(400).json({ error: msg });
}

function parsePagination(query) {
  const limit = Math.min(500, Math.max(1, parseInt(query?.limit, 10) || 200));
  const offset = Math.max(0, parseInt(query?.offset, 10) || 0);
  const search = cleanStr(query?.q || query?.search, 100).toLowerCase();
  return { limit, offset, search };
}

function buildVisibilitySql(visibleIds, col = 'patient_id') {
  if (visibleIds === null) return { clause: '', params: [] };
  if (!visibleIds.length) return { clause: ' AND 1 = 0', params: [] };
  const placeholders = visibleIds.map(() => '?').join(', ');
  return { clause: ` AND ${col} IN (${placeholders})`, params: visibleIds };
}

async function resolveDoctor(db, tenantId, { doctorId, doctorName }) {
  const cleanDocId = cleanStr(doctorId, 30);
  const cleanDocName = cleanStr(doctorName, 120);
  if (cleanDocId) {
    const doc = await db.get('SELECT id, name FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, cleanDocId);
    if (doc) return { doctorId: doc.id, doctor: doc.name };
  }
  if (cleanDocName && cleanDocName !== 'Not assigned') {
    const doc = await db.get(
      'SELECT id, name FROM doctors WHERE tenant_id = ? AND (LOWER(name) = LOWER(?) OR id = ?)',
      tenantId,
      cleanDocName,
      cleanDocName
    );
    if (doc) return { doctorId: doc.id, doctor: doc.name };
    return { doctorId: null, doctor: cleanDocName };
  }
  return { doctorId: null, doctor: 'Not assigned' };
}

async function findScheduleConflict(db, tenantId, { date, start, durationMins, chair, patientId, excludeTable, excludeId }) {
  const appts = await db.all(
    `SELECT id, time AS start, COALESCE(duration, '01:00') AS duration, chair, patient_id AS patientId
     FROM appointments WHERE tenant_id = ? AND date = ? AND status != 'Cancelled'`,
    tenantId,
    date
  );
  const sessions = await db.all(
    `SELECT id, start, COALESCE(duration, '02:30') AS duration, chair, patient_id AS patientId
     FROM dialysis_sessions WHERE tenant_id = ? AND date = ? AND status != 'Cancelled'`,
    tenantId,
    date
  );

  const checkList = [
    ...appts.map((a) => ({ ...a, table: 'appointments' })),
    ...sessions.map((s) => ({ ...s, table: 'dialysis_sessions' })),
  ];

  for (const item of checkList) {
    if (item.table === excludeTable && item.id === excludeId) continue;
    const itemDur = durationToMinutes(item.duration, item.table === 'dialysis_sessions' ? 150 : 60);
    if (!intervalsOverlap(start, durationMins, item.start, itemDur)) continue;

    if (chair && item.chair && item.chair.toLowerCase() === chair.toLowerCase()) {
      return `Chair ${chair} has an overlapping booking (${item.start}, ${item.duration}) on ${date}.`;
    }
    if (patientId && item.patientId === patientId) {
      return `This patient already has an overlapping booking (${item.start}, ${item.duration}) on ${date}.`;
    }
  }
  return null;
}

function csvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function createClinicalRouter(db) {
  const router = express.Router();
  router.use(requireAuth);

  // ==================== PATIENTS ====================
  router.get('/patients', async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      if (req.user.role !== 'patient') {
        const allowed = req.permissions?.patients;
        if (!Array.isArray(allowed) || !allowed.includes('view')) {
          return res.status(403).json({ error: 'Permission denied.' });
        }
      }
      const visible = await getVisiblePatientIds(db, req.user);
      const vis = buildVisibilitySql(visible, 'id');
      const { limit, offset, search } = parsePagination(req.query);
      const params = [tenantId, ...vis.params];
      let searchSql = '';
      if (search) {
        searchSql = ' AND (LOWER(name) LIKE ? OR LOWER(id) LIKE ? OR LOWER(email) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      const totalRow = await db.get(`SELECT COUNT(*) AS c FROM patients WHERE tenant_id = ?${vis.clause}${searchSql}`, ...params);
      const rows = await db.all(
        `SELECT id, name, email, phone, doctor_id AS doctorId, doctor, status, schedule, vascular_access AS vascularAccess, notes, is_anonymized AS isAnonymized, created_at AS createdAt, updated_at AS updatedAt
         FROM patients WHERE tenant_id = ?${vis.clause}${searchSql}
         ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      );
      return res.json({ patients: rows, total: Number(totalRow?.c || 0), limit, offset });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/patients', requirePermission('patients', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const quota = await checkQuota(db, tenantId, 'patients');
      if (!quota.allowed) return res.status(quota.status).json({ error: quota.error });

      const id = cleanStr(req.body?.id, 30);
      const name = cleanStr(req.body?.name, 120);
      const email = cleanStr(req.body?.email, 160) || 'Not recorded';
      const phone = cleanStr(req.body?.phone, 30) || 'Not recorded';
      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId,
        doctorName: req.body?.doctor,
      });
      const schedule = cleanStr(req.body?.schedule, 120) || 'Not scheduled';
      const vascularAccess = cleanStr(req.body?.vascularAccess, 120) || 'Not recorded';
      const notes = cleanStr(req.body?.notes, 500);
      const status = enumCheck(req.body?.status, ['Active', 'Review', 'Paused'], 'Active');

      if (!id || !name) return bad(res, 'Patient ID and full name are required.');
      if (!/^[A-Za-z0-9_-]{2,30}$/.test(id)) return bad(res, 'Patient ID may contain only letters, numbers, - and _.');
      if (email !== 'Not recorded' && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone number format.');
      if ([name, doctor, schedule, vascularAccess, notes].some(hasSuspiciousPayload)) {
        return bad(res, 'Input contains disallowed characters.');
      }

      const exists = await db.get('SELECT id FROM patients WHERE LOWER(id) = LOWER(?)', id);
      if (exists) return res.status(409).json({ error: 'Patient ID already exists.' });

      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO patients (id, tenant_id, name, email, phone, doctor_id, doctor, status, schedule, vascular_access, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, tenantId, name, email, phone, doctorId, doctor, status, schedule, vascularAccess, notes, now, now
      );

      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'patient', details: `${name} (${id})`, ip: req.ip });
      return res.status(201).json({ patient: { id, name, email, phone, doctorId, doctor, status, schedule, vascularAccess, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/patients/:id', requirePermission('patients', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT * FROM patients WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Patient not found.' });
      if (!(await canUserAccessPatient(db, req.user, id))) return res.status(403).json({ error: 'Access denied.' });

      const name = cleanStr(req.body?.name, 120);
      const email = cleanStr(req.body?.email, 160) || 'Not recorded';
      const phone = cleanStr(req.body?.phone, 30) || 'Not recorded';
      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId,
        doctorName: req.body?.doctor,
      });
      const schedule = cleanStr(req.body?.schedule, 120) || 'Not scheduled';
      const vascularAccess = cleanStr(req.body?.vascularAccess, 120) || 'Not recorded';
      const notes = cleanStr(req.body?.notes, 500);
      const status = enumCheck(req.body?.status, ['Active', 'Review', 'Paused'], existing.status);

      if (!name) return bad(res, 'Patient name is required.');
      if (email !== 'Not recorded' && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone number format.');
      if ([name, doctor, schedule, vascularAccess, notes].some(hasSuspiciousPayload)) {
        return bad(res, 'Input contains disallowed characters.');
      }

      const now = new Date().toISOString();
      await db.run(
        `UPDATE patients SET name = ?, email = ?, phone = ?, doctor_id = ?, doctor = ?, status = ?, schedule = ?, vascular_access = ?, notes = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
        name, email, phone, doctorId, doctor, status, schedule, vascularAccess, notes, now, tenantId, id
      );

      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'patient', details: `${name} (${id})`, ip: req.ip });
      return res.json({ patient: { id, name, email, phone, doctorId, doctor, status, schedule, vascularAccess, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/patients/:id', requirePermission('patients', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Patient not found.' });
      await db.run('DELETE FROM patients WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'patient', details: `${existing.name} (${id})`, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // GDPR / HIPAA Patient Data Export & Anonymization
  router.get('/patients/:id/export', async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const patient = await db.get('SELECT * FROM patients WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!patient) return res.status(404).json({ error: 'Patient not found.' });
      if (!(await canUserAccessPatient(db, req.user, id))) return res.status(403).json({ error: 'Access denied.' });

      const appointments = await db.all('SELECT * FROM appointments WHERE tenant_id = ? AND patient_id = ?', tenantId, id);
      const dialysisSessions = await db.all('SELECT * FROM dialysis_sessions WHERE tenant_id = ? AND patient_id = ?', tenantId, id);
      const labRecords = await db.all('SELECT * FROM lab_records WHERE tenant_id = ? AND patient_id = ?', tenantId, id);
      const medications = await db.all('SELECT * FROM medications WHERE tenant_id = ? AND patient_id = ?', tenantId, id);
      const consents = await db.all('SELECT id, terms_version AS termsVersion, privacy_version AS privacyVersion, accepted_at AS acceptedAt FROM patient_consents WHERE tenant_id = ? AND patient_id = ?', tenantId, id);

      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'export', resource: 'patient_data', details: id, ip: req.ip });
      return res.json({
        exportedAt: new Date().toISOString(),
        patient,
        appointments,
        dialysisSessions,
        labRecords,
        medications,
        consents,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/patients/:id/anonymize', requirePermission('patients', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Patient not found.' });

      const now = new Date().toISOString();
      const anonLabel = `Anonymized-${id}`;
      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE patients SET name = ?, email = 'Not recorded', phone = 'Not recorded', notes = 'Anonymized per privacy request', status = 'Paused', is_anonymized = 1, updated_at = ?
           WHERE tenant_id = ? AND id = ?`,
          anonLabel, now, tenantId, id
        );
        await tx.run('UPDATE appointments SET patient = ?, updated_at = ? WHERE tenant_id = ? AND patient_id = ?', anonLabel, now, tenantId, id);
        await tx.run('UPDATE dialysis_sessions SET patient = ?, updated_at = ? WHERE tenant_id = ? AND patient_id = ?', anonLabel, now, tenantId, id);
        await tx.run('UPDATE users SET is_active = 0, updated_at = ? WHERE tenant_id = ? AND patient_id = ?', now, tenantId, id);
        await tx.run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ? AND patient_id = ?)', tenantId, id);
      });

      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'anonymize', resource: 'patient', details: id, ip: req.ip });
      return res.json({ ok: true, id, anonymizedName: anonLabel });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== DOCTORS ====================
  router.get('/doctors', requirePermission('doctors', 'view'), async (req, res, next) => {
    try {
      const { limit, offset } = parsePagination(req.query);
      const doctors = await db.all(
        'SELECT id, name, specialty, phone, email, room, status FROM doctors WHERE tenant_id = ? ORDER BY id ASC LIMIT ? OFFSET ?',
        req.user.tenantId,
        limit,
        offset
      );
      return res.json({ doctors });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/doctors', requirePermission('doctors', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.body?.id, 30);
      const name = cleanStr(req.body?.name, 120);
      const specialty = cleanStr(req.body?.specialty, 120);
      const room = cleanStr(req.body?.room, 80) || 'Not assigned';
      const phone = cleanStr(req.body?.phone, 30) || 'Not recorded';
      const email = cleanStr(req.body?.email, 160) || 'Not recorded';
      const status = enumCheck(req.body?.status, ['Available', 'On leave'], 'Available');

      if (!id || !name || !specialty) return bad(res, 'Doctor ID, name, and specialty are required.');
      if (email !== 'Not recorded' && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone format.');
      if ([name, specialty, room].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      if (await db.get('SELECT id FROM doctors WHERE LOWER(id) = LOWER(?)', id)) return res.status(409).json({ error: 'Doctor ID already exists.' });

      const now = new Date().toISOString();
      await db.run(
        'INSERT INTO doctors (id, tenant_id, name, specialty, phone, email, room, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, tenantId, name, specialty, phone, email, room, status, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'doctor', details: `${name} (${id})`, ip: req.ip });
      return res.status(201).json({ doctor: { id, name, specialty, phone, email, room, status } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/doctors/:id', requirePermission('doctors', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT * FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Doctor not found.' });

      const name = cleanStr(req.body?.name, 120);
      const specialty = cleanStr(req.body?.specialty, 120);
      const room = cleanStr(req.body?.room, 80) || 'Not assigned';
      const phone = cleanStr(req.body?.phone, 30) || 'Not recorded';
      const email = cleanStr(req.body?.email, 160) || 'Not recorded';
      const status = enumCheck(req.body?.status, ['Available', 'On leave'], existing.status);

      if (!name || !specialty) return bad(res, 'Doctor name and specialty are required.');
      if (email !== 'Not recorded' && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone format.');
      if ([name, specialty, room].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      await db.run(
        'UPDATE doctors SET name = ?, specialty = ?, phone = ?, email = ?, room = ?, status = ?, updated_at = ? WHERE tenant_id = ? AND id = ?',
        name, specialty, phone, email, room, status, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'doctor', details: `${name} (${id})`, ip: req.ip });
      return res.json({ doctor: { id, name, specialty, phone, email, room, status } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/doctors/:id', requirePermission('doctors', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT id, name FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Doctor not found.' });
      await db.run('DELETE FROM doctors WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'doctor', details: `${existing.name} (${id})`, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== APPOINTMENTS ====================
  router.get('/appointments', requirePermission('appointments', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const visible = await getVisiblePatientIds(db, req.user);
      const vis = buildVisibilitySql(visible, 'patient_id');
      const { limit, offset } = parsePagination(req.query);
      const rows = await db.all(
        `SELECT id, date, time, COALESCE(duration, '01:00') AS duration, patient, patient_id AS patientId, doctor_id AS doctorId, doctor, chair, type, status, notes
         FROM appointments WHERE tenant_id = ?${vis.clause} ORDER BY date ASC, time ASC LIMIT ? OFFSET ?`,
        tenantId,
        ...vis.params,
        limit,
        offset
      );
      return res.json({ appointments: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/appointments', requirePermission('appointments', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('AP');
      const patientInput = cleanStr(req.body?.patientId || req.body?.patient, 120);
      const pat = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, patientInput, patientInput);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied for this patient.' });

      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId,
        doctorName: req.body?.doctor || 'Dr. Ahmad',
      });
      const date = cleanStr(req.body?.date, 20);
      const time = cleanStr(req.body?.time, 10);
      const duration = cleanStr(req.body?.duration, 10) || '01:00';
      const chair = cleanStr(req.body?.chair, 30);
      const type = enumCheck(req.body?.type, ['Dialysis', 'Doctor review', 'Consultation'], 'Dialysis');
      const status = enumCheck(req.body?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], 'Scheduled');
      const notes = cleanStr(req.body?.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid date (YYYY-MM-DD) is required.');
      if (!isValidTimeHM(time)) return bad(res, 'Valid time (HH:MM) is required.');
      if (!isValidDurationHM(duration)) return bad(res, 'Valid duration (HH:MM between 00:15 and 12:00) is required.');
      if (!chair) return bad(res, 'Chair is required.');
      if ([doctor, chair, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      if (status !== 'Cancelled') {
        const conflict = await findScheduleConflict(db, tenantId, {
          date,
          start: time,
          durationMins: durationToMinutes(duration, 60),
          chair,
          patientId: pat.id,
          excludeTable: null,
          excludeId: null,
        });
        if (conflict) return res.status(409).json({ error: conflict });
      }

      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO appointments (id, tenant_id, date, time, duration, patient, patient_id, doctor_id, doctor, chair, type, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, tenantId, date, time, duration, pat.name, pat.id, doctorId, doctor, chair, type, status, notes, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'appointment', details: `${pat.name} · ${date} ${time} · ${chair}`, ip: req.ip });
      return res.status(201).json({ appointment: { id, date, time, duration, patient: pat.name, patientId: pat.id, doctorId, doctor, chair, type, status, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/appointments/:id', requirePermission('appointments', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM appointments WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Appointment not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id || existing.patient))) return res.status(403).json({ error: 'Access denied.' });

      const patientInput = cleanStr(req.body?.patientId || req.body?.patient || existing.patient_id || existing.patient, 120);
      const pat = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, patientInput, patientInput);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied for this patient.' });

      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId ?? existing.doctor_id,
        doctorName: req.body?.doctor || existing.doctor,
      });
      const date = cleanStr(req.body?.date, 20) || existing.date;
      const time = cleanStr(req.body?.time, 10) || existing.time;
      const duration = cleanStr(req.body?.duration, 10) || existing.duration || '01:00';
      const chair = cleanStr(req.body?.chair, 30) || existing.chair;
      const type = enumCheck(req.body?.type, ['Dialysis', 'Doctor review', 'Consultation'], existing.type);
      const status = enumCheck(req.body?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], existing.status);
      const notes = cleanStr(req.body?.notes ?? existing.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid date (YYYY-MM-DD) is required.');
      if (!isValidTimeHM(time)) return bad(res, 'Valid time (HH:MM) is required.');
      if (!isValidDurationHM(duration)) return bad(res, 'Valid duration (HH:MM) is required.');
      if ([doctor, chair, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      if (status !== 'Cancelled') {
        const conflict = await findScheduleConflict(db, tenantId, {
          date,
          start: time,
          durationMins: durationToMinutes(duration, 60),
          chair,
          patientId: pat.id,
          excludeTable: 'appointments',
          excludeId: id,
        });
        if (conflict) return res.status(409).json({ error: conflict });
      }

      await db.run(
        `UPDATE appointments SET date = ?, time = ?, duration = ?, patient = ?, patient_id = ?, doctor_id = ?, doctor = ?, chair = ?, type = ?, status = ?, notes = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
        date, time, duration, pat.name, pat.id, doctorId, doctor, chair, type, status, notes, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: status === 'Cancelled' ? 'cancel' : 'edit', resource: 'appointment', details: `${pat.name} · ${date} ${time}`, ip: req.ip });
      return res.json({ appointment: { id, date, time, duration, patient: pat.name, patientId: pat.id, doctorId, doctor, chair, type, status, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/appointments/:id', requirePermission('appointments', 'cancel'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM appointments WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Appointment not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id || existing.patient))) return res.status(403).json({ error: 'Access denied.' });
      await db.run(`UPDATE appointments SET status = 'Cancelled', updated_at = ? WHERE tenant_id = ? AND id = ?`, new Date().toISOString(), tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'cancel', resource: 'appointment', details: `${existing.patient} · ${existing.date} ${existing.time}`, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== DIALYSIS SESSIONS ====================
  router.get('/dialysis', requirePermission('dialysis', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const visible = await getVisiblePatientIds(db, req.user);
      const vis = buildVisibilitySql(visible, 'patient_id');
      const { limit, offset } = parsePagination(req.query);
      const rows = await db.all(
        `SELECT id, date, start, duration, patient, patient_id AS patientId, doctor_id AS doctorId, doctor, chair, status, pre_weight AS preWeight, post_weight AS postWeight, fluid_removed AS fluidRemoved, notes
         FROM dialysis_sessions WHERE tenant_id = ?${vis.clause} ORDER BY date DESC, start DESC LIMIT ? OFFSET ?`,
        tenantId,
        ...vis.params,
        limit,
        offset
      );
      return res.json({ sessions: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/dialysis', requirePermission('dialysis', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('DS');
      const patientInput = cleanStr(req.body?.patientId || req.body?.patient, 120);
      const pat = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, patientInput, patientInput);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied for this patient.' });

      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId,
        doctorName: req.body?.doctor,
      });
      const date = cleanStr(req.body?.date, 20);
      const start = cleanStr(req.body?.start, 10);
      const duration = cleanStr(req.body?.duration, 10) || '02:30';
      const chair = cleanStr(req.body?.chair, 30);
      const status = enumCheck(req.body?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], 'Scheduled');
      const preWeight = toNullableNumber(req.body?.preWeight);
      const postWeight = toNullableNumber(req.body?.postWeight);
      const fluidRemoved = toNullableNumber(req.body?.fluidRemoved);
      const notes = cleanStr(req.body?.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid date is required.');
      if (!isValidTimeHM(start)) return bad(res, 'Valid start time is required.');
      if (!isValidDurationHM(duration)) return bad(res, 'Valid duration (HH:MM between 00:15 and 12:00) is required.');
      if (!chair) return bad(res, 'Dialysis chair is required.');
      if (!isValidOptionalNumber(req.body?.preWeight, 15, 350)) return bad(res, 'Pre-treatment weight must be between 15 and 350 kg.');
      if (!isValidOptionalNumber(req.body?.postWeight, 15, 350)) return bad(res, 'Post-treatment weight must be between 15 and 350 kg.');
      if (!isValidOptionalNumber(req.body?.fluidRemoved, 0, 15)) return bad(res, 'Fluid removed must be between 0 and 15 L.');
      if ([doctor, duration, chair, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      if (status !== 'Cancelled') {
        const conflict = await findScheduleConflict(db, tenantId, {
          date,
          start,
          durationMins: durationToMinutes(duration, 150),
          chair,
          patientId: pat.id,
          excludeTable: null,
          excludeId: null,
        });
        if (conflict) return res.status(409).json({ error: conflict });
      }

      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO dialysis_sessions (id, tenant_id, date, start, duration, patient, patient_id, doctor_id, doctor, chair, status, pre_weight, post_weight, fluid_removed, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, tenantId, date, start, duration, pat.name, pat.id, doctorId, doctor, chair, status, preWeight, postWeight, fluidRemoved, notes, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'dialysis', details: `${pat.name} · ${date} ${start}`, ip: req.ip });
      return res.status(201).json({ session: { id, date, start, duration, patient: pat.name, patientId: pat.id, doctorId, doctor, chair, status, preWeight, postWeight, fluidRemoved, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/dialysis/:id', requirePermission('dialysis', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM dialysis_sessions WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Dialysis session not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id || existing.patient))) return res.status(403).json({ error: 'Access denied.' });

      const patientInput = cleanStr(req.body?.patientId || req.body?.patient || existing.patient_id, 120);
      const pat = await db.get('SELECT id, name FROM patients WHERE tenant_id = ? AND (id = ? OR name = ?)', tenantId, patientInput, patientInput);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied for this patient.' });

      const { doctorId, doctor } = await resolveDoctor(db, tenantId, {
        doctorId: req.body?.doctorId ?? existing.doctor_id,
        doctorName: req.body?.doctor || existing.doctor,
      });
      const date = cleanStr(req.body?.date, 20) || existing.date;
      const start = cleanStr(req.body?.start, 10) || existing.start;
      const duration = cleanStr(req.body?.duration, 10) || existing.duration || '02:30';
      const chair = cleanStr(req.body?.chair, 30) || existing.chair;
      const status = enumCheck(req.body?.status, ['Scheduled', 'In progress', 'Completed', 'Cancelled'], existing.status);
      const preWeight = toNullableNumber(req.body?.preWeight);
      const postWeight = toNullableNumber(req.body?.postWeight);
      const fluidRemoved = toNullableNumber(req.body?.fluidRemoved);
      const notes = cleanStr(req.body?.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid date is required.');
      if (!isValidTimeHM(start)) return bad(res, 'Valid start time is required.');
      if (!isValidDurationHM(duration)) return bad(res, 'Valid duration (HH:MM) is required.');
      if (!chair) return bad(res, 'Dialysis chair is required.');
      if (!isValidOptionalNumber(req.body?.preWeight, 15, 350)) return bad(res, 'Pre-treatment weight must be between 15 and 350 kg.');
      if (!isValidOptionalNumber(req.body?.postWeight, 15, 350)) return bad(res, 'Post-treatment weight must be between 15 and 350 kg.');
      if (!isValidOptionalNumber(req.body?.fluidRemoved, 0, 15)) return bad(res, 'Fluid removed must be between 0 and 15 L.');
      if ([doctor, duration, chair, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      if (status !== 'Cancelled') {
        const conflict = await findScheduleConflict(db, tenantId, {
          date,
          start,
          durationMins: durationToMinutes(duration, 150),
          chair,
          patientId: pat.id,
          excludeTable: 'dialysis_sessions',
          excludeId: id,
        });
        if (conflict) return res.status(409).json({ error: conflict });
      }

      await db.run(
        `UPDATE dialysis_sessions SET date = ?, start = ?, duration = ?, patient = ?, patient_id = ?, doctor_id = ?, doctor = ?, chair = ?, status = ?, pre_weight = ?, post_weight = ?, fluid_removed = ?, notes = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
        date, start, duration, pat.name, pat.id, doctorId, doctor, chair, status, preWeight, postWeight, fluidRemoved, notes, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'dialysis', details: `${pat.name} · ${date} ${start}`, ip: req.ip });
      return res.json({ session: { id, date, start, duration, patient: pat.name, patientId: pat.id, doctorId, doctor, chair, status, preWeight, postWeight, fluidRemoved, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/dialysis/:id', requirePermission('dialysis', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT id, patient FROM dialysis_sessions WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Dialysis session not found.' });
      await db.run('DELETE FROM dialysis_sessions WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'dialysis', details: `${existing.patient} (${id})`, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== STAFF ====================
  router.get('/staff', requirePermission('staff', 'view'), async (req, res, next) => {
    try {
      const { limit, offset } = parsePagination(req.query);
      const staff = await db.all(
        'SELECT id, name, role, department, phone, email, status FROM staff WHERE tenant_id = ? ORDER BY id ASC LIMIT ? OFFSET ?',
        req.user.tenantId,
        limit,
        offset
      );
      return res.json({ staff });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/staff', requirePermission('staff', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const quota = await checkQuota(db, tenantId, 'staff');
      if (!quota.allowed) return res.status(quota.status).json({ error: quota.error });

      const id = cleanStr(req.body?.id, 30);
      const name = cleanStr(req.body?.name, 120);
      const role = enumCheck(req.body?.role, ['Nurse', 'Technician', 'Administrator'], 'Nurse');
      const department = cleanStr(req.body?.department, 120);
      const phone = cleanStr(req.body?.phone, 30);
      const email = cleanStr(req.body?.email, 160);
      const status = enumCheck(req.body?.status, ['Active', 'On leave'], 'Active');

      if (!id || !name) return bad(res, 'Staff ID and full name are required.');
      if (email && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone format.');
      if ([name, department].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      if (await db.get('SELECT id FROM staff WHERE LOWER(id) = LOWER(?)', id)) return res.status(409).json({ error: 'Staff ID already exists.' });

      const now = new Date().toISOString();
      await db.run(
        'INSERT INTO staff (id, tenant_id, name, role, department, phone, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, tenantId, name, role, department, phone, email, status, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'staff', details: `${name} (${id})`, ip: req.ip });
      return res.status(201).json({ member: { id, name, role, department, phone, email, status } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/staff/:id', requirePermission('staff', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT * FROM staff WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Staff member not found.' });

      const name = cleanStr(req.body?.name, 120);
      const role = enumCheck(req.body?.role, ['Nurse', 'Technician', 'Administrator'], existing.role);
      const department = cleanStr(req.body?.department, 120);
      const phone = cleanStr(req.body?.phone, 30);
      const email = cleanStr(req.body?.email, 160);
      const status = enumCheck(req.body?.status, ['Active', 'On leave'], existing.status);

      if (!name) return bad(res, 'Staff name is required.');
      if (email && !isValidEmail(email)) return bad(res, 'Invalid email format.');
      if (!isValidPhone(phone)) return bad(res, 'Invalid phone format.');
      if ([name, department].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      await db.run(
        'UPDATE staff SET name = ?, role = ?, department = ?, phone = ?, email = ?, status = ?, updated_at = ? WHERE tenant_id = ? AND id = ?',
        name, role, department, phone, email, status, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'staff', details: `${name} (${id})`, ip: req.ip });
      return res.json({ member: { id, name, role, department, phone, email, status } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/staff/:id', requirePermission('staff', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT id, name FROM staff WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Staff member not found.' });
      await db.run('DELETE FROM staff WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'staff', details: `${existing.name} (${id})`, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== MACHINES ====================
  router.get('/machines', requirePermission('machines', 'view'), async (req, res, next) => {
    try {
      const { limit, offset } = parsePagination(req.query);
      const machines = await db.all(
        'SELECT id, model, chair, room, status, last_maintenance AS lastMaintenance, next_maintenance AS nextMaintenance, notes FROM machines WHERE tenant_id = ? ORDER BY id ASC LIMIT ? OFFSET ?',
        req.user.tenantId,
        limit,
        offset
      );
      return res.json({ machines });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/machines', requirePermission('machines', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const quota = await checkQuota(db, tenantId, 'machines');
      if (!quota.allowed) return res.status(quota.status).json({ error: quota.error });

      const id = cleanStr(req.body?.id, 30);
      const model = cleanStr(req.body?.model, 120);
      const chair = cleanStr(req.body?.chair, 30);
      const room = cleanStr(req.body?.room, 80);
      const status = enumCheck(req.body?.status, ['Available', 'In Use', 'Maintenance', 'Offline'], 'Available');
      const lastMaintenance = cleanStr(req.body?.lastMaintenance, 20);
      const nextMaintenance = cleanStr(req.body?.nextMaintenance, 20);
      const notes = cleanStr(req.body?.notes, 500);

      if (!id || !model) return bad(res, 'Machine ID and model are required.');
      if (lastMaintenance && !isValidDateISO(lastMaintenance)) return bad(res, 'Invalid last maintenance date.');
      if (nextMaintenance && !isValidDateISO(nextMaintenance)) return bad(res, 'Invalid next maintenance date.');
      if ([model, chair, room, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      if (await db.get('SELECT id FROM machines WHERE LOWER(id) = LOWER(?)', id)) return res.status(409).json({ error: 'Machine ID already exists.' });

      const now = new Date().toISOString();
      await db.run(
        'INSERT INTO machines (id, tenant_id, model, chair, room, status, last_maintenance, next_maintenance, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, tenantId, model, chair, room, status, lastMaintenance, nextMaintenance, notes, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'machine', details: `${id} · ${model}`, ip: req.ip });
      return res.status(201).json({ machine: { id, model, chair, room, status, lastMaintenance, nextMaintenance, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/machines/:id', requirePermission('machines', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT * FROM machines WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Machine not found.' });

      const model = cleanStr(req.body?.model, 120);
      const chair = cleanStr(req.body?.chair, 30);
      const room = cleanStr(req.body?.room, 80);
      const status = enumCheck(req.body?.status, ['Available', 'In Use', 'Maintenance', 'Offline'], existing.status);
      const lastMaintenance = cleanStr(req.body?.lastMaintenance, 20);
      const nextMaintenance = cleanStr(req.body?.nextMaintenance, 20);
      const notes = cleanStr(req.body?.notes, 500);

      if (!model) return bad(res, 'Machine model is required.');
      if (lastMaintenance && !isValidDateISO(lastMaintenance)) return bad(res, 'Invalid last maintenance date.');
      if (nextMaintenance && !isValidDateISO(nextMaintenance)) return bad(res, 'Invalid next maintenance date.');
      if ([model, chair, room, notes].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      await db.run(
        'UPDATE machines SET model = ?, chair = ?, room = ?, status = ?, last_maintenance = ?, next_maintenance = ?, notes = ?, updated_at = ? WHERE tenant_id = ? AND id = ?',
        model, chair, room, status, lastMaintenance, nextMaintenance, notes, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'machine', details: `${id} · ${model}`, ip: req.ip });
      return res.json({ machine: { id, model, chair, room, status, lastMaintenance, nextMaintenance, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/machines/:id', requirePermission('machines', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 30);
      const existing = await db.get('SELECT id FROM machines WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Machine not found.' });
      await db.run('DELETE FROM machines WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'machine', details: id, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== LAB RECORDS ====================
  router.get('/labs', requirePermission('labs', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const visible = await getVisiblePatientIds(db, req.user);
      const vis = buildVisibilitySql(visible, 'patient_id');
      const { limit, offset } = parsePagination(req.query);
      const rows = await db.all(
        `SELECT id, patient_id AS patientId, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes
         FROM lab_records WHERE tenant_id = ?${vis.clause} ORDER BY date DESC LIMIT ? OFFSET ?`,
        tenantId,
        ...vis.params,
        limit,
        offset
      );
      return res.json({ labs: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/labs', requirePermission('labs', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('LAB');
      const patientId = cleanStr(req.body?.patientId, 30);
      const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied.' });

      const date = cleanStr(req.body?.date, 20);
      const creatinine = toNullableNumber(req.body?.creatinine);
      const egfr = toNullableNumber(req.body?.egfr);
      const potassium = toNullableNumber(req.body?.potassium);
      const sodium = toNullableNumber(req.body?.sodium);
      const phosphate = toNullableNumber(req.body?.phosphate);
      const weight = toNullableNumber(req.body?.weight);
      const bp = cleanStr(req.body?.bp, 20);
      const notes = cleanStr(req.body?.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid lab date is required.');
      if (!isValidOptionalNumber(req.body?.creatinine, 0, 50)) return bad(res, 'Creatinine must be between 0 and 50.');
      if (!isValidOptionalNumber(req.body?.egfr, 0, 200)) return bad(res, 'eGFR must be between 0 and 200.');
      if (!isValidOptionalNumber(req.body?.potassium, 1, 12)) return bad(res, 'Potassium must be between 1 and 12 mmol/L.');
      if (!isValidOptionalNumber(req.body?.sodium, 90, 180)) return bad(res, 'Sodium must be between 90 and 180 mmol/L.');
      if (!isValidOptionalNumber(req.body?.phosphate, 0.5, 25)) return bad(res, 'Phosphate must be between 0.5 and 25 mg/dL.');
      if (!isValidOptionalNumber(req.body?.weight, 15, 350)) return bad(res, 'Weight must be between 15 and 350 kg.');
      if (!isValidBloodPressure(bp)) return bad(res, 'Blood pressure must be formatted like 120/80.');
      if (hasSuspiciousPayload(notes)) return bad(res, 'Invalid characters.');

      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO lab_records (id, tenant_id, patient_id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, tenantId, pat.id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'labs', details: `${pat.id} · ${date}`, ip: req.ip });
      return res.status(201).json({ lab: { id, patientId: pat.id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/labs/:id', requirePermission('labs', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM lab_records WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Lab record not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id))) return res.status(403).json({ error: 'Access denied.' });

      const patientId = cleanStr(req.body?.patientId || existing.patient_id, 30);
      const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied.' });

      const date = cleanStr(req.body?.date, 20);
      const creatinine = toNullableNumber(req.body?.creatinine);
      const egfr = toNullableNumber(req.body?.egfr);
      const potassium = toNullableNumber(req.body?.potassium);
      const sodium = toNullableNumber(req.body?.sodium);
      const phosphate = toNullableNumber(req.body?.phosphate);
      const weight = toNullableNumber(req.body?.weight);
      const bp = cleanStr(req.body?.bp, 20);
      const notes = cleanStr(req.body?.notes, 500);

      if (!isValidDateISO(date)) return bad(res, 'Valid lab date is required.');
      if (!isValidOptionalNumber(req.body?.creatinine, 0, 50)) return bad(res, 'Invalid creatinine.');
      if (!isValidOptionalNumber(req.body?.egfr, 0, 200)) return bad(res, 'Invalid eGFR.');
      if (!isValidOptionalNumber(req.body?.potassium, 1, 12)) return bad(res, 'Invalid potassium.');
      if (!isValidOptionalNumber(req.body?.sodium, 90, 180)) return bad(res, 'Invalid sodium.');
      if (!isValidOptionalNumber(req.body?.phosphate, 0.5, 25)) return bad(res, 'Invalid phosphate.');
      if (!isValidOptionalNumber(req.body?.weight, 15, 350)) return bad(res, 'Invalid weight.');
      if (!isValidBloodPressure(bp)) return bad(res, 'Blood pressure must be formatted like 120/80.');
      if (hasSuspiciousPayload(notes)) return bad(res, 'Invalid characters.');

      await db.run(
        `UPDATE lab_records SET patient_id = ?, date = ?, creatinine = ?, egfr = ?, potassium = ?, sodium = ?, phosphate = ?, weight = ?, bp = ?, notes = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
        pat.id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'labs', details: `${pat.id} · ${date}`, ip: req.ip });
      return res.json({ lab: { id, patientId: pat.id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/labs/:id', requirePermission('labs', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM lab_records WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Lab record not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id))) return res.status(403).json({ error: 'Access denied.' });
      await db.run('DELETE FROM lab_records WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'labs', details: id, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== MEDICATIONS ====================
  router.get('/medications', requirePermission('medications', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const visible = await getVisiblePatientIds(db, req.user);
      const vis = buildVisibilitySql(visible, 'patient_id');
      const { limit, offset } = parsePagination(req.query);
      const rows = await db.all(
        `SELECT id, patient_id AS patientId, name, dose, time, status, note
         FROM medications WHERE tenant_id = ?${vis.clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        tenantId,
        ...vis.params,
        limit,
        offset
      );
      return res.json({ medications: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/medications', requirePermission('medications', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('MED');
      const patientId = cleanStr(req.body?.patientId, 30);
      const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied.' });

      const name = cleanStr(req.body?.name, 140);
      const dose = cleanStr(req.body?.dose, 80);
      const time = cleanStr(req.body?.time, 80);
      const status = enumCheck(req.body?.status, ['Active', 'Stopped'], 'Active');
      const note = cleanStr(req.body?.note, 500);

      if (!name) return bad(res, 'Medication name is required.');
      if ([name, dose, time, note].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      const now = new Date().toISOString();
      await db.run(
        'INSERT INTO medications (id, tenant_id, patient_id, name, dose, time, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, tenantId, pat.id, name, dose, time, status, note, now, now
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'create', resource: 'medications', details: `${name} · ${pat.id}`, ip: req.ip });
      return res.status(201).json({ medication: { id, patientId: pat.id, name, dose, time, status, note } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/medications/:id', requirePermission('medications', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM medications WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Medication record not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id))) return res.status(403).json({ error: 'Access denied.' });

      const patientId = cleanStr(req.body?.patientId || existing.patient_id, 30);
      const pat = await db.get('SELECT id FROM patients WHERE tenant_id = ? AND id = ?', tenantId, patientId);
      if (!pat) return bad(res, 'Selected patient does not exist.');
      if (!(await canUserAccessPatient(db, req.user, pat.id))) return res.status(403).json({ error: 'Access denied.' });

      const name = cleanStr(req.body?.name, 140);
      const dose = cleanStr(req.body?.dose, 80);
      const time = cleanStr(req.body?.time, 80);
      const status = enumCheck(req.body?.status, ['Active', 'Stopped'], existing.status);
      const note = cleanStr(req.body?.note, 500);

      if (!name) return bad(res, 'Medication name is required.');
      if ([name, dose, time, note].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');

      await db.run(
        'UPDATE medications SET patient_id = ?, name = ?, dose = ?, time = ?, status = ?, note = ?, updated_at = ? WHERE tenant_id = ? AND id = ?',
        pat.id, name, dose, time, status, note, new Date().toISOString(), tenantId, id
      );
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'edit', resource: 'medications', details: `${name} · ${pat.id}`, ip: req.ip });
      return res.json({ medication: { id, patientId: pat.id, name, dose, time, status, note } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/medications/:id', requirePermission('medications', 'delete'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM medications WHERE tenant_id = ? AND id = ?', tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Medication record not found.' });
      if (!(await canUserAccessPatient(db, req.user, existing.patient_id))) return res.status(403).json({ error: 'Access denied.' });
      await db.run('DELETE FROM medications WHERE tenant_id = ? AND id = ?', tenantId, id);
      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'delete', resource: 'medications', details: id, ip: req.ip });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ==================== CSV REPORTS EXPORT ====================
  router.get('/reports/export', requirePermission('reports', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const type = enumCheck(req.query?.type, ['sessions', 'labs', 'patients'], 'sessions');
      const visible = await getVisiblePatientIds(db, req.user);
      let csv = '';

      if (type === 'sessions') {
        const vis = buildVisibilitySql(visible, 'patient_id');
        const rows = await db.all(
          `SELECT id, date, start, duration, patient_id AS patientId, patient, doctor, chair, status, pre_weight AS preWeight, post_weight AS postWeight, fluid_removed AS fluidRemoved
           FROM dialysis_sessions WHERE tenant_id = ?${vis.clause} ORDER BY date DESC, start DESC`,
          tenantId,
          ...vis.params
        );
        csv = ['ID,Date,Start,Duration,PatientID,Patient,Doctor,Chair,Status,PreWeight_kg,PostWeight_kg,FluidRemoved_L', ...rows.map((r) => [r.id, r.date, r.start, r.duration, r.patientId, r.patient, r.doctor, r.chair, r.status, r.preWeight ?? '', r.postWeight ?? '', r.fluidRemoved ?? ''].map(csvCell).join(','))].join('\n');
      } else if (type === 'labs') {
        const vis = buildVisibilitySql(visible, 'patient_id');
        const rows = await db.all(
          `SELECT id, patient_id AS patientId, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes
           FROM lab_records WHERE tenant_id = ?${vis.clause} ORDER BY date DESC`,
          tenantId,
          ...vis.params
        );
        csv = ['ID,PatientID,Date,Creatinine,eGFR,Potassium,Sodium,Phosphate,Weight_kg,BP,Notes', ...rows.map((r) => [r.id, r.patientId, r.date, r.creatinine ?? '', r.egfr ?? '', r.potassium ?? '', r.sodium ?? '', r.phosphate ?? '', r.weight ?? '', r.bp, r.notes].map(csvCell).join(','))].join('\n');
      } else {
        const vis = buildVisibilitySql(visible, 'id');
        const rows = await db.all(
          `SELECT id, name, email, phone, doctor, status, schedule, vascular_access AS vascularAccess
           FROM patients WHERE tenant_id = ?${vis.clause} ORDER BY created_at DESC`,
          tenantId,
          ...vis.params
        );
        csv = ['ID,Name,Email,Phone,Doctor,Status,Schedule,VascularAccess', ...rows.map((r) => [r.id, r.name, r.email, r.phone, r.doctor, r.status, r.schedule, r.vascularAccess].map(csvCell).join(','))].join('\n');
      }

      await writeAudit(db, { tenantId, actor: `${req.user.name} (${req.user.role})`, actorRole: req.user.role, action: 'export', resource: 'reports_csv', details: type, ip: req.ip });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="kidney-care-${type}-${new Date().toISOString().slice(0, 10)}.csv"`);
      return res.send(`\uFEFF${csv}`);
    } catch (err) {
      return next(err);
    }
  });

  // ==================== SPECIALISTS & CENTERS DIRECTORIES ====================
  router.get('/specialists', requirePermission('specialists', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const rows = await db.all(
        `SELECT id, tenant_id AS tenantId, name, name_ar AS nameAr, specialty, specialty_ar AS specialtyAr,
                phone, clinic, clinic_ar AS clinicAr, city, country, status, status_ar AS statusAr, source, source_label AS sourceLabel
         FROM specialists_directory WHERE tenant_id IS NULL OR tenant_id = ? ORDER BY name ASC`,
        tenantId
      );
      return res.json({ specialists: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/specialists', requirePermission('specialists', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('SPC');
      const name = cleanStr(req.body?.name, 120);
      const nameAr = cleanStr(req.body?.nameAr, 120) || name;
      const specialty = cleanStr(req.body?.specialty, 140) || 'Nephrology';
      const specialtyAr = cleanStr(req.body?.specialtyAr, 140) || specialty;
      const phone = cleanStr(req.body?.phone, 40);
      const clinic = cleanStr(req.body?.clinic, 160);
      const clinicAr = cleanStr(req.body?.clinicAr, 160) || clinic;
      const city = cleanStr(req.body?.city, 80) || 'Amman';
      const country = cleanStr(req.body?.country, 80) || 'Jordan';
      const source = cleanStr(req.body?.source, 300);
      const sourceLabel = cleanStr(req.body?.sourceLabel, 120) || clinic;
      if (!name || !clinic) return bad(res, 'Specialist name and clinic are required.');
      if ([name, nameAr, specialty, clinic, city, country].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO specialists_directory (id, tenant_id, name, name_ar, specialty, specialty_ar, phone, clinic, clinic_ar, city, country, status, status_ar, source, source_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Center directory listing', 'مضاف من إدارة المركز', ?, ?, ?, ?)`,
        id, tenantId, name, nameAr, specialty, specialtyAr, phone, clinic, clinicAr, city, country, source, sourceLabel, now, now
      );
      return res.status(201).json({ specialist: { id, tenantId, name, nameAr, specialty, specialtyAr, phone, clinic, clinicAr, city, country, source, sourceLabel } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/specialists/:id', requirePermission('specialists', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM specialists_directory WHERE id = ? AND tenant_id = ?', id, tenantId);
      if (!existing) return res.status(404).json({ error: 'Center specialist listing not found.' });
      const name = cleanStr(req.body?.name, 120) || existing.name;
      const nameAr = cleanStr(req.body?.nameAr, 120) || existing.name_ar || name;
      const specialty = cleanStr(req.body?.specialty, 140) || existing.specialty;
      const phone = cleanStr(req.body?.phone, 40);
      const clinic = cleanStr(req.body?.clinic, 160) || existing.clinic;
      const city = cleanStr(req.body?.city, 80) || existing.city;
      const country = cleanStr(req.body?.country, 80) || existing.country;
      const source = cleanStr(req.body?.source, 300);
      if ([name, nameAr, specialty, clinic, city, country].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      await db.run(
        `UPDATE specialists_directory SET name = ?, name_ar = ?, specialty = ?, phone = ?, clinic = ?, city = ?, country = ?, source = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        name, nameAr, specialty, phone, clinic, city, country, source, new Date().toISOString(), id, tenantId
      );
      return res.json({ specialist: { id, tenantId, name, nameAr, specialty, phone, clinic, city, country, source } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/specialists/:id', requirePermission('specialists', 'delete'), async (req, res, next) => {
    try {
      const id = cleanStr(req.params.id, 40);
      await db.run('DELETE FROM specialists_directory WHERE id = ? AND tenant_id = ?', id, req.user.tenantId);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/centers', requirePermission('centers', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const rows = await db.all(
        `SELECT id, tenant_id AS tenantId, name, name_ar AS nameAr, phone, address, address_ar AS addressAr,
                city, country, hours, hours_ar AS hoursAr, services, services_ar AS servicesAr, lat, lng, source, source_label AS sourceLabel
         FROM centers_directory WHERE tenant_id IS NULL OR tenant_id = ? ORDER BY name ASC`,
        tenantId
      );
      return res.json({ centers: rows });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/centers', requirePermission('centers', 'create'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = generateId('CTR');
      const name = cleanStr(req.body?.name, 140);
      const nameAr = cleanStr(req.body?.nameAr, 140) || name;
      const phone = cleanStr(req.body?.phone, 40);
      const address = cleanStr(req.body?.address, 200);
      const addressAr = cleanStr(req.body?.addressAr, 200) || address;
      const city = cleanStr(req.body?.city, 80) || 'Amman';
      const country = cleanStr(req.body?.country, 80) || 'Jordan';
      const hours = cleanStr(req.body?.hours, 160) || '24/7';
      const hoursAr = cleanStr(req.body?.hoursAr, 160) || hours;
      const services = cleanStr(req.body?.services, 240) || 'Hemodialysis';
      const servicesAr = cleanStr(req.body?.servicesAr, 240) || services;
      const lat = toNullableNumber(req.body?.lat);
      const lng = toNullableNumber(req.body?.lng);
      const source = cleanStr(req.body?.source, 300);
      const sourceLabel = cleanStr(req.body?.sourceLabel, 120) || name;
      if (!name || !address) return bad(res, 'Center name and address are required.');
      if ([name, address, city, country, services].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO centers_directory (id, tenant_id, name, name_ar, phone, address, address_ar, city, country, hours, hours_ar, services, services_ar, lat, lng, source, source_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, tenantId, name, nameAr, phone, address, addressAr, city, country, hours, hoursAr, services, servicesAr, lat, lng, source, sourceLabel, now, now
      );
      return res.status(201).json({ center: { id, tenantId, name, nameAr, phone, address, addressAr, city, country, hours, hoursAr, services, servicesAr, lat, lng, source, sourceLabel } });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/centers/:id', requirePermission('centers', 'edit'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const id = cleanStr(req.params.id, 40);
      const existing = await db.get('SELECT * FROM centers_directory WHERE id = ? AND tenant_id = ?', id, tenantId);
      if (!existing) return res.status(404).json({ error: 'Center directory listing not found.' });
      const name = cleanStr(req.body?.name, 140) || existing.name;
      const nameAr = cleanStr(req.body?.nameAr, 140) || existing.name_ar || name;
      const phone = cleanStr(req.body?.phone, 40);
      const address = cleanStr(req.body?.address, 200) || existing.address;
      const city = cleanStr(req.body?.city, 80) || existing.city;
      const country = cleanStr(req.body?.country, 80) || existing.country;
      const hours = cleanStr(req.body?.hours, 160) || existing.hours;
      const services = cleanStr(req.body?.services, 240) || existing.services;
      if ([name, address, city, country, services].some(hasSuspiciousPayload)) return bad(res, 'Invalid characters.');
      await db.run(
        `UPDATE centers_directory SET name = ?, name_ar = ?, phone = ?, address = ?, city = ?, country = ?, hours = ?, services = ?, updated_at = ?
         WHERE id = ? AND tenant_id = ?`,
        name, nameAr, phone, address, city, country, hours, services, new Date().toISOString(), id, tenantId
      );
      return res.json({ center: { id, tenantId, name, nameAr, phone, address, city, country, hours, services } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/centers/:id', requirePermission('centers', 'delete'), async (req, res, next) => {
    try {
      const id = cleanStr(req.params.id, 40);
      await db.run('DELETE FROM centers_directory WHERE id = ? AND tenant_id = ?', id, req.user.tenantId);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
