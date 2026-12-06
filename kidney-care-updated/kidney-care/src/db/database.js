import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, ROOT_DIR } from '../config.js';
import { generateId, hashPassword } from '../utils/security.js';
import { runPostgresMigrations, runSqliteMigrations } from './migrations.js';

export const DEFAULT_TENANT_ID = 'TENANT-DEFAULT';

export const DEFAULT_PERMISSIONS = {
  admin: {
    patients: ['view', 'create', 'edit', 'delete'],
    appointments: ['view', 'create', 'edit', 'cancel'],
    doctors: ['view', 'create', 'edit', 'delete'],
    dialysis: ['view', 'create', 'edit', 'delete'],
    reports: ['view'],
    staff: ['view', 'create', 'edit', 'delete'],
    machines: ['view', 'create', 'edit', 'delete'],
    labs: ['view', 'create', 'edit', 'delete'],
    medications: ['view', 'create', 'edit', 'delete'],
    permissions: ['view', 'edit'],
    database: ['view', 'export', 'import', 'reset'],
    billing: ['view', 'edit'],
    myhealth: ['view'],
    nutrition: ['view'],
    specialists: ['view', 'create', 'edit', 'delete'],
    centers: ['view', 'create', 'edit', 'delete'],
    ai: ['view'],
    contact: ['view', 'edit'],
  },
  doctor: {
    patients: ['view'],
    appointments: ['view', 'create', 'edit', 'cancel'],
    doctors: ['view'],
    dialysis: ['view', 'create', 'edit'],
    reports: ['view'],
    labs: ['view', 'create', 'edit'],
    medications: ['view', 'create', 'edit'],
    specialists: ['view'],
    centers: ['view'],
    ai: ['view'],
  },
  nurse: {
    patients: ['view', 'create', 'edit'],
    appointments: ['view', 'create', 'edit', 'cancel'],
    doctors: ['view'],
    dialysis: ['view', 'create', 'edit'],
    reports: ['view'],
    staff: ['view'],
    machines: ['view'],
    labs: ['view', 'create', 'edit'],
    medications: ['view'],
    specialists: ['view'],
    centers: ['view'],
    ai: ['view'],
  },
  patient: {
    appointments: ['view'],
    dialysis: ['view'],
    reports: ['view'],
    myhealth: ['view'],
    nutrition: ['view'],
    labs: ['view'],
    medications: ['view'],
    specialists: ['view'],
    centers: ['view'],
    ai: ['view'],
  },
};

export const STARTER_SPECIALISTS = [
  { id: 'DR-KH-01', name: 'Dr. Ahmad Rasheed', nameAr: 'د. أحمد رشيد', specialty: 'Consultant Nephrologist & Internal Medicine', specialtyAr: 'استشاري أمراض الكلى والباطنية', phone: '+962 6 464 4281 Ext. 504', clinic: 'Al Khalidi Hospital & Medical Center · Amman', clinicAr: 'مستشفى ومركز الخالدي الطبي · عمّان', city: 'Amman', country: 'Jordan', status: 'Verified provider listing', statusAr: 'بيانات موثقة من الجهة الطبية', source: 'https://www.khmc.jo/en/doctors/dr-ahmad-rasheed/', sourceLabel: 'Al Khalidi Hospital' },
  { id: 'DR-SH-01', name: 'Dr. Ayham Haddad', nameAr: 'د. أيهم فريح حداد', specialty: 'Consultant Nephrologist', specialtyAr: 'استشاري أمراض الكلى', phone: '+962 6 200 1111', clinic: 'The Specialty Hospital · Shmeisani, Amman', clinicAr: 'المستشفى التخصصي · الشميساني، عمّان', city: 'Amman', country: 'Jordan', status: 'Verified provider listing', statusAr: 'بيانات موثقة من الجهة الطبية', source: 'https://www.specialty-hospital.com/en/doctors/204/', sourceLabel: 'The Specialty Hospital' },
  { id: 'DR-SH-02', name: 'Dr. Muthanna Suwwan', nameAr: 'د. مثنى محمد صوان', specialty: 'Consultant Nephrologist', specialtyAr: 'استشاري أمراض الكلى', phone: '+962 6 200 1111', clinic: 'The Specialty Hospital · Shmeisani, Amman', clinicAr: 'المستشفى التخصصي · الشميساني، عمّان', city: 'Amman', country: 'Jordan', status: 'Verified provider listing', statusAr: 'بيانات موثقة من الجهة الطبية', source: 'https://www.specialty-hospital.com/en/doctors/7/', sourceLabel: 'The Specialty Hospital' },
  { id: 'DR-AH-01', name: 'Dr. Bisher Kawar', nameAr: 'د. بشر قعوار', specialty: 'Consultant Nephrologist', specialtyAr: 'استشاري أمراض الكلى', phone: '+962 6 510 9999', clinic: 'Abdali Hospital · Abdali, Amman', clinicAr: 'مستشفى العبدلي · العبدلي، عمّان', city: 'Amman', country: 'Jordan', status: 'Verified provider listing', statusAr: 'بيانات موثقة من الجهة الطبية', source: 'https://www.abdalihospital.com/index.php/doctor/dr-bisher-kawar', sourceLabel: 'Abdali Hospital' },
  { id: 'DR-AH-02', name: 'Dr. Hiba Barghouthi', nameAr: 'د. هبه برغوثي', specialty: 'Consultant Nephrologist', specialtyAr: 'استشاري أمراض الكلى', phone: '+962 6 510 9999', clinic: 'Abdali Hospital · Abdali, Amman', clinicAr: 'مستشفى العبدلي · العبدلي، عمّان', city: 'Amman', country: 'Jordan', status: 'Verified provider listing', statusAr: 'بيانات موثقة من الجهة الطبية', source: 'https://www.abdalihospital.com/department/nephrology-and-dialysis', sourceLabel: 'Abdali Hospital' },
  { id: 'DR-IH-01', name: 'Dr. Jawad Syouri', nameAr: 'د. جواد الصيوري', specialty: 'Kidney / Dialysis team', specialtyAr: 'فريق الكلى والغسيل', phone: '+962 6 520 5555', clinic: 'Ibn Al-Haytham Hospital · Amman', clinicAr: 'مستشفى ابن الهيثم · عمّان', city: 'Amman', country: 'Jordan', status: 'Hospital dialysis-unit listing', statusAr: 'مذكور ضمن وحدة الغسيل بالمستشفى', source: 'https://www.ihh.com.jo/Department/Details/42', sourceLabel: 'Ibn Al-Haytham Hospital' },
  { id: 'DR-IS-01', name: 'Dr. Hamid Al-Shakhatera', nameAr: 'د. حامد الشخاترة', specialty: 'Nephrology', specialtyAr: 'أمراض الكلى', phone: '+962 6 565 2600 Ext. 8136', clinic: 'Istiklal Hospital · Amman', clinicAr: 'مستشفى الاستقلال · عمّان', city: 'Amman', country: 'Jordan', status: 'Verified hospital listing', statusAr: 'بيانات موثقة من المستشفى', source: 'https://istiklalhospital.com/ar-article-2463', sourceLabel: 'Istiklal Hospital' },
];

