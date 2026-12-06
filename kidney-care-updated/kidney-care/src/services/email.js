import net from 'node:net';
import tls from 'node:tls';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

function sendRawSmtp({ host, port, secure, user, pass, from, to, subject, text, html }) {
  return new Promise((resolve, reject) => {
    const connectFn = secure ? tls.connect : net.connect;
    const socket = connectFn({ host, port, servername: host });
    socket.setTimeout(10000);

    let buffer = '';
    let step = 0;
    const steps = [];
    const safeFrom = String(from).replace(/[\r\n<>]/g, '');
    const safeTo = String(to).replace(/[\r\n<>]/g, '');
    const safeSubj = String(subject).replace(/[\r\n]/g, ' ');

    steps.push(`EHLO kidneycare.local\r\n`);
    if (user && pass) {
      const auth = Buffer.from(`\u0000${user}\u0000${pass}`).toString('base64');
      steps.push(`AUTH PLAIN ${auth}\r\n`);
    }
    steps.push(`MAIL FROM:<${safeFrom}>\r\n`);
    steps.push(`RCPT TO:<${safeTo}>\r\n`);
    steps.push(`DATA\r\n`);
    const body = [
      `From: Kidney Care <${safeFrom}>`,
      `To: <${safeTo}>`,
      `Subject: ${safeSubj}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      '',
      html || `<pre>${text || ''}</pre>`,
      '.',
      '',
    ].join('\r\n');
    steps.push(body);
    steps.push(`QUIT\r\n`);

    const cleanup = (err) => {
      try {
        socket.destroy();
      } catch {}
      if (err) reject(err);
      else resolve({ sent: true, provider: 'smtp' });
    };

    socket.on('timeout', () => cleanup(new Error('SMTP connection timed out')));
    socket.on('error', (err) => cleanup(err));
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\r\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue;
        const code = parseInt(line.slice(0, 3), 10);
        if (code >= 400) {
          return cleanup(new Error(`SMTP error ${line}`));
        }
        if (step < steps.length) {
          socket.write(steps[step++]);
        } else {
          return cleanup(null);
        }
      }
    });
  });
}

/**
 * Send transactional email via Resend API or SMTP when configured.
 * Never throws into caller flows; logs delivery status cleanly.
 */
export async function sendEmail({ to, subject, text, html }) {
  if (!to) return { sent: false, provider: 'none', reason: 'missing_recipient' };

  if (config.resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: config.fromEmail,
          to: [to],
          subject,
          html: html || `<p>${text}</p>`,
          text,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        logger.warn('Resend email delivery failed', { status: res.status, msg });
        return { sent: false, provider: 'resend', error: msg };
      }
      return { sent: true, provider: 'resend' };
    } catch (err) {
      logger.warn('Resend request failed', { error: err.message });
      return { sent: false, provider: 'resend', error: err.message };
    }
  }

  if (config.smtpHost) {
    try {
      return await sendRawSmtp({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        user: config.smtpUser,
        pass: config.smtpPass,
        from: config.fromEmail,
        to,
        subject,
        text,
        html,
      });
    } catch (err) {
      logger.warn('SMTP email delivery failed', { error: err.message });
      return { sent: false, provider: 'smtp', error: err.message };
    }
  }

  logger.info('Email queued (no external SMTP/Resend configured)', { to, subject });
  return { sent: false, provider: 'log-only' };
}
