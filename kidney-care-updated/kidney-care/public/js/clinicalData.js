import { can, kcApi, kcToast, state, tr } from './core.js';

export const NAV = {
  admin: [
    ['dashboard', 'Dashboard', 'لوحة التحكم'],
    ['patients', 'Patients', 'المرضى'],
    ['appointments', 'Appointments', 'المواعيد'],
    ['doctors', 'Doctors', 'الأطباء'],
    ['dialysis', 'Dialysis', 'الغسيل الكلوي'],
    ['reports', 'Reports', 'التقارير'],
    ['staff', 'Staff', 'الموظفون'],
    ['machines', 'Machines', 'الأجهزة'],
    ['labs', 'Body & Labs', 'جسمي وفحوصاتي'],
    ['medications', 'Medications', 'الأدوية'],
    ['specialists', 'Kidney Specialists', 'أطباء الكلى'],
    ['centers', 'Dialysis Centers', 'مراكز الغسيل'],
    ['ai', 'AI Assistant', 'مساعد AI'],
    ['permissions', 'Permissions & Team', 'الصلاحيات والفريق'],
    ['billing', 'Billing & Plan', 'الاشتراك والفوترة'],
    ['database', 'Database', 'قاعدة البيانات'],
  ],
  doctor: [
    ['dashboard', 'Dashboard', 'لوحة التحكم'],
    ['patients', 'My Patients', 'مرضاي'],
    ['appointments', 'Appointments', 'المواعيد'],
    ['dialysis', 'Dialysis', 'الغسيل الكلوي'],
    ['reports', 'Reports', 'التقارير'],
    ['labs', 'Body & Labs', 'الفحوصات'],
    ['medications', 'Medications', 'الأدوية'],
    ['specialists', 'Kidney Specialists', 'أطباء الكلى'],
    ['centers', 'Dialysis Centers', 'مراكز الغسيل'],
    ['ai', 'AI Assistant', 'مساعد AI'],
  ],
  nurse: [
    ['dashboard', 'Today', 'اليوم'],
    ['patients', 'Patients', 'المرضى'],
    ['appointments', 'Appointments', 'المواعيد'],
    ['dialysis', 'Sessions', 'الجلسات'],
    ['reports', 'Reports', 'التقارير'],
    ['labs', 'Labs', 'الفحوصات'],
    ['medications', 'Medications', 'الأدوية'],
    ['specialists', 'Kidney Specialists', 'أطباء الكلى'],
    ['centers', 'Dialysis Centers', 'مراكز الغسيل'],
    ['ai', 'AI Assistant', 'مساعد AI'],
  ],
  patient: [
    ['dashboard', 'My Health', 'صحتي'],
    ['myhealth', 'My Kidney Care', 'صحتي الكلوية'],
    ['nutrition', 'Nutrition', 'الغذاء'],
    ['labs', 'Body & Labs', 'جسمي وفحوصاتي'],
    ['appointments', 'Appointments', 'المواعيد'],
    ['dialysis', 'My Sessions', 'جلساتي'],
    ['medications', 'Medications', 'الأدوية'],
    ['specialists', 'Kidney Specialists', 'أطباء الكلى'],
    ['centers', 'Dialysis Centers', 'مراكز الغسيل'],
    ['ai', 'AI Assistant', 'مساعد AI'],
    ['reports', 'My Reports', 'تقاريري'],
  ],
};

export const KC_DEMO_SPECIALISTS = [];
export const KC_DEMO_CENTERS = [];

const ENTITY_ALIASES = {
  patient: 'patients',
  appointment: 'appointments',
  doctor: 'doctors',
  machine: 'machines',
  lab: 'labs',
  medication: 'medications',
  specialist: 'specialists',
  center: 'centers',
  user: 'users',
};

function getDataFetchers() {
  return {
    patients: [[() => kcApi('/patients'), (r) => { state.data.patients = r.patients || []; }]],
    appointments: can('appointments', 'view') ? [[() => kcApi('/appointments'), (r) => { state.data.appointments = r.appointments || []; }]] : [],
    doctors: can('doctors', 'view') ? [[() => kcApi('/doctors'), (r) => { state.data.doctors = r.doctors || []; }]] : [],
    dialysis: can('dialysis', 'view') ? [[() => kcApi('/dialysis'), (r) => { state.data.dialysis = r.sessions || []; }]] : [],
    staff: can('staff', 'view') ? [[() => kcApi('/staff'), (r) => { state.data.staff = r.staff || []; }]] : [],
    machines: can('machines', 'view') ? [[() => kcApi('/machines'), (r) => { state.data.machines = r.machines || []; }]] : [],
    labs: can('labs', 'view') ? [[() => kcApi('/labs'), (r) => { state.data.labs = r.labs || []; }]] : [],
    medications: can('medications', 'view') ? [[() => kcApi('/medications'), (r) => { state.data.medications = r.medications || []; }]] : [],
    specialists: can('specialists', 'view') ? [[() => kcApi('/specialists'), (r) => { state.data.specialists = r.specialists || []; }]] : [],
    centers: can('centers', 'view') ? [[() => kcApi('/centers'), (r) => { state.data.centers = r.centers || []; }]] : [],
    permissions: can('permissions', 'view') ? [[() => kcApi('/permissions'), (r) => { state.data.allPermissions = r.permissions || null; }]] : [],
    users: can('permissions', 'view') ? [[() => kcApi('/users'), (r) => { state.data.users = r.users || []; }]] : [],
    billing: can('billing', 'view')
      ? [
          [() => kcApi('/billing/plans'), (r) => { state.data.billing.plans = r.plans || []; }],
          [() => kcApi('/billing/subscription'), (r) => {
            state.data.billing.subscription = r.subscription || null;
            state.data.billing.usage = r.usage || null;
          }],
        ]
      : [],
    database: can('database', 'view')
      ? [
          [() => kcApi('/database/summary'), (r) => { state.data.dbSummary = r; }],
          [() => kcApi('/audit'), (r) => { state.data.audit = r.logs || []; }],
        ]
      : [],
    contact: can('contact', 'view') ? [[() => kcApi('/contact'), (r) => { state.data.contactMessages = r.messages || []; }]] : [],
    notifications: [[() => kcApi('/notifications'), (r) => { state.data.notifications = r.notifications || []; }]],
  };
}

