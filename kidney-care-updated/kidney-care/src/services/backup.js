import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from '../config.js';
import { logger } from '../utils/logger.js';

function deriveAesKey(secret) {
  return crypto.createHash('sha256').update(String(secret || config.sessionSecret)).digest();
}

export function encryptBackupPayload(dataObj, secret = config.backupEncryptionKey || config.sessionSecret) {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(dataObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return JSON.stringify({
    format: 'kidney-care-aes-256-gcm-v1',
    createdAt: new Date().toISOString(),
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  });
}

export function decryptBackupPayload(encryptedJson, secret = config.backupEncryptionKey || config.sessionSecret) {
  const parsed = typeof encryptedJson === 'string' ? JSON.parse(encryptedJson) : encryptedJson;
  if (parsed?.format !== 'kidney-care-aes-256-gcm-v1') {
    throw new Error('Unsupported encrypted backup format.');
  }
  const key = deriveAesKey(secret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}

async function uploadToS3Compatible({ endpoint, bucket, region, accessKeyId, secretAccessKey, objectKey, bodyStr }) {
  const cleanEndpoint = endpoint.replace(/\/+$/, '');
  const targetUrl = new URL(`${cleanEndpoint}/${bucket}/${objectKey}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';
  const payloadHash = crypto.createHash('sha256').update(bodyStr, 'utf8').digest('hex');

  const canonicalHeaders = `host:${targetUrl.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['PUT', targetUrl.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');

  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authHeader = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const res = await fetch(targetUrl.toString(), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authHeader,
    },
    body: bodyStr,
  });
  if (!res.ok) {
    throw new Error(`S3/R2 upload failed with HTTP ${res.status}`);
  }
  return { uploaded: true, location: targetUrl.toString() };
}

export async function exportFullDatabaseSnapshot(db) {
  const tables = [
    'tenants',
    'users',
    'role_permissions',
    'doctors',
    'patients',
    'appointments',
    'dialysis_sessions',
    'staff',
    'machines',
    'lab_records',
    'medications',
    'contact_messages',
    'patient_consents',
    'specialists_directory',
    'centers_directory',
    'subscription_plans',
    'tenant_subscriptions',
    'notifications',
    'audit_logs',
  ];
  const snapshot = {
    app: 'Kidney Care',
    version: '2.0.0',
    engine: db.engine,
    exportedAt: new Date().toISOString(),
    tables: {},
  };
  for (const tbl of tables) {
    snapshot.tables[tbl] = await db.all(`SELECT * FROM ${tbl}`);
  }
  return snapshot;
}

export async function runEncryptedBackup(db) {
  const snapshot = await exportFullDatabaseSnapshot(db);
  const encrypted = encryptBackupPayload(snapshot);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `kidneycare-backup-${stamp}.enc.json`;

  if (config.s3Endpoint && config.s3Bucket && config.s3AccessKeyId && config.s3SecretAccessKey) {
    const res = await uploadToS3Compatible({
      endpoint: config.s3Endpoint,
      bucket: config.s3Bucket,
      region: config.s3Region || 'auto',
      accessKeyId: config.s3AccessKeyId,
      secretAccessKey: config.s3SecretAccessKey,
      objectKey: `backups/${fileName}`,
      bodyStr: encrypted,
    });
    logger.info('encrypted_backup_uploaded', { destination: 's3_r2', fileName });
    return { ok: true, destination: 's3_r2', fileName, ...res };
  }

  const dir = config.isVercel ? '/tmp/kidneycare-backups' : path.join(ROOT_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, encrypted, 'utf8');

  // Keep last 14 local encrypted backups
  const existing = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.enc.json'))
    .sort()
    .reverse();
  for (const old of existing.slice(14)) {
    try { fs.unlinkSync(path.join(dir, old)); } catch {}
  }

  logger.info('encrypted_backup_saved', { destination: 'local', fileName, bytes: Buffer.byteLength(encrypted) });
  return { ok: true, destination: 'local', fileName, bytes: Buffer.byteLength(encrypted) };
}

export function listLocalBackups() {
  const dir = config.isVercel ? '/tmp/kidneycare-backups' : path.join(ROOT_DIR, 'backups');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.enc.json'))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { fileName: f, bytes: st.size, createdAt: st.mtime.toISOString() };
    });
}
