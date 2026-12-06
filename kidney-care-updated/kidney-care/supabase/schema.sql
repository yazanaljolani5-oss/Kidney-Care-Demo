-- Kidney Care — PostgreSQL / Supabase Production Schema with Multi-Tenancy & Row-Level Security (RLS)
-- Apply this schema in Supabase SQL Editor or via PostgreSQL migration.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  country TEXT NOT NULL DEFAULT 'Jordan',
  city TEXT NOT NULL DEFAULT 'Amman',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial')),
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verification_token_hash TEXT,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  totp_secret TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
  csrf_token TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  is_anonymized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  pre_weight DOUBLE PRECISION,
  post_weight DOUBLE PRECISION,
  fluid_removed DOUBLE PRECISION,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lab_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT' REFERENCES tenants(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  creatinine DOUBLE PRECISION,
  egfr DOUBLE PRECISION,
  potassium DOUBLE PRECISION,
  sodium DOUBLE PRECISION,
  phosphate DOUBLE PRECISION,
  weight DOUBLE PRECISION,
  bp TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  tenant_id TEXT NOT NULL DEFAULT 'TENANT-DEFAULT',
  role TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, role)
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
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT '',
  source_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  price_monthly_usd DOUBLE PRECISION NOT NULL,
  max_patients INTEGER NOT NULL,
  max_machines INTEGER NOT NULL,
  max_staff INTEGER NOT NULL,
  ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  features_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenant_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled')),
  license_key TEXT,
  trial_ends_at TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  provider TEXT NOT NULL DEFAULT 'manual',
  external_sub_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_patients_tenant ON patients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_patients_doctor_id ON patients(doctor_id);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_dialysis_date ON dialysis_sessions(date);
CREATE INDEX IF NOT EXISTS idx_dialysis_patient ON dialysis_sessions(patient_id);
CREATE INDEX IF NOT EXISTS idx_labs_patient ON lab_records(patient_id);
CREATE INDEX IF NOT EXISTS idx_meds_patient ON medications(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

-- Helper for tenant-aware RLS (uses session setting app.tenant_id or JWT claim)
CREATE OR REPLACE FUNCTION kc_current_tenant_id() RETURNS TEXT AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.tenant_id', true), ''),
    NULLIF(current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id', ''),
    'TENANT-DEFAULT'
  );
$$ LANGUAGE sql STABLE;

-- Enable Row Level Security & Tenant Isolation Policies
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE dialysis_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE machines ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_patients ON patients;
CREATE POLICY tenant_isolation_patients ON patients USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_doctors ON doctors;
CREATE POLICY tenant_isolation_doctors ON doctors USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_appointments ON appointments;
CREATE POLICY tenant_isolation_appointments ON appointments USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_dialysis ON dialysis_sessions;
CREATE POLICY tenant_isolation_dialysis ON dialysis_sessions USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_staff ON staff;
CREATE POLICY tenant_isolation_staff ON staff USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_machines ON machines;
CREATE POLICY tenant_isolation_machines ON machines USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_labs ON lab_records;
CREATE POLICY tenant_isolation_labs ON lab_records USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_meds ON medications;
CREATE POLICY tenant_isolation_meds ON medications USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_contact ON contact_messages;
CREATE POLICY tenant_isolation_contact ON contact_messages USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_audit ON audit_logs;
CREATE POLICY tenant_isolation_audit ON audit_logs USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_perms ON role_permissions;
CREATE POLICY tenant_isolation_perms ON role_permissions USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_consents ON patient_consents;
CREATE POLICY tenant_isolation_consents ON patient_consents USING (tenant_id = kc_current_tenant_id()) WITH CHECK (tenant_id = kc_current_tenant_id());