async function runTrackedRequests(pairs, { silent = false } = {}) {
  const results = await Promise.all(
    pairs.map(([call, onSuccess]) =>
      call()
        .then(onSuccess)
        .catch((err) => ({ __error: err }))
    )
  );
  const errors = results.filter((r) => r && r.__error).map((r) => r.__error);

  const authError = errors.find((e) => e.status === 401);
  if (authError) {
    state.user = null;
    state.permissions = {};
    state.csrfToken = '';
    state.loadingData = false;
    state.loadError = tr('Your session has expired. Please sign in again.', 'انتهت جلستك. يرجى تسجيل الدخول مجدداً.');
    kcToast(state.loadError, 'warning');
    return { unauthorized: true };
  }

  if (errors.length && !silent) {
    state.loadError = errors[0].message || tr('Some records failed to load.', 'تعذر تحميل بعض السجلات.');
    kcToast(state.loadError, 'error');
  }

  return { ok: errors.length === 0 };
}

export async function loadAppData() {
  if (!state.user) return;
  state.loadingData = true;
  state.loadError = '';

  const pairs = Object.values(getDataFetchers()).flat();
  const outcome = await runTrackedRequests(pairs);
  state.loadingData = false;
  return outcome;
}

/**
 * Refresh only the dataset affected by a single CRUD mutation instead of reloading all 18 endpoints.
 */
export async function refreshEntityData(entity) {
  if (!state.user) return { ok: false };
  const raw = String(entity || '').replace(/^\/+/, '').split('/')[0].toLowerCase();
  const key = ENTITY_ALIASES[raw] || raw;
  const fetchers = getDataFetchers();
  const pairs = [...(fetchers[key] || [])];
  if (key === 'permissions' && fetchers.users) {
    pairs.push(...fetchers.users);
  }
  if (can('database', 'view') && key !== 'database' && fetchers.database) {
    pairs.push(...fetchers.database);
  }
  if (!pairs.length) {
    return loadAppData();
  }
  return runTrackedRequests(pairs, { silent: true });
}

export function kcPatient() {
  const all = state.data.patients || [];
  if (state.user?.role === 'patient') {
    return all.find((p) => p.id === state.user.patientId || p.email?.toLowerCase() === state.user.email?.toLowerCase()) || all[0] || {};
  }
  if (state.selectedPatientId) {
    const chosen = all.find((p) => p.id === state.selectedPatientId);
    if (chosen) return chosen;
  }
  return all[0] || {};
}

export function kcLatestLabs(pid) {
  return (state.data.labs || [])
    .filter((x) => x.patientId === pid)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] || null;
}

export function kcPatientMeds(pid) {
  return (state.data.medications || []).filter((x) => x.patientId === pid && x.status !== 'Stopped');
}

export function canOpenSection(v) {
  return v === 'dashboard' || !!(NAV[state.user?.role] || []).some((n) => n[0] === v);
}

export function dialysisStatusText(s) {
  return (
    {
      Scheduled: tr('Scheduled', 'مجدولة'),
      'In progress': tr('In progress', 'قيد الجلسة'),
      Completed: tr('Completed', 'مكتملة'),
      Cancelled: tr('Cancelled', 'ملغاة'),
    }[s] || s
  );
}

export function appointmentTypeText(t) {
  return (
    {
      Dialysis: tr('Dialysis', 'غسيل كلوي'),
      'Doctor review': tr('Doctor review', 'مراجعة طبيب'),
      Consultation: tr('Consultation', 'استشارة'),
    }[t] || t
  );
}

export function machineStatusText(s) {
  return (
    {
      Available: tr('Available', 'متاح'),
      'In Use': tr('In Use', 'قيد الاستخدام'),
      Maintenance: tr('Maintenance', 'صيانة'),
      Offline: tr('Offline', 'غير متصل'),
    }[s] || s
  );
}

export function staffRoleText(r) {
  return (
    {
      Nurse: tr('Nurse', 'ممرض/ة'),
      Technician: tr('Technician', 'فني'),
      Administrator: tr('Administrator', 'إداري'),
    }[r] || r
  );
}

export function patientStatusText(s) {
  return tr(s, { Active: 'نشط', Paused: 'متوقف', Review: 'قيد المراجعة' }[s] || s);
}