export const STARTER_CENTERS = [
  { id: 'C-KH', name: 'Al Khalidi Hospital & Medical Center', nameAr: 'مستشفى ومركز الخالدي الطبي', phone: '+962 6 464 4281', address: 'Ibn Khaldoun St. 39, Amman', addressAr: 'شارع ابن خلدون 39، عمّان', city: 'Amman', country: 'Jordan', hours: '24/7 hospital · dialysis scheduling by provider', hoursAr: 'المستشفى 24/7 · مواعيد الغسيل حسب المركز', services: 'Hemodialysis · Peritoneal dialysis · Kidney transplant · ICU renal support', servicesAr: 'غسيل دموي · غسيل بريتواني · زراعة كلى · دعم كلوي بالعناية الحثيثة', lat: 31.95188, lng: 35.90307, source: 'https://www.khmc.jo/en/departments/dialysis-department/', sourceLabel: 'Al Khalidi Hospital' },
  { id: 'C-SH', name: 'The Specialty Hospital', nameAr: 'المستشفى التخصصي', phone: '+962 6 200 1111', address: 'Jaber Ibn Hayyan St., Shmeisani, Amman', addressAr: 'شارع جابر ابن حيان، الشميساني، عمّان', city: 'Amman', country: 'Jordan', hours: '24/7 customer support; dialysis service details from provider', hoursAr: 'دعم العملاء 24/7؛ تفاصيل خدمة الغسيل من الجهة الطبية', services: 'Hemodialysis · Isolation machines · Kidney transplant', servicesAr: 'غسيل دموي · أجهزة عزل · زراعة كلى', lat: 31.97878, lng: 35.90046, source: 'https://www.specialty-hospital.com/en/services/36/Services/srv/46/24/', sourceLabel: 'The Specialty Hospital' },
  { id: 'C-IS', name: 'Istiklal Hospital', nameAr: 'مستشفى الاستقلال', phone: '+962 6 565 2600', address: 'Intersection of Jordan St. & Istiklal St., Amman', addressAr: 'تقاطع شارع الأردن مع شارع الاستقلال، عمّان', city: 'Amman', country: 'Jordan', hours: 'Dialysis unit operates around the clock, 7 days a week', hoursAr: 'وحدة الغسيل تعمل على مدار الساعة طوال أيام الأسبوع', services: 'Hemodialysis · Isolation rooms · ICU dialysis', servicesAr: 'غسيل دموي · غرف عزل · غسيل بالعناية الحثيثة', lat: 31.97951, lng: 35.91615, source: 'https://istiklalhospital.com/Dialysis-Unit-en', sourceLabel: 'Istiklal Hospital' },
  { id: 'C-IH', name: 'Ibn Al-Haytham Hospital', nameAr: 'مستشفى ابن الهيثم', phone: '+962 6 520 5555', address: 'Al-Madina Al-Monawara St., Amman', addressAr: 'شارع المدينة المنورة، عمّان', city: 'Amman', country: 'Jordan', hours: 'Hospital operates 24/7; dialysis scheduling should be confirmed', hoursAr: 'المستشفى يعمل 24/7؛ يجب تأكيد موعد الغسيل مسبقاً', services: 'Hemodialysis · 13 beds · 16 dialysis machines', servicesAr: 'غسيل دموي · 13 سريراً · 16 جهاز غسيل', lat: 31.99707, lng: 35.873488, source: 'https://www.ihh.com.jo/Department/Details/42', sourceLabel: 'Ibn Al-Haytham Hospital' },
  { id: 'C-AH', name: 'Abdali Hospital', nameAr: 'مستشفى العبدلي', phone: '+962 6 510 9999', address: 'Al-Istethmar St., Abdali, Amman', addressAr: 'شارع الاستثمار، العبدلي، عمّان', city: 'Amman', country: 'Jordan', hours: 'Hospital 24/7; nephrology/dialysis appointments by provider', hoursAr: 'المستشفى 24/7؛ مواعيد الكلى والغسيل حسب الجهة الطبية', services: 'Nephrology · Dialysis · Kidney transplant · Multidisciplinary care', servicesAr: 'أمراض الكلى · غسيل الكلى · زراعة الكلى · رعاية متعددة التخصصات', lat: 31.96397, lng: 35.91018, source: 'https://www.abdalihospital.com/department/nephrology-and-dialysis', sourceLabel: 'Abdali Hospital' },
];

