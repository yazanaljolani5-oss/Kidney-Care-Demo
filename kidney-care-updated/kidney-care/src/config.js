import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';
const isVercel = Boolean(process.env.VERCEL);
const envSecret = process.env.SESSION_SECRET;
const fallbackDevSecret = crypto.randomBytes(32).toString('hex');

const hasWeakSecret =
  !envSecret ||
  envSecret === 'replace-with-a-long-random-secret-in-production' ||
  envSecret.length < 24;

if (isProd && !isTest && hasWeakSecret) {
  if (process.env.ALLOW_WEAK_SECRET === 'true') {
    console.warn('[Kidney Care] WARNING: Running with weak SESSION_SECRET in production due to ALLOW_WEAK_SECRET=true.');
  } else {
    throw new Error(
      '[Kidney Care] FATAL: SESSION_SECRET must be set to a strong 24+ character random secret in production.'
    );
  }
}

const databaseUrl = process.env.DATABASE_URL || '';

if (isVercel && isProd && !databaseUrl && process.env.ALLOW_EPHEMERAL_DB !== 'true') {
  console.error(
    '[Kidney Care] ERROR: DATABASE_URL is required on Vercel production. Ephemeral /tmp SQLite loses patient data across invocations.'
  );
}

const seedDemoData =
  process.env.SEED_DEMO_DATA !== undefined
    ? process.env.SEED_DEMO_DATA === 'true'
    : !isProd;

const enableDemoMode =
  process.env.ENABLE_DEMO_MODE !== undefined
    ? process.env.ENABLE_DEMO_MODE === 'true'
    : !isProd && seedDemoData;

export const config = {
  nodeEnv,
  isVercel,
  isProd,
  isTest,
  port: Number(process.env.PORT) || 4000,
  appUrl:
    process.env.APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:4000'),
  sessionSecret: !hasWeakSecret ? envSecret : fallbackDevSecret,
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd || isVercel,
  databaseUrl,
  dbEngine: databaseUrl ? 'postgres' : 'sqlite',
  dbPath: process.env.DB_PATH
    ? path.resolve(ROOT_DIR, process.env.DB_PATH)
    : isVercel
      ? '/tmp/kidneycare.db'
      : path.resolve(ROOT_DIR, './data/kidneycare.db'),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  seedDemoData,
  enableDemoMode,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  fromEmail: process.env.FROM_EMAIL || 'noreply@kidneycare.example',
  contactToEmail: process.env.CONTACT_TO_EMAIL || 'care@kidneycare.example',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  sentryDsn: process.env.SENTRY_DSN || '',
  redisUrl: process.env.REDIS_URL || '',
  backupEncryptionKey: process.env.BACKUP_ENCRYPTION_KEY || '',
  s3Endpoint: process.env.S3_ENDPOINT || '',
  s3Bucket: process.env.S3_BUCKET || '',
  s3Region: process.env.S3_REGION || 'auto',
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || '',
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
  backupIntervalHours: Number(process.env.BACKUP_INTERVAL_HOURS) || 24,
  legalEntityName: process.env.LEGAL_ENTITY_NAME || 'Kidney Care Health Operations Ltd.',
  dpoEmail: process.env.DPO_EMAIL || 'privacy@kidneycare.example',
  termsVersion: '2026-12',
  privacyVersion: '2026-12',
  sessionTtlDays: 7,
  rememberTtlDays: 30,
};
