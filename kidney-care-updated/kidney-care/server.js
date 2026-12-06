import { config } from './src/config.js';
import { cleanupExpiredSessions, createDatabase } from './src/db/database.js';
import { createApp } from './src/app.js';
import { runEncryptedBackup } from './src/services/backup.js';
import { sendUpcomingAppointmentReminders } from './src/services/notifications.js';
import { logger } from './src/utils/logger.js';

const db = createDatabase(config.dbPath);
await db.ready();
await cleanupExpiredSessions(db);

const app = createApp(db);

if (!process.env.VERCEL) {
  const cleanupTimer = setInterval(() => {
    cleanupExpiredSessions(db);
    if (!config.isTest) {
      sendUpcomingAppointmentReminders(db).catch((err) =>
        logger.warn('scheduled_reminders_failed', { error: err.message })
      );
    }
  }, 60 * 60 * 1000);
  cleanupTimer.unref();

  if (config.backupIntervalHours > 0 && !config.isTest) {
    const backupTimer = setInterval(() => {
      runEncryptedBackup(db).catch((err) => logger.error('scheduled_backup_failed', { error: err.message }));
    }, config.backupIntervalHours * 60 * 60 * 1000);
    backupTimer.unref();
  }

  const server = app.listen(config.port, () => {
    logger.info('server_started', {
      url: config.appUrl,
      env: config.nodeEnv,
      engine: db.engine,
      db: db.engine === 'postgres' ? 'postgresql' : config.dbPath,
    });
  });

  const shutdown = (signal) => {
    logger.info('server_shutdown', { signal });
    server.close(async () => {
      try {
        await db.close();
      } catch {}
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

export default app;