export const DEFAULT_PLANS = [
  { id: 'starter', name: 'Starter Clinic', nameAr: 'العيادة الأساسية', priceMonthlyUsd: 0, maxPatients: 50, maxMachines: 15, maxStaff: 25, aiEnabled: 1, features: ['Single center workspace', 'Up to 50 patients', 'Audit trail & JSON backups'] },
  { id: 'pro', name: 'Clinic Pro', nameAr: 'العيادة الاحترافية', priceMonthlyUsd: 199, maxPatients: 500, maxMachines: 60, maxStaff: 120, aiEnabled: 1, features: ['Up to 500 patients', 'Email alerts & 2FA', 'AI Assistant & CSV reports'] },
  { id: 'enterprise', name: 'Hospital Enterprise', nameAr: 'المستشفيات المؤسسية', priceMonthlyUsd: 599, maxPatients: 10000, maxMachines: 500, maxStaff: 1000, aiEnabled: 1, features: ['Unlimited scale', 'Dedicated SLA & BAA/DPA', 'Multi-branch management'] },
];

function isoDateOffset(days = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + Number(days || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

const permissionsCache = new WeakMap();

export function invalidatePermissionsCache(db, tenantId = null) {
  const cache = permissionsCache.get(db);
  if (!cache) return;
  if (tenantId) cache.delete(tenantId);
  else cache.clear();
}

function createSqliteAdapter(rawDb) {
  const adapter = {
    engine: 'sqlite',
    raw: rawDb,
    async ready() {
      return adapter;
    },
    prepare(sql) {
      return rawDb.prepare(sql);
    },
    async get(sql, ...params) {
      return rawDb.prepare(sql).get(...params);
    },
    async all(sql, ...params) {
      return rawDb.prepare(sql).all(...params);
    },
    async run(sql, ...params) {
      return rawDb.prepare(sql).run(...params);
    },
    async exec(sql) {
      return rawDb.exec(sql);
    },
    async transaction(fn) {
      rawDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(adapter);
        rawDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {}
        throw err;
      }
    },
    close() {
      try {
        rawDb.close();
      } catch {}
    },
  };
  return adapter;
}

function createPostgresAdapter(connectionString) {
  let poolPromise = null;
  let readyPromise = null;

  async function getPool() {
    if (!poolPromise) {
      poolPromise = import('pg').then(({ Pool }) => new Pool({ connectionString, ssl: connectionString.includes('supabase') ? { rejectUnauthorized: false } : undefined }));
    }
    return poolPromise;
  }

  const adapter = {
    engine: 'postgres',
    async ready() {
      if (!readyPromise) {
        readyPromise = (async () => {
          const pool = await getPool();
          await pool.query('SELECT 1');
          const schemaPath = path.resolve(ROOT_DIR, 'supabase', 'schema.sql');
          const schemaSql = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, 'utf8') : '';
          await runPostgresMigrations(adapter, schemaSql);
          await seedDefaultsAsync(adapter);
          if (config.seedDemoData) {
            await seedInitialDataAsync(adapter);
          }
          return adapter;
        })();
      }
      return readyPromise;
    },
    async get(sql, ...params) {
      const pool = await getPool();
      const res = await pool.query(toPgSql(sql), params);
      return res.rows[0];
    },
    async all(sql, ...params) {
      const pool = await getPool();
      const res = await pool.query(toPgSql(sql), params);
      return res.rows;
    },
    async run(sql, ...params) {
      const pool = await getPool();
      const res = await pool.query(toPgSql(sql), params);
      return { changes: res.rowCount };
    },
    async exec(sql) {
      const pool = await getPool();
      return pool.query(sql);
    },
    async transaction(fn, tenantId = null) {
      const pool = await getPool();
      const client = await pool.connect();
      const tx = {
        engine: 'postgres',
        async get(sql, ...params) {
          const res = await client.query(toPgSql(sql), params);
          return res.rows[0];
        },
        async all(sql, ...params) {
          const res = await client.query(toPgSql(sql), params);
          return res.rows;
        },
        async run(sql, ...params) {
          const res = await client.query(toPgSql(sql), params);
          return { changes: res.rowCount };
        },
        async exec(sql) {
          return client.query(sql);
        },
      };
      try {
        await client.query('BEGIN');
        if (tenantId) {
          await client.query("SELECT set_config('app.tenant_id', $1, true)", [String(tenantId)]);
        }
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      if (poolPromise) {
        const pool = await poolPromise;
        await pool.end();
      }
    },
  };
  return adapter;
}

export function createDatabase(dbFilePath = config.dbPath) {
  if (typeof dbFilePath === 'string' && /^postgres(ql)?:\/\//i.test(dbFilePath)) {
    return createPostgresAdapter(dbFilePath);
  }
  if (config.databaseUrl && dbFilePath === config.dbPath && !config.isTest) {
    return createPostgresAdapter(config.databaseUrl);
  }

  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }
  const rawDb = new DatabaseSync(dbFilePath);
  rawDb.exec('PRAGMA journal_mode = WAL;');
  rawDb.exec('PRAGMA foreign_keys = ON;');

  runSqliteMigrations(rawDb);

  const db = createSqliteAdapter(rawDb);
  seedDefaultsSync(rawDb);
  if (config.seedDemoData) {
    seedInitialDataSync(rawDb);
  }
  return db;
}

