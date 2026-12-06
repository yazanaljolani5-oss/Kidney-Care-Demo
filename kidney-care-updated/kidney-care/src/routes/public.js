import express from 'express';
import { DEFAULT_TENANT_ID, writeAudit } from '../db/database.js';
import { config } from '../config.js';
import { getVisiblePatientIds, requireAuth, requirePermission } from '../middleware/auth.js';
import { generateClinicalAssistantReply } from '../services/ai.js';
import { getTenantEntitlements } from '../services/billing.js';
import { sendEmail } from '../services/email.js';
import { generateId } from '../utils/security.js';
import { cleanStr, enumCheck, hasSuspiciousPayload, isValidEmail, isValidPhone } from '../utils/validate.js';

export function createPublicRouter(db, contactLimiter) {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    try {
      await db.get('SELECT 1 AS ok');
      return res.json({
        ok: true,
        status: 'healthy',
        database: db.engine,
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.status(503).json({ ok: false, status: 'unhealthy' });
    }
  });

  router.post('/contact', contactLimiter, async (req, res, next) => {
    try {
      if (req.body?.website) {
        return res.status(202).json({ ok: true, id: 'accepted' });
      }

      const name = cleanStr(req.body?.name, 120);
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      const phone = cleanStr(req.body?.phone, 30);
      const subject = cleanStr(req.body?.subject, 160);
      const message = cleanStr(req.body?.message, 2500);
      const lang = enumCheck(req.body?.lang, ['en', 'ar'], 'en');

      if (!name || name.length < 2) {
        return res.status(400).json({ error: lang === 'ar' ? 'الاسم الكامل مطلوب.' : 'Full name is required.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: lang === 'ar' ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.' });
      }
      if (phone && !isValidPhone(phone)) {
        return res.status(400).json({ error: lang === 'ar' ? 'رقم الهاتف غير صالح.' : 'Phone number format is invalid.' });
      }
      if (!subject || subject.length < 3) {
        return res.status(400).json({ error: lang === 'ar' ? 'يرجى كتابة موضوع الرسالة.' : 'Subject is required.' });
      }
      if (!message || message.length < 10) {
        return res.status(400).json({ error: lang === 'ar' ? 'يرجى كتابة تفاصيل الرسالة (10 أحرف على الأقل).' : 'Message must be at least 10 characters.' });
      }
      if ([name, phone, subject, message].some(hasSuspiciousPayload)) {
        return res.status(400).json({ error: lang === 'ar' ? 'النص يحتوي على مدخلات غير مسموحة.' : 'Message contains disallowed input.' });
      }

      const id = generateId('MSG');
      const now = new Date().toISOString();
      const tenantId = req.user?.tenantId || DEFAULT_TENANT_ID;
      await db.run(
        `INSERT INTO contact_messages (id, tenant_id, name, email, phone, subject, message, lang, status, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
        id,
        tenantId,
        name,
        email,
        phone,
        subject,
        message,
        lang,
        req.ip || '',
        now
      );

      sendEmail({
        to: config.contactToEmail,
        subject: `[Kidney Care Contact] ${subject} (${id})`,
        text: `From: ${name} <${email}> ${phone || ''}\n\n${message}`,
      }).catch(() => {});

      await writeAudit(db, {
        tenantId,
        actor: `${name} <${email}>`,
        actorRole: 'public',
        action: 'create',
        resource: 'contact',
        details: `${subject} (${id})`,
        ip: req.ip || '',
      });

      return res.status(201).json({ ok: true, id, createdAt: now });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/contact', requireAuth, requirePermission('contact', 'view'), async (req, res, next) => {
    try {
      const messages = await db.all(
        'SELECT id, name, email, phone, subject, message, lang, status, created_at AS createdAt FROM contact_messages WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100',
        req.user.tenantId
      );
      return res.json({ messages });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/contact/:id', requireAuth, requirePermission('contact', 'edit'), async (req, res, next) => {
    try {
      const id = cleanStr(req.params.id, 40);
      const status = enumCheck(req.body?.status, ['new', 'reviewed', 'resolved'], null);
      if (!status) return res.status(400).json({ error: 'Invalid status.' });
      const existing = await db.get('SELECT id FROM contact_messages WHERE tenant_id = ? AND id = ?', req.user.tenantId, id);
      if (!existing) return res.status(404).json({ error: 'Message not found.' });
      await db.run('UPDATE contact_messages SET status = ? WHERE tenant_id = ? AND id = ?', status, req.user.tenantId, id);
      await writeAudit(db, {
        tenantId: req.user.tenantId,
        actor: `${req.user.name} (${req.user.role})`,
        actorRole: req.user.role,
        action: 'edit',
        resource: 'contact',
        details: `${id} -> ${status}`,
        ip: req.ip || '',
      });
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/ai/chat', requireAuth, requirePermission('ai', 'view'), async (req, res, next) => {
    try {
      const tenantId = req.user.tenantId;
      const ent = await getTenantEntitlements(db, tenantId);
      if (!ent.aiEnabled) {
        return res.status(402).json({ error: 'AI Assistant is not enabled on your current subscription plan.' });
      }

      const q = cleanStr(req.body?.message, 600);
      const lang = enumCheck(req.body?.lang, ['en', 'ar'], 'en');
      const selectedPatientId = cleanStr(req.body?.patientId, 30);
      if (!q) return res.status(400).json({ error: 'Question cannot be empty.' });
      if (hasSuspiciousPayload(q)) return res.status(400).json({ error: 'Invalid input.' });

      const visibleIds = await getVisiblePatientIds(db, req.user);
      let targetPid = selectedPatientId;
      if (req.user.role === 'patient') {
        targetPid = visibleIds[0] || '';
      } else if (visibleIds !== null && targetPid && !visibleIds.includes(targetPid)) {
        targetPid = visibleIds[0] || '';
      }

      const result = await generateClinicalAssistantReply({
        db,
        tenantId,
        targetPid,
        message: q,
        lang,
      });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
