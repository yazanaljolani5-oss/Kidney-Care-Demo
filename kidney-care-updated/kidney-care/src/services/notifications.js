import { generateId } from '../utils/security.js';
import { isValidEmail } from '../utils/validate.js';
import { sendEmail } from './email.js';

/**
 * Queues in-app and email reminders for Scheduled appointments occurring today or tomorrow.
 */
export async function sendUpcomingAppointmentReminders(db, tenantId = null) {
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const sql = tenantId
    ? `SELECT a.id, a.tenant_id, a.date, a.time, a.chair, a.patient, p.email AS patient_email
       FROM appointments a
       LEFT JOIN patients p ON p.id = a.patient_id
       WHERE a.tenant_id = ? AND a.date IN (?, ?) AND a.status = 'Scheduled'`
    : `SELECT a.id, a.tenant_id, a.date, a.time, a.chair, a.patient, p.email AS patient_email
       FROM appointments a
       LEFT JOIN patients p ON p.id = a.patient_id
       WHERE a.date IN (?, ?) AND a.status = 'Scheduled'`;

  const upcoming = tenantId ? await db.all(sql, tenantId, today, tomorrow) : await db.all(sql, today, tomorrow);

  let sent = 0;
  const now = new Date().toISOString();
  for (const ap of upcoming) {
    const title = `Appointment Reminder: ${ap.date} at ${ap.time}`;
    const existing = await db.get(
      `SELECT id FROM notifications WHERE tenant_id = ? AND type = 'reminder' AND title = ? AND body LIKE ? LIMIT 1`,
      ap.tenant_id,
      title,
      `%${ap.patient}%`
    );
    if (existing) continue;

    const body = `Dear ${ap.patient}, your Kidney Care appointment is scheduled on ${ap.date} at ${ap.time} (Chair ${ap.chair}).`;
    const hasEmail = Boolean(ap.patient_email && isValidEmail(ap.patient_email));
    await db.run(
      `INSERT INTO notifications (id, tenant_id, recipient_email, channel, type, title, body, status, created_at)
       VALUES (?, ?, ?, ?, 'reminder', ?, ?, 'unread', ?)`,
      generateId('NTF'),
      ap.tenant_id,
      ap.patient_email || '',
      hasEmail ? 'email' : 'in_app',
      title,
      body,
      now
    );
    if (hasEmail) {
      await sendEmail({ to: ap.patient_email, subject: title, text: body });
    }
    sent++;
  }

  return sent;
}