function seedDefaultsSync(rawDb) {
  const now = new Date().toISOString();
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO tenants (id, name, slug, country, city, status, onboarding_completed, created_at, updated_at)
       VALUES (?, 'Kidney Care Flagship Center', 'default-center', 'Jordan', 'Amman', 'active', 1, ?, ?)`
    )
    .run(DEFAULT_TENANT_ID, now, now);

  seedPermissionsForTenantSync(rawDb, DEFAULT_TENANT_ID);

  const insPlan = rawDb.prepare(
    `INSERT OR IGNORE INTO subscription_plans (id, name, name_ar, price_monthly_usd, max_patients, max_machines, max_staff, ai_enabled, features_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const p of DEFAULT_PLANS) {
    insPlan.run(p.id, p.name, p.nameAr, p.priceMonthlyUsd, p.maxPatients, p.maxMachines, p.maxStaff, p.aiEnabled, JSON.stringify(p.features));
  }

  const subExists = rawDb.prepare('SELECT id FROM tenant_subscriptions WHERE tenant_id = ?').get(DEFAULT_TENANT_ID);
  if (!subExists) {
    rawDb
      .prepare(
        `INSERT INTO tenant_subscriptions (id, tenant_id, plan_id, status, trial_ends_at, current_period_end, provider, created_at, updated_at)
         VALUES (?, ?, 'pro', 'active', ?, ?, 'manual', ?, ?)`
      )
      .run(generateId('SUB'), DEFAULT_TENANT_ID, isoDateOffset(30), isoDateOffset(365), now, now);
  }

  const specCount = rawDb.prepare('SELECT COUNT(*) AS c FROM specialists_directory').get().c;
  if (specCount === 0) {
    const insSpec = rawDb.prepare(
      `INSERT OR IGNORE INTO specialists_directory (id, tenant_id, name, name_ar, specialty, specialty_ar, phone, clinic, clinic_ar, city, country, status, status_ar, source, source_label, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of STARTER_SPECIALISTS) {
      insSpec.run(s.id, s.name, s.nameAr, s.specialty, s.specialtyAr, s.phone, s.clinic, s.clinicAr, s.city, s.country, s.status, s.statusAr, s.source, s.sourceLabel, now, now);
    }
  }

  const ctrCount = rawDb.prepare('SELECT COUNT(*) AS c FROM centers_directory').get().c;
  if (ctrCount === 0) {
    const insCtr = rawDb.prepare(
      `INSERT OR IGNORE INTO centers_directory (id, tenant_id, name, name_ar, phone, address, address_ar, city, country, hours, hours_ar, services, services_ar, lat, lng, source, source_label, created_at, updated_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of STARTER_CENTERS) {
      insCtr.run(c.id, c.name, c.nameAr, c.phone, c.address, c.addressAr, c.city, c.country, c.hours, c.hoursAr, c.services, c.servicesAr, c.lat, c.lng, c.source, c.sourceLabel, now, now);
    }
  }
}

export function seedPermissionsForTenantSync(rawDb, tenantId = DEFAULT_TENANT_ID) {
  const now = new Date().toISOString();
  const insert = rawDb.prepare(
    'INSERT OR IGNORE INTO role_permissions (tenant_id, role, permissions_json, updated_at) VALUES (?, ?, ?, ?)'
  );
  for (const [role, perms] of Object.entries(DEFAULT_PERMISSIONS)) {
    insert.run(tenantId, role, JSON.stringify(perms), now);
  }
}

export async function seedPermissionsForTenant(db, tenantId = DEFAULT_TENANT_ID) {
  const now = new Date().toISOString();
  for (const [role, perms] of Object.entries(DEFAULT_PERMISSIONS)) {
    await db.run(
      'INSERT INTO role_permissions (tenant_id, role, permissions_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, role) DO NOTHING',
      tenantId,
      role,
      JSON.stringify(perms),
      now
    );
  }
  invalidatePermissionsCache(db, tenantId);
}

function seedClinicalCollectionsSync(rawDb, force = false, tenantId = DEFAULT_TENANT_ID) {
  const now = new Date().toISOString();
  const patientCount = rawDb.prepare('SELECT COUNT(*) AS c FROM patients WHERE tenant_id = ?').get(tenantId).c;
  if (patientCount === 0 || force) {
    if (force) {
      for (const tbl of ['medications', 'lab_records', 'dialysis_sessions', 'appointments', 'machines', 'staff', 'doctors', 'patients']) {
        rawDb.prepare(`DELETE FROM ${tbl} WHERE tenant_id = ?`).run(tenantId);
      }
    }

    const insDoc = rawDb.prepare(
      `INSERT OR IGNORE INTO doctors (id, tenant_id, name, specialty, phone, email, room, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['DR-001', tenantId, 'Dr. Ahmad', 'Nephrology', '+962 7 9000 1001', 'ahmad@kidneycare.demo', 'Clinic 1', 'Available', now, now],
      ['DR-002', tenantId, 'Dr. Lina Haddad', 'Nephrology', '+962 7 9000 1002', 'lina@kidneycare.demo', 'Clinic 2', 'Available', now, now],
      ['DR-003', tenantId, 'Dr. Omar Saleh', 'Internal Medicine', '+962 7 9000 1003', 'omar@kidneycare.demo', 'Clinic 3', 'On leave', now, now],
      ['DR-004', tenantId, 'Dr. Sara Nasser', 'Nephrology', '+962 7 9000 1004', 'sara@kidneycare.demo', 'Clinic 4', 'Available', now, now],
    ].forEach((r) => insDoc.run(...r));

    const insPat = rawDb.prepare(
      `INSERT OR IGNORE INTO patients (id, tenant_id, name, email, phone, doctor_id, doctor, status, schedule, vascular_access, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['KC-1001', tenantId, 'Yazan Aljolani', 'patient@kidneycare.demo', '+962 7 9000 3001', 'DR-001', 'Dr. Ahmad', 'Active', 'Sat · Mon · Wed', 'AV Fistula (Left Arm)', 'Primary dialysis patient', now, now],
      ['KC-1002', tenantId, 'Sara Khalil', 'Not recorded', 'Not recorded', 'DR-001', 'Dr. Ahmad', 'Active', 'Sun · Tue · Thu', 'AV Fistula', '', now, now],
      ['KC-1003', tenantId, 'Omar Haddad', 'Not recorded', 'Not recorded', 'DR-001', 'Dr. Ahmad', 'Review', 'Mon · Wed · Fri', 'Tunneled Catheter', 'Pending electrolyte review', now, now],
      ['KC-1004', tenantId, 'Lina Saleh', 'Not recorded', 'Not recorded', null, 'Not assigned', 'Active', 'Tue · Thu · Sat', 'Not recorded', '', now, now],
      ['KC-1005', tenantId, 'Khaled Nasser', 'Not recorded', 'Not recorded', null, 'Not assigned', 'Paused', 'Not scheduled', 'Not recorded', '', now, now],
    ].forEach((r) => insPat.run(...r));

    const insApp = rawDb.prepare(
      `INSERT OR IGNORE INTO appointments (id, tenant_id, date, time, duration, patient, patient_id, doctor, doctor_id, chair, type, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['AP-1001', tenantId, isoDateOffset(0), '18:00', '01:00', 'Yazan Aljolani', 'KC-1001', 'Dr. Ahmad', 'DR-001', 'C-04', 'Dialysis', 'In progress', 'Regular dialysis session.', now, now],
      ['AP-1002', tenantId, isoDateOffset(0), '16:00', '01:00', 'Sara Khalil', 'KC-1002', 'Dr. Ahmad', 'DR-001', 'C-02', 'Dialysis', 'Completed', 'Session completed.', now, now],
      ['AP-1003', tenantId, isoDateOffset(0), '14:00', '01:00', 'Omar Haddad', 'KC-1003', 'Dr. Ahmad', 'DR-001', 'C-07', 'Dialysis', 'Scheduled', 'Routine treatment.', now, now],
      ['AP-1004', tenantId, isoDateOffset(1), '17:30', '01:00', 'Lina Saleh', 'KC-1004', 'Dr. Ahmad', 'DR-001', 'C-03', 'Dialysis', 'Scheduled', 'Standard session.', now, now],
      ['AP-1005', tenantId, isoDateOffset(2), '15:30', '01:00', 'Khaled Nasser', 'KC-1005', 'Dr. Ahmad', 'DR-001', 'C-06', 'Doctor review', 'Scheduled', 'Clinical follow-up.', now, now],
    ].forEach((r) => insApp.run(...r));

    const insDia = rawDb.prepare(
      `INSERT OR IGNORE INTO dialysis_sessions (id, tenant_id, date, start, duration, patient, patient_id, doctor, doctor_id, chair, status, pre_weight, post_weight, fluid_removed, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['DS-1001', tenantId, isoDateOffset(0), '18:00', '02:30', 'Yazan Aljolani', 'KC-1001', 'Dr. Ahmad', 'DR-001', 'C-04', 'In progress', 68, null, null, '', now, now],
      ['DS-1002', tenantId, isoDateOffset(0), '16:00', '02:30', 'Sara Khalil', 'KC-1002', 'Dr. Ahmad', 'DR-001', 'C-02', 'Completed', 72, 70.5, 1.5, 'Completed as recorded.', now, now],
      ['DS-1003', tenantId, isoDateOffset(0), '14:00', '02:30', 'Omar Haddad', 'KC-1003', 'Dr. Ahmad', 'DR-001', 'C-07', 'Scheduled', null, null, null, '', now, now],
      ['DS-1004', tenantId, isoDateOffset(1), '10:00', '03:00', 'Yazan Aljolani', 'KC-1001', 'Dr. Ahmad', 'DR-001', 'C-01', 'Scheduled', null, null, null, 'Next scheduled session.', now, now],
      ['DS-1005', tenantId, isoDateOffset(-2), '16:00', '03:00', 'Yazan Aljolani', 'KC-1001', 'Dr. Ahmad', 'DR-001', 'C-04', 'Completed', 69.2, 67.4, 1.8, 'Tolerated session well.', now, now],
      ['DS-1006', tenantId, isoDateOffset(-4), '16:00', '03:00', 'Yazan Aljolani', 'KC-1001', 'Dr. Ahmad', 'DR-001', 'C-04', 'Completed', 69.6, 67.5, 2.1, 'Routine hemodialysis.', now, now],
      ['DS-1007', tenantId, isoDateOffset(-1), '14:00', '02:45', 'Sara Khalil', 'KC-1002', 'Dr. Ahmad', 'DR-001', 'C-02', 'Completed', 72.4, 70.8, 1.6, 'Stable vitals.', now, now],
    ].forEach((r) => insDia.run(...r));

    const insStaff = rawDb.prepare(
      `INSERT OR IGNORE INTO staff (id, tenant_id, name, role, department, phone, email, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['ST-001', tenantId, 'Maya Hassan', 'Nurse', 'Dialysis Unit', '+962 7 9000 2001', 'maya@kidneycare.demo', 'Active', now, now],
      ['ST-002', tenantId, 'Khaled Nasser', 'Technician', 'Biomedical', '+962 7 9000 2002', 'khaled@kidneycare.demo', 'Active', now, now],
      ['ST-003', tenantId, 'Rania Saleh', 'Nurse', 'Dialysis Unit', '+962 7 9000 2003', 'rania@kidneycare.demo', 'On leave', now, now],
      ['ST-004', tenantId, 'Omar Faris', 'Administrator', 'Center Administration', '+962 7 9000 2004', 'omar@kidneycare.demo', 'Active', now, now],
    ].forEach((r) => insStaff.run(...r));

    const insMach = rawDb.prepare(
      `INSERT OR IGNORE INTO machines (id, tenant_id, model, chair, room, status, last_maintenance, next_maintenance, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['M-01', tenantId, 'Fresenius 5008S', 'C-01', 'Dialysis A', 'Available', '2026-11-10', '2027-02-10', 'Routine maintenance recorded.', now, now],
      ['M-02', tenantId, 'Fresenius 5008S', 'C-02', 'Dialysis A', 'In Use', '2026-11-12', '2027-02-12', '', now, now],
      ['M-03', tenantId, 'B. Braun Dialog+', 'C-03', 'Dialysis A', 'Maintenance', '2026-10-28', '2026-12-05', 'Scheduled service.', now, now],
      ['M-04', tenantId, 'B. Braun Dialog+', 'C-04', 'Dialysis B', 'Available', '2026-11-15', '2027-02-15', '', now, now],
      ['M-05', tenantId, 'Nipro Surdial X', 'C-05', 'Dialysis B', 'Offline', '2026-09-20', '2026-12-20', 'Awaiting technical review.', now, now],
      ['M-06', tenantId, 'Nipro Surdial X', 'C-06', 'Dialysis B', 'Available', '2026-11-18', '2027-02-18', '', now, now],
    ].forEach((r) => insMach.run(...r));

    const insLab = rawDb.prepare(
      `INSERT OR IGNORE INTO lab_records (id, tenant_id, patient_id, date, creatinine, egfr, potassium, sodium, phosphate, weight, bp, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['LAB-1001', tenantId, 'KC-1001', isoDateOffset(-2), 6.4, 12, 4.8, 139, 4.3, 68.5, '128/80', 'Pre-dialysis routine lab panel.', now, now],
      ['LAB-1002', tenantId, 'KC-1003', isoDateOffset(-1), 7.1, 10, 5.5, 137, 4.9, 74.0, '145/90', 'Flagged for potassium review.', now, now],
      ['LAB-1003', tenantId, 'KC-1001', isoDateOffset(-5), 6.7, 11, 4.9, 138, 4.6, 69.0, '130/82', 'Prior weekly chemistry check.', now, now],
      ['LAB-1004', tenantId, 'KC-1002', isoDateOffset(-3), 5.2, 15, 4.4, 140, 4.1, 71.2, '122/78', 'Stable electrolytes.', now, now],
    ].forEach((r) => insLab.run(...r));

    const insMed = rawDb.prepare(
      `INSERT OR IGNORE INTO medications (id, tenant_id, patient_id, name, dose, time, status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    [
      ['MED-1001', tenantId, 'KC-1001', 'Sevelamer Carbonate', '800 mg', 'With meals', 'Active', 'Phosphate binder — confirm dose with renal team.', now, now],
      ['MED-1002', tenantId, 'KC-1001', 'Amlodipine', '5 mg', 'Morning', 'Active', 'Blood pressure medication as prescribed.', now, now],
      ['MED-1003', tenantId, 'KC-1002', 'Epoetin Alfa', '4000 IU', 'During dialysis', 'Active', 'Anemia management per nephrologist order.', now, now],
      ['MED-1004', tenantId, 'KC-1003', 'Calcium Acetate', '667 mg', 'With meals', 'Active', 'Monitor serum calcium and phosphate.', now, now],
    ].forEach((r) => insMed.run(...r));
  }
}

export async function ensureTenantDefaults(db, { id, name, slug, country = 'Jordan', city = 'Amman', phone = '', email = '', planId = 'starter' }) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO tenants (id, name, slug, country, city, phone, email, status, onboarding_completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    id,
    name,
    slug,
    country,
    city,
    phone,
    email,
    now,
    now
  );
  await seedPermissionsForTenant(db, id);
  const subExists = await db.get('SELECT id FROM tenant_subscriptions WHERE tenant_id = ?', id);
  if (!subExists) {
    await db.run(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_id, status, trial_ends_at, current_period_end, provider, created_at, updated_at)
       VALUES (?, ?, ?, 'trialing', ?, ?, 'manual', ?, ?)`,
      generateId('SUB'),
      id,
      planId,
      isoDateOffset(14),
      isoDateOffset(30),
      now,
      now
    );
  }
}

async function seedDefaultsAsync(db) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO tenants (id, name, slug, country, city, status, onboarding_completed, created_at, updated_at)
     VALUES (?, 'Kidney Care Flagship Center', 'default-center', 'Jordan', 'Amman', 'active', 1, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    DEFAULT_TENANT_ID,
    now,
    now
  );
  await seedPermissionsForTenant(db, DEFAULT_TENANT_ID);

  for (const p of DEFAULT_PLANS) {
    await db.run(
      `INSERT INTO subscription_plans (id, name, name_ar, price_monthly_usd, max_patients, max_machines, max_staff, ai_enabled, features_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
      p.id,
      p.name,
      p.nameAr,
      p.priceMonthlyUsd,
      p.maxPatients,
      p.maxMachines,
      p.maxStaff,
      p.aiEnabled,
      JSON.stringify(p.features)
    );
  }

  const subExists = await db.get('SELECT id FROM tenant_subscriptions WHERE tenant_id = ?', DEFAULT_TENANT_ID);
  if (!subExists) {
    await db.run(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_id, status, trial_ends_at, current_period_end, provider, created_at, updated_at)
       VALUES (?, ?, 'pro', 'active', ?, ?, 'manual', ?, ?)`,
      generateId('SUB'),
      DEFAULT_TENANT_ID,
      isoDateOffset(30),
      isoDateOffset(365),
      now,
      now
    );
  }

  const specCount = Number((await db.get('SELECT COUNT(*) AS c FROM specialists_directory'))?.c || 0);
  if (specCount === 0) {
    for (const s of STARTER_SPECIALISTS) {
      await db.run(
        `INSERT INTO specialists_directory (id, tenant_id, name, name_ar, specialty, specialty_ar, phone, clinic, clinic_ar, city, country, status, status_ar, source, source_label, created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        s.id, s.name, s.nameAr, s.specialty, s.specialtyAr, s.phone, s.clinic, s.clinicAr, s.city, s.country, s.status, s.statusAr, s.source, s.sourceLabel, now, now
      );
    }
  }

  const ctrCount = Number((await db.get('SELECT COUNT(*) AS c FROM centers_directory'))?.c || 0);
  if (ctrCount === 0) {
    for (const c of STARTER_CENTERS) {
      await db.run(
        `INSERT INTO centers_directory (id, tenant_id, name, name_ar, phone, address, address_ar, city, country, hours, hours_ar, services, services_ar, lat, lng, source, source_label, created_at, updated_at)
         VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        c.id, c.name, c.nameAr, c.phone, c.address, c.addressAr, c.city, c.country, c.hours, c.hoursAr, c.services, c.servicesAr, c.lat, c.lng, c.source, c.sourceLabel, now, now
      );
    }
  }
}

async function seedInitialDataAsync(db) {
  const now = new Date().toISOString();
  const userCount = Number((await db.get('SELECT COUNT(*) AS c FROM users'))?.c || 0);
  if (userCount === 0) {
    const demoPassHash = hashPassword('demo123');
    const demoUsers = [
      ['USR-ADMIN', DEFAULT_TENANT_ID, 'admin@kidneycare.demo', demoPassHash, 'Center Admin', 'admin', null, null],
      ['USR-DOCTOR', DEFAULT_TENANT_ID, 'doctor@kidneycare.demo', demoPassHash, 'Dr. Ahmad', 'doctor', null, 'DR-001'],
      ['USR-NURSE', DEFAULT_TENANT_ID, 'nurse@kidneycare.demo', demoPassHash, 'Nurse Sara', 'nurse', null, null],
      ['USR-PATIENT', DEFAULT_TENANT_ID, 'patient@kidneycare.demo', demoPassHash, 'Yazan Aljolani', 'patient', 'KC-1001', null],
    ];
    for (const u of demoUsers) {
      await db.run(
        `INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, patient_id, doctor_id, is_active, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?) ON CONFLICT(id) DO NOTHING`,
        ...u,
        now,
        now
      );
    }
  }
  await seedClinicalCollections(db, false, DEFAULT_TENANT_ID);
}

export async function seedClinicalCollections(db, force = false, tenantId = DEFAULT_TENANT_ID) {
  if (db.engine === 'sqlite' && db.raw) {
    seedClinicalCollectionsSync(db.raw, force, tenantId);
    return;
  }
  const now = new Date().toISOString();
  const patientCount = Number((await db.get('SELECT COUNT(*) AS c FROM patients WHERE tenant_id = ?', tenantId))?.c || 0);
  if (patientCount === 0 || force) {
    if (force) {
      for (const tbl of ['medications', 'lab_records', 'dialysis_sessions', 'appointments', 'machines', 'staff', 'doctors', 'patients']) {
        await db.run(`DELETE FROM ${tbl} WHERE tenant_id = ?`, tenantId);
      }
    }
    const docs = [
      ['DR-001', tenantId, 'Dr. Ahmad', 'Nephrology', '+962 7 9000 1001', 'ahmad@kidneycare.demo', 'Clinic 1', 'Available'],
      ['DR-002', tenantId, 'Dr. Lina Haddad', 'Nephrology', '+962 7 9000 1002', 'lina@kidneycare.demo', 'Clinic 2', 'Available'],
      ['DR-003', tenantId, 'Dr. Omar Saleh', 'Internal Medicine', '+962 7 9000 1003', 'omar@kidneycare.demo', 'Clinic 3', 'On leave'],
      ['DR-004', tenantId, 'Dr. Sara Nasser', 'Nephrology', '+962 7 9000 1004', 'sara@kidneycare.demo', 'Clinic 4', 'Available'],
    ];
    for (const d of docs) {
      await db.run(
        `INSERT INTO doctors (id, tenant_id, name, specialty, phone, email, room, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
        ...d, now, now
      );
    }
    const pats = [
      ['KC-1001', tenantId, 'Yazan Aljolani', 'patient@kidneycare.demo', '+962 7 9000 3001', 'DR-001', 'Dr. Ahmad', 'Active', 'Sat · Mon · Wed', 'AV Fistula (Left Arm)', 'Primary dialysis patient'],
      ['KC-1002', tenantId, 'Sara Khalil', 'Not recorded', 'Not recorded', 'DR-001', 'Dr. Ahmad', 'Active', 'Sun · Tue · Thu', 'AV Fistula', ''],
      ['KC-1003', tenantId, 'Omar Haddad', 'Not recorded', 'Not recorded', 'DR-001', 'Dr. Ahmad', 'Review', 'Mon · Wed · Fri', 'Tunneled Catheter', 'Pending electrolyte review'],
      ['KC-1004', tenantId, 'Lina Saleh', 'Not recorded', 'Not recorded', null, 'Not assigned', 'Active', 'Tue · Thu · Sat', 'Not recorded', ''],
      ['KC-1005', tenantId, 'Khaled Nasser', 'Not recorded', 'Not recorded', null, 'Not assigned', 'Paused', 'Not scheduled', 'Not recorded', ''],
    ];
    for (const p of pats) {
      await db.run(
        `INSERT INTO patients (id, tenant_id, name, email, phone, doctor_id, doctor, status, schedule, vascular_access, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
        ...p, now, now
      );
    }
  }
}

function seedInitialDataSync(rawDb) {
  const now = new Date().toISOString();
  const userCount = rawDb.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0) {
    const demoPassHash = hashPassword('demo123');
    const insUser = rawDb.prepare(
      `INSERT INTO users (id, tenant_id, email, password_hash, full_name, role, patient_id, doctor_id, is_active, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
    );
    insUser.run('USR-ADMIN', DEFAULT_TENANT_ID, 'admin@kidneycare.demo', demoPassHash, 'Center Admin', 'admin', null, null, now, now);
    insUser.run('USR-DOCTOR', DEFAULT_TENANT_ID, 'doctor@kidneycare.demo', demoPassHash, 'Dr. Ahmad', 'doctor', null, 'DR-001', now, now);
    insUser.run('USR-NURSE', DEFAULT_TENANT_ID, 'nurse@kidneycare.demo', demoPassHash, 'Nurse Sara', 'nurse', null, null, now, now);
    insUser.run('USR-PATIENT', DEFAULT_TENANT_ID, 'patient@kidneycare.demo', demoPassHash, 'Yazan Aljolani', 'patient', 'KC-1001', null, now, now);
  }
  seedClinicalCollectionsSync(rawDb, false, DEFAULT_TENANT_ID);
}

export async function getPermissionsMap(db, tenantId = DEFAULT_TENANT_ID) {
  let cache = permissionsCache.get(db);
  if (!cache) {
    cache = new Map();
    permissionsCache.set(db, cache);
  }
  if (cache.has(tenantId)) {
    return cache.get(tenantId);
  }

  const rows = await db.all('SELECT role, permissions_json FROM role_permissions WHERE tenant_id = ?', tenantId);
  const map = {};
  for (const r of rows) {
    try {
      map[r.role] = JSON.parse(r.permissions_json);
    } catch {
      map[r.role] = DEFAULT_PERMISSIONS[r.role] || {};
    }
  }
  if (!Object.keys(map).length) {
    Object.assign(map, DEFAULT_PERMISSIONS);
  }
  cache.set(tenantId, map);
  return map;
}

export async function cleanupExpiredSessions(db) {
  try {
    await db.run('DELETE FROM sessions WHERE expires_at <= ?', new Date().toISOString());
    await db.run('DELETE FROM password_resets WHERE expires_at <= ?', new Date().toISOString());
  } catch {
    // Non-fatal cleanup
  }
}

export async function writeAudit(db, { tenantId = DEFAULT_TENANT_ID, actor, actorRole, action, resource, details = '', ip = '' }) {
  try {
    await db.run(
      `INSERT INTO audit_logs (id, tenant_id, actor, actor_role, action, resource, details, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      generateId('AUD'),
      tenantId || DEFAULT_TENANT_ID,
      actor || 'System',
      actorRole || 'system',
      action,
      resource,
      details,
      ip,
      new Date().toISOString()
    );
  } catch (err) {
    console.error('[Kidney Care] Audit write error:', err.message);
  }
}
