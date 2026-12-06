/**
 * Ordered, idempotent schema migrations for SQLite (and PostgreSQL equivalents).
 */

export const MIGRATIONS = [
  {
    version: 1,
    name: 'core_multi_tenant_schema',
    upSqlite(rawDb) {
      rawDb.exec(`
        CREATE TABLE IF NOT EXISTS tenants (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT UNIQUE NOT NULL,
          country TEXT NOT NULL DEFAULT 'Jordan',
          city TEXT NOT NULL DEFAULT 'Amman',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial')),
          onboarding_completed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('admin', 'doctor', 'nurse', 'patient')),
          patient_id TEXT,
          doctor_id TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          email_verified INTEGER NOT NULL DEFAULT 0,
          email_verification_token_hash TEXT,
          failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          totp_secret TEXT,
          totp_enabled INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          csrf_token TEXT NOT NULL DEFAULT '',
          expires_at TEXT NOT NULL,
          ip TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS doctors (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          specialty TEXT NOT NULL,
          phone TEXT NOT NULL DEFAULT 'Not recorded',
          email TEXT NOT NULL DEFAULT 'Not recorded',
          room TEXT NOT NULL DEFAULT 'Not assigned',
          status TEXT NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'On leave')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS patients (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT 'Not recorded',
          phone TEXT NOT NULL DEFAULT 'Not recorded',
          doctor_id TEXT REFERENCES doctors(id) ON DELETE SET NULL,
          doctor TEXT NOT NULL DEFAULT 'Not assigned',
          status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Review', 'Paused')),
          schedule TEXT NOT NULL DEFAULT 'Not scheduled',
          vascular_access TEXT NOT NULL DEFAULT 'Not recorded',
          notes TEXT NOT NULL DEFAULT '',
          is_anonymized INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS appointments (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          time TEXT NOT NULL,
          duration TEXT NOT NULL DEFAULT '01:00',
          patient TEXT NOT NULL,
          patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
          doctor TEXT NOT NULL,
          doctor_id TEXT REFERENCES doctors(id) ON DELETE SET NULL,
          chair TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('Dialysis', 'Doctor review', 'Consultation')),
          status TEXT NOT NULL CHECK (status IN ('Scheduled', 'In progress', 'Completed', 'Cancelled')),
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS dialysis_sessions (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          start TEXT NOT NULL,
          duration TEXT NOT NULL DEFAULT '02:30',
          patient TEXT NOT NULL,
          patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
          doctor TEXT NOT NULL DEFAULT '',
          doctor_id TEXT REFERENCES doctors(id) ON DELETE SET NULL,
          chair TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('Scheduled', 'In progress', 'Completed', 'Cancelled')),
          pre_weight REAL,
          post_weight REAL,
          fluid_removed REAL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS staff (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('Nurse', 'Technician', 'Administrator')),
          department TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On leave')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS machines (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          model TEXT NOT NULL,
          chair TEXT NOT NULL DEFAULT '',
          room TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL CHECK (status IN ('Available', 'In Use', 'Maintenance', 'Offline')),
          last_maintenance TEXT NOT NULL DEFAULT '',
          next_maintenance TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS lab_records (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          creatinine REAL,
          egfr REAL,
          potassium REAL,
          sodium REAL,
          phosphate REAL,
          weight REAL,
          bp TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS medications (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
          patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          dose TEXT NOT NULL DEFAULT '',
          time TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Stopped')),
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS contact_messages (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT NOT NULL DEFAULT '',
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          lang TEXT NOT NULL DEFAULT 'en',
          status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          actor TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action TEXT NOT NULL,
          resource TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS role_permissions (
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          role TEXT NOT NULL,
          permissions_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (tenant_id, role)
        );
      `);
    },
  },
  {
    version: 2,
    name: 'auth_security_consents_and_resets',
    upSqlite(rawDb) {
      const ensureCol = (table, col, defSql) => {
        const cols = rawDb.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
        if (!cols.includes(col)) {
          rawDb.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${defSql};`);
        }
      };

      ensureCol('users', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('users', 'doctor_id', 'TEXT');
      ensureCol('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
      ensureCol('users', 'email_verification_token_hash', 'TEXT');
      ensureCol('users', 'failed_login_attempts', 'INTEGER NOT NULL DEFAULT 0');
      ensureCol('users', 'locked_until', 'TEXT');
      ensureCol('users', 'totp_secret', 'TEXT');
      ensureCol('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');

      ensureCol('sessions', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('sessions', 'csrf_token', "TEXT NOT NULL DEFAULT ''");

      ensureCol('patients', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('patients', 'doctor_id', 'TEXT');
      ensureCol('patients', 'is_anonymized', 'INTEGER NOT NULL DEFAULT 0');

      ensureCol('doctors', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('appointments', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('appointments', 'duration', "TEXT NOT NULL DEFAULT '01:00'");
      ensureCol('appointments', 'doctor_id', 'TEXT');
      ensureCol('dialysis_sessions', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('dialysis_sessions', 'doctor_id', 'TEXT');
      ensureCol('staff', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('machines', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('lab_records', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('medications', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('contact_messages', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");
      ensureCol('audit_logs', 'tenant_id', "TEXT NOT NULL DEFAULT 'TENANT-DEFAULT'");

      rawDb.exec(`
        CREATE TABLE IF NOT EXISTS password_resets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT UNIQUE NOT NULL,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS patient_consents (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          patient_id TEXT REFERENCES patients(id) ON DELETE SET NULL,
          terms_version TEXT NOT NULL,
          privacy_version TEXT NOT NULL,
          ip TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          accepted_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 3,
    name: 'directories_billing_notifications_and_indexes',
    upSqlite(rawDb) {
      rawDb.exec(`
        CREATE TABLE IF NOT EXISTS specialists_directory (
          id TEXT PRIMARY KEY,
          tenant_id TEXT,
          name TEXT NOT NULL,
          name_ar TEXT NOT NULL DEFAULT '',
          specialty TEXT NOT NULL,
          specialty_ar TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          clinic TEXT NOT NULL DEFAULT '',
          clinic_ar TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT 'Amman',
          country TEXT NOT NULL DEFAULT 'Jordan',
          status TEXT NOT NULL DEFAULT 'Verified provider listing',
          status_ar TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT '',
          source_label TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS centers_directory (
          id TEXT PRIMARY KEY,
          tenant_id TEXT,
          name TEXT NOT NULL,
          name_ar TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          address_ar TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT 'Amman',
          country TEXT NOT NULL DEFAULT 'Jordan',
          hours TEXT NOT NULL DEFAULT '',
          hours_ar TEXT NOT NULL DEFAULT '',
          services TEXT NOT NULL DEFAULT '',
          services_ar TEXT NOT NULL DEFAULT '',
          lat REAL,
          lng REAL,
          source TEXT NOT NULL DEFAULT '',
          source_label TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subscription_plans (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          name_ar TEXT NOT NULL,
          price_monthly_usd REAL NOT NULL,
          max_patients INTEGER NOT NULL,
          max_machines INTEGER NOT NULL,
          max_staff INTEGER NOT NULL,
          ai_enabled INTEGER NOT NULL DEFAULT 1,
          features_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tenant_subscriptions (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
          plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
          status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled')),
          license_key TEXT,
          trial_ends_at TEXT,
          current_period_end TEXT,
          provider TEXT NOT NULL DEFAULT 'manual',
          external_sub_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
          user_id TEXT,
          recipient_email TEXT,
          channel TEXT NOT NULL DEFAULT 'in_app',
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'sent')),
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
        CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_patients_tenant ON patients(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_patients_doctor ON patients(doctor);
        CREATE INDEX IF NOT EXISTS idx_patients_doctor_id ON patients(doctor_id);
        CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
        CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
        CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON appointments(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_dialysis_date ON dialysis_sessions(date);
        CREATE INDEX IF NOT EXISTS idx_dialysis_patient ON dialysis_sessions(patient_id);
        CREATE INDEX IF NOT EXISTS idx_dialysis_tenant ON dialysis_sessions(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_labs_patient ON lab_records(patient_id);
        CREATE INDEX IF NOT EXISTS idx_meds_patient ON medications(patient_id);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
        CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_notifications_tenant ON notifications(tenant_id);
      `);
    },
  },
];

export function runSqliteMigrations(rawDb) {
  rawDb.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(rawDb.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    rawDb.exec('BEGIN IMMEDIATE');
    try {
      m.upSqlite(rawDb);
      rawDb
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(m.version, m.name, new Date().toISOString());
      rawDb.exec('COMMIT');
    } catch (err) {
      rawDb.exec('ROLLBACK');
      throw err;
    }
  }
}

export async function runPostgresMigrations(pgDb, schemaSql) {
  await pgDb.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  const appliedRows = await pgDb.all('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => Number(r.version)));
  if (!applied.has(1) && schemaSql) {
    await pgDb.exec(schemaSql);
    for (const m of MIGRATIONS) {
      await pgDb.run(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?) ON CONFLICT (version) DO NOTHING',
        m.version,
        m.name,
        new Date().toISOString()
      );
    }
  }
}
