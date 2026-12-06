import { config } from '../config.js';

function emit(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    env: config.nodeEnv,
    ...meta,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else if (!config.isTest) {
    console.log(line);
  }
}

export const logger = {
  info: (msg, meta) => emit('info', msg, meta),
  warn: (msg, meta) => emit('warn', msg, meta),
  error: (msg, meta) => emit('error', msg, meta),
};

/**
 * Optional Sentry error reporting via HTTP envelope (zero external dependency).
 */
export async function reportErrorToSentry(err, context = {}) {
  if (!config.sentryDsn || config.isTest) return;
  try {
    const url = new URL(config.sentryDsn);
    const projectId = url.pathname.replace(/^\/+/, '');
    const publicKey = url.username;
    if (!projectId || !publicKey) return;
    const endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/`;
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=kidney-care/2.1`,
      },
      body: JSON.stringify({
        event_id: crypto.randomUUID().replace(/-/g, ''),
        timestamp: Math.floor(Date.now() / 1000),
        platform: 'node',
        level: 'error',
        environment: config.nodeEnv,
        exception: {
          values: [{ type: err?.name || 'Error', value: err?.message || String(err) }],
        },
        extra: context,
      }),
    });
  } catch {
    // Never throw from telemetry hook
  }
}
