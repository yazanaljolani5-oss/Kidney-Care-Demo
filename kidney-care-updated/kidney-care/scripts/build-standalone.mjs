import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { DEFAULT_PERMISSIONS, DEFAULT_PLANS, STARTER_CENTERS, STARTER_SPECIALISTS } from '../src/db/database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readB64(rel) {
  return fs.readFileSync(path.join(ROOT, rel)).toString('base64');
}

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*import\s+[^;]+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(?=(async\s+)?function\b|const\b|let\b|var\b|class\b)/g, '');
}

const css = [
  read('public/css/tokens.css'),
  read('public/css/public.css'),
  read('public/css/app.css'),
].join('\n');

const logoWebp = `data:image/webp;base64,${readB64('public/assets/images/logo.webp')}`;
const kidneyPng = `data:image/png;base64,${readB64('public/assets/images/kidney-hero.png')}`;
const faviconPng = `data:image/png;base64,${readB64('public/assets/images/favicon-32x32.png')}`;

const standaloneApiShim = `
/* Standalone Browser Persistence Engine (used when opened via file:// or static hosting without Node server) */
const KC_STAND_KEY = 'kcStandaloneDB_v2';
function kcStandIsoOffset(days = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + Number(days || 0));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
async function kcSha256(text) {
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'fnv_' + (h >>> 0).toString(16);
}
const KC_DEFAULT_PERMS = ${JSON.stringify(DEFAULT_PERMISSIONS)};
const KC_STARTER_SPECIALISTS = ${JSON.stringify(STARTER_SPECIALISTS)};
const KC_STARTER_CENTERS = ${JSON.stringify(STARTER_CENTERS)};
const KC_STARTER_PLANS = ${JSON.stringify(DEFAULT_PLANS)};
function kcStandSeed() {
  const demoHash = 'kc_salted_v1_demo123';
  return {
    currentUserId: null,
    users: [
      { id: 'USR-ADMIN', email: 'admin@kidneycare.demo', passHash: demoHash, name: 'Center Admin', role: 'admin', patientId: null, doctorId: null, isActive: true, emailVerified: true, totpEnabled: false },
      { id: 'USR-DOCTOR', email: 'doctor@kidneycare.demo', passHash: demoHash, name: 'Dr. Ahmad', role: 'doctor', patientId: null, doctorId: 'DR-001', isActive: true, emailVerified: true, totpEnabled: false },
      { id: 'USR-NURSE', email: 'nurse@kidneycare.demo', passHash: demoHash, name: 'Nurse Sara', role: 'nurse', patientId: null, doctorId: null, isActive: true, emailVerified: true, totpEnabled: false },
      { id: 'USR-PATIENT', email: 'patient@kidneycare.demo', passHash: demoHash, name: 'Yazan Aljolani', role: 'patient', patientId: 'KC-1001', doctorId: null, isActive: true, emailVerified: true, totpEnabled: false },
    ],
    patients: [
      { id: 'KC-1001', name: 'Yazan Aljolani', email: 'patient@kidneycare.demo', phone: '+962 7 9000 3001', doctor: 'Dr. Ahmad', status: 'Active', schedule: 'Sat · Mon · Wed', vascularAccess: 'AV Fistula (Left Arm)', notes: 'Primary dialysis patient' },
      { id: 'KC-1002', name: 'Sara Khalil', email: 'Not recorded', phone: 'Not recorded', doctor: 'Dr. Ahmad', status: 'Active', schedule: 'Sun · Tue · Thu', vascularAccess: 'AV Fistula', notes: '' },
      { id: 'KC-1003', name: 'Omar Haddad', email: 'Not recorded', phone: 'Not recorded', doctor: 'Dr. Ahmad', status: 'Review', schedule: 'Mon · Wed · Fri', vascularAccess: 'Tunneled Catheter', notes: 'Pending electrolyte review' },
      { id: 'KC-1004', name: 'Lina Saleh', email: 'Not recorded', phone: 'Not recorded', doctor: 'Not assigned', status: 'Active', schedule: 'Tue · Thu · Sat', vascularAccess: 'Not recorded', notes: '' },
      { id: 'KC-1005', name: 'Khaled Nasser', email: 'Not recorded', phone: 'Not recorded', doctor: 'Not assigned', status: 'Paused', schedule: 'Not scheduled', vascularAccess: 'Not recorded', notes: '' },
    ],
    doctors: [
      { id: 'DR-001', name: 'Dr. Ahmad', specialty: 'Nephrology', phone: '+962 7 9000 1001', email: 'ahmad@kidneycare.demo', room: 'Clinic 1', status: 'Available' },
      { id: 'DR-002', name: 'Dr. Lina Haddad', specialty: 'Nephrology', phone: '+962 7 9000 1002', email: 'lina@kidneycare.demo', room: 'Clinic 2', status: 'Available' },
      { id: 'DR-003', name: 'Dr. Omar Saleh', specialty: 'Internal Medicine', phone: '+962 7 9000 1003', email: 'omar@kidneycare.demo', room: 'Clinic 3', status: 'On leave' },
      { id: 'DR-004', name: 'Dr. Sara Nasser', specialty: 'Nephrology', phone: '+962 7 9000 1004', email: 'sara@kidneycare.demo', room: 'Clinic 4', status: 'Available' },
    ],
    appointments: [
      { id: 'AP-1001', date: kcStandIsoOffset(0), time: '18:00', patient: 'Yazan Aljolani', patientId: 'KC-1001', doctor: 'Dr. Ahmad', chair: 'C-04', type: 'Dialysis', status: 'In progress', notes: 'Regular dialysis session.' },
      { id: 'AP-1002', date: kcStandIsoOffset(0), time: '16:00', patient: 'Sara Khalil', patientId: 'KC-1002', doctor: 'Dr. Ahmad', chair: 'C-02', type: 'Dialysis', status: 'Completed', notes: 'Session completed.' },
      { id: 'AP-1003', date: kcStandIsoOffset(0), time: '14:00', patient: 'Omar Haddad', patientId: 'KC-1003', doctor: 'Dr. Ahmad', chair: 'C-07', type: 'Dialysis', status: 'Scheduled', notes: 'Routine treatment.' },
      { id: 'AP-1004', date: kcStandIsoOffset(1), time: '17:30', patient: 'Lina Saleh', patientId: 'KC-1004', doctor: 'Dr. Ahmad', chair: 'C-03', type: 'Dialysis', status: 'Scheduled', notes: 'Standard session.' },
      { id: 'AP-1005', date: kcStandIsoOffset(2), time: '15:30', patient: 'Khaled Nasser', patientId: 'KC-1005', doctor: 'Dr. Ahmad', chair: 'C-06', type: 'Doctor review', status: 'Scheduled', notes: 'Clinical follow-up.' },
    ],
    dialysis: [
      { id: 'DS-1001', date: kcStandIsoOffset(0), start: '18:00', duration: '02:30', patient: 'Yazan Aljolani', patientId: 'KC-1001', doctor: 'Dr. Ahmad', chair: 'C-04', status: 'In progress', preWeight: '68', postWeight: '', fluidRemoved: '', notes: '' },
      { id: 'DS-1002', date: kcStandIsoOffset(0), start: '16:00', duration: '02:30', patient: 'Sara Khalil', patientId: 'KC-1002', doctor: 'Dr. Ahmad', chair: 'C-02', status: 'Completed', preWeight: '72', postWeight: '70.5', fluidRemoved: '1.5', notes: 'Completed as recorded.' },
      { id: 'DS-1003', date: kcStandIsoOffset(0), start: '14:00', duration: '02:30', patient: 'Omar Haddad', patientId: 'KC-1003', doctor: 'Dr. Ahmad', chair: 'C-07', status: 'Scheduled', preWeight: '', postWeight: '', fluidRemoved: '', notes: '' },
      { id: 'DS-1004', date: kcStandIsoOffset(1), start: '10:00', duration: '03:00', patient: 'Yazan Aljolani', patientId: 'KC-1001', doctor: 'Dr. Ahmad', chair: 'C-01', status: 'Scheduled', preWeight: '', postWeight: '', fluidRemoved: '', notes: 'Next scheduled session.' },
      { id: 'DS-1005', date: kcStandIsoOffset(-2), start: '16:00', duration: '03:00', patient: 'Yazan Aljolani', patientId: 'KC-1001', doctor: 'Dr. Ahmad', chair: 'C-04', status: 'Completed', preWeight: '69.2', postWeight: '67.4', fluidRemoved: '1.8', notes: 'Tolerated session well.' },
      { id: 'DS-1006', date: kcStandIsoOffset(-4), start: '16:00', duration: '03:00', patient: 'Yazan Aljolani', patientId: 'KC-1001', doctor: 'Dr. Ahmad', chair: 'C-04', status: 'Completed', preWeight: '69.6', postWeight: '67.5', fluidRemoved: '2.1', notes: 'Routine hemodialysis.' },
    ],
    staff: [
      { id: 'ST-001', name: 'Maya Hassan', role: 'Nurse', department: 'Dialysis Unit', phone: '+962 7 9000 2001', email: 'maya@kidneycare.demo', status: 'Active' },
      { id: 'ST-002', name: 'Khaled Nasser', role: 'Technician', department: 'Biomedical', phone: '+962 7 9000 2002', email: 'khaled@kidneycare.demo', status: 'Active' },
      { id: 'ST-003', name: 'Rania Saleh', role: 'Nurse', department: 'Dialysis Unit', phone: '+962 7 9000 2003', email: 'rania@kidneycare.demo', status: 'On leave' },
      { id: 'ST-004', name: 'Omar Faris', role: 'Administrator', department: 'Center Administration', phone: '+962 7 9000 2004', email: 'omar@kidneycare.demo', status: 'Active' },
    ],
    machines: [
      { id: 'M-01', model: 'Fresenius 5008S', chair: 'C-01', room: 'Dialysis A', status: 'Available', lastMaintenance: '2026-11-10', nextMaintenance: '2027-02-10', notes: 'Routine maintenance recorded.' },
      { id: 'M-02', model: 'Fresenius 5008S', chair: 'C-02', room: 'Dialysis A', status: 'In Use', lastMaintenance: '2026-11-12', nextMaintenance: '2027-02-12', notes: '' },
      { id: 'M-03', model: 'B. Braun Dialog+', chair: 'C-03', room: 'Dialysis A', status: 'Maintenance', lastMaintenance: '2026-10-28', nextMaintenance: '2026-12-05', notes: 'Scheduled service.' },
      { id: 'M-04', model: 'B. Braun Dialog+', chair: 'C-04', room: 'Dialysis B', status: 'Available', lastMaintenance: '2026-11-15', nextMaintenance: '2027-02-15', notes: '' },
      { id: 'M-05', model: 'Nipro Surdial X', chair: 'C-05', room: 'Dialysis B', status: 'Offline', lastMaintenance: '2026-09-20', nextMaintenance: '2026-12-20', notes: 'Awaiting technical review.' },
      { id: 'M-06', model: 'Nipro Surdial X', chair: 'C-06', room: 'Dialysis B', status: 'Available', lastMaintenance: '2026-11-18', nextMaintenance: '2027-02-18', notes: '' },
    ],
    labs: [
      { id: 'LAB-1001', patientId: 'KC-1001', date: kcStandIsoOffset(-2), creatinine: '6.4', egfr: '12', potassium: '4.8', sodium: '139', phosphate: '4.3', weight: '68.5', bp: '128/80', notes: 'Pre-dialysis routine lab panel.' },
      { id: 'LAB-1002', patientId: 'KC-1003', date: kcStandIsoOffset(-1), creatinine: '7.1', egfr: '10', potassium: '5.5', sodium: '137', phosphate: '4.9', weight: '74.0', bp: '145/90', notes: 'Flagged for potassium review.' },
      { id: 'LAB-1003', patientId: 'KC-1001', date: kcStandIsoOffset(-5), creatinine: '6.7', egfr: '11', potassium: '4.9', sodium: '138', phosphate: '4.6', weight: '69.0', bp: '130/82', notes: 'Prior weekly chemistry check.' },
      { id: 'LAB-1004', patientId: 'KC-1002', date: kcStandIsoOffset(-3), creatinine: '5.2', egfr: '15', potassium: '4.4', sodium: '140', phosphate: '4.1', weight: '71.2', bp: '122/78', notes: 'Stable electrolytes.' },
    ],
    medications: [
      { id: 'MED-1001', patientId: 'KC-1001', name: 'Sevelamer Carbonate', dose: '800 mg', time: 'With meals', status: 'Active', note: 'Phosphate binder — confirm dose with renal team.' },
      { id: 'MED-1002', patientId: 'KC-1001', name: 'Amlodipine', dose: '5 mg', time: 'Morning', status: 'Active', note: 'Blood pressure medication as prescribed.' },
      { id: 'MED-1003', patientId: 'KC-1002', name: 'Epoetin Alfa', dose: '4000 IU', time: 'During dialysis', status: 'Active', note: 'Anemia management per nephrologist order.' },
    ],
    specialists: KC_STARTER_SPECIALISTS.map(x => ({ ...x })),
    centers: KC_STARTER_CENTERS.map(x => ({ ...x })),
    notifications: [
      { id: 'NTF-1001', title: 'Welcome to Kidney Care Demo', message: 'Offline browser workspace ready with local persistence.', status: 'unread', createdAt: new Date().toISOString() },
    ],
    subscription: { planId: 'pro', status: 'active', billingCycle: 'monthly', currentPeriodEnd: kcStandIsoOffset(30) },
    permissions: JSON.parse(JSON.stringify(KC_DEFAULT_PERMS)),
    contactMessages: [],
    audit: [],
  };
}
function kcLoadStand() {
  try {
    const raw = JSON.parse(localStorage.getItem(KC_STAND_KEY) || 'null');
    if (raw && Array.isArray(raw.users) && Array.isArray(raw.patients)) {
      if (!Array.isArray(raw.specialists)) raw.specialists = KC_STARTER_SPECIALISTS.map(x => ({ ...x }));
      if (!Array.isArray(raw.centers)) raw.centers = KC_STARTER_CENTERS.map(x => ({ ...x }));
      if (!Array.isArray(raw.notifications)) raw.notifications = [];
      if (!raw.subscription) raw.subscription = { planId: 'pro', status: 'active', billingCycle: 'monthly', currentPeriodEnd: kcStandIsoOffset(30) };
      if (!raw.permissions) raw.permissions = JSON.parse(JSON.stringify(KC_DEFAULT_PERMS));
      if (!raw.permissions.admin?.billing) {
        raw.permissions.admin = { ...(raw.permissions.admin || {}), billing: ['view', 'edit'], specialists: ['view', 'create', 'edit', 'delete'], centers: ['view', 'create', 'edit', 'delete'] };
      }
      return raw;
    }
  } catch {}
  const fresh = kcStandSeed();
  try { localStorage.setItem(KC_STAND_KEY, JSON.stringify(fresh)); } catch {}
  return fresh;
}
function kcSaveStand(db) {
  try { localStorage.setItem(KC_STAND_KEY, JSON.stringify(db)); } catch {}
}
function kcStandAudit(db, user, action, resource, details) {
  db.audit.unshift({ id: 'AUD-' + Date.now(), actor: user ? user.name + ' (' + user.role + ')' : 'Public', actorRole: user?.role || 'public', action, resource, details, time: new Date().toISOString() });
  db.audit = db.audit.slice(0, 100);
}
async function kcVerifyStandPass(pass, stored) {
  if (stored === 'kc_salted_v1_demo123') return pass === 'demo123';
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  return (await kcSha256(parts[0] + ':' + pass)) === parts[1];
}
async function kcHashStandPass(pass) {
  const salt = Math.random().toString(36).slice(2, 10);
  return salt + ':' + (await kcSha256(salt + ':' + pass));
}

async function kcStandaloneApi(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const db = kcLoadStand();
  const curUser = db.users.find(u => u.id === db.currentUserId) || null;
  const pubUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, patientId: u.patientId || null, doctorId: u.doctorId || null, isActive: u.isActive !== false, emailVerified: u.emailVerified !== false, totpEnabled: !!u.totpEnabled });
  const visibleIds = () => {
    if (!curUser) return [];
    if (curUser.role === 'admin' || curUser.role === 'nurse') return null;
    if (curUser.role === 'patient') return db.patients.filter(p => p.id === curUser.patientId || p.email.toLowerCase() === curUser.email.toLowerCase()).map(p => p.id);
    if (curUser.role === 'doctor') return db.patients.filter(p => p.doctor === curUser.name).map(p => p.id);
    return [];
  };
  const canSee = (pidOrName) => {
    const vis = visibleIds();
    if (vis === null) return true;
    if (vis.includes(pidOrName)) return true;
    const pat = db.patients.find(p => p.id === pidOrName || p.name === pidOrName);
    return !!(pat && vis.includes(pat.id));
  };
  const rolePerms = (role) => (db.permissions && db.permissions[role]) || KC_DEFAULT_PERMS[role] || {};
  const checkPerm = (res, act) => {
    if (!curUser) throw new Error('Authentication required.');
    const allowed = rolePerms(curUser.role)?.[res];
    if (!allowed || !allowed.includes(act)) throw new Error('Permission denied.');
  };

  if (path === '/health') return { ok: true, status: 'healthy', database: 'standalone-browser' };
  if (path === '/auth/me') {
    if (!curUser) return { authenticated: false, user: null, permissions: {} };
    return { authenticated: true, user: pubUser(curUser), permissions: rolePerms(curUser.role), demoMode: true };
  }
  if (path === '/auth/login' && method === 'POST') {
    const aliases = { admin: 'admin@kidneycare.demo', doctor: 'doctor@kidneycare.demo', nurse: 'nurse@kidneycare.demo', patient: 'patient@kidneycare.demo' };
    const raw = String(body.email || '').trim().toLowerCase();
    const email = aliases[raw] || raw;
    const u = db.users.find(x => x.email.toLowerCase() === email);
    if (!u || !(await kcVerifyStandPass(String(body.password || ''), u.passHash))) throw new Error('Invalid email or password.');
    if (body.role && u.role !== body.role) throw new Error('Selected role does not match this account.');
    db.currentUserId = u.id;
    kcStandAudit(db, u, 'login', 'auth', u.email);
    kcSaveStand(db);
    return { user: pubUser(u), permissions: rolePerms(u.role) };
  }
  if (path === '/auth/register' && method === 'POST') {
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const pass = String(body.password || '');
    if (fullName.length < 2) throw new Error('Full name must be at least 2 characters.');
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) throw new Error('Please provide a valid email address.');
    if (pass.length < 8 || !/[A-Za-z]/.test(pass) || !/\\d/.test(pass)) throw new Error('Password must be 8+ chars with letters and numbers.');
    if (db.users.some(x => x.email.toLowerCase() === email)) throw new Error('An account with this email already exists.');
    const patId = 'KC-' + (1001 + db.patients.length);
    db.patients.unshift({ id: patId, name: fullName, email, phone: body.phone || 'Not recorded', doctor: 'Not assigned', status: 'Active', schedule: 'Not scheduled', vascularAccess: 'Not recorded', notes: 'Self-registered' });
    const newUser = { id: 'USR-' + Date.now(), email, passHash: await kcHashStandPass(pass), name: fullName, role: 'patient', patientId: patId, isActive: true, emailVerified: true, totpEnabled: false };
    db.users.push(newUser);
    db.currentUserId = newUser.id;
    kcStandAudit(db, newUser, 'register', 'auth', email);
    kcSaveStand(db);
    return { user: pubUser(newUser), permissions: rolePerms('patient') };
  }
  if (path === '/auth/onboarding' && method === 'POST') {
    const email = String(body.adminEmail || '').trim().toLowerCase();
    const fullName = String(body.adminName || '').trim();
    const pass = String(body.password || '');
    if (fullName.length < 2) throw new Error('Admin name is required.');
    if (!email || db.users.some(x => x.email.toLowerCase() === email)) throw new Error('Valid unused email is required.');
    if (pass.length < 8) throw new Error('Password must be at least 8 characters.');
    const newUser = { id: 'USR-' + Date.now(), email, passHash: await kcHashStandPass(pass), name: fullName, role: 'admin', patientId: null, isActive: true, emailVerified: true, totpEnabled: false };
    db.users.push(newUser);
    db.currentUserId = newUser.id;
    db.subscription = { planId: body.planId || 'pro', status: 'active', billingCycle: 'monthly', currentPeriodEnd: kcStandIsoOffset(30) };
    kcSaveStand(db);
    return { user: pubUser(newUser), permissions: rolePerms('admin') };
  }
  if (path === '/auth/forgot-password' && method === 'POST') {
    return { ok: true, demoResetToken: 'DEMO-RESET-1234', message: 'Demo mode reset token generated.' };
  }
  if (path === '/auth/reset-password' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const u = db.users.find(x => x.email.toLowerCase() === email);
    if (u && body.newPassword) {
      u.passHash = await kcHashStandPass(String(body.newPassword));
      kcSaveStand(db);
    }
    return { ok: true };
  }
  if (path === '/auth/resend-verification' && method === 'POST') {
    return { ok: true, verificationToken: 'DEMO-VERIFY-1234' };
  }
  if (path === '/auth/verify-email' && method === 'POST') {
    if (curUser) { curUser.emailVerified = true; kcSaveStand(db); }
    return { ok: true };
  }
  if (path === '/auth/2fa/setup' && method === 'POST') {
    return { secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/KidneyCare:Demo?secret=JBSWY3DPEHPK3PXP&issuer=KidneyCare' };
  }
  if (path === '/auth/2fa/enable' && method === 'POST') {
    if (curUser) { curUser.totpEnabled = true; kcSaveStand(db); }
    return { ok: true };
  }
  if (path === '/auth/2fa/disable' && method === 'POST') {
    if (curUser) { curUser.totpEnabled = false; kcSaveStand(db); }
    return { ok: true };
  }
  if (path === '/auth/logout' && method === 'POST') {
    db.currentUserId = null; kcSaveStand(db); return { ok: true };
  }
  if (path === '/auth/change-password' && method === 'POST') {
    if (!curUser) throw new Error('Authentication required.');
    if (!(await kcVerifyStandPass(String(body.currentPassword || ''), curUser.passHash))) throw new Error('Current password is incorrect.');
    curUser.passHash = await kcHashStandPass(String(body.newPassword || ''));
    kcStandAudit(db, curUser, 'edit', 'password', curUser.email);
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/contact' && method === 'POST') {
    if (body.website) return { ok: true, id: 'accepted' };
    const id = 'MSG-' + Date.now().toString(36).toUpperCase();
    db.contactMessages.unshift({ id, name: body.name, email: body.email, phone: body.phone || '', subject: body.subject, message: body.message, lang: body.lang || 'en', status: 'new', createdAt: new Date().toISOString() });
    kcStandAudit(db, null, 'create', 'contact', body.subject);
    kcSaveStand(db);
    return { ok: true, id };
  }
  if (path === '/contact' && method === 'GET') { checkPerm('contact', 'view'); return { messages: db.contactMessages }; }
  if (path.startsWith('/contact/') && method === 'PATCH') {
    checkPerm('contact', 'edit');
    const id = decodeURIComponent(path.split('/')[2]);
    const msg = db.contactMessages.find(m => m.id === id);
    if (msg) msg.status = body.status;
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/users' && method === 'GET') { checkPerm('permissions', 'view'); return { users: db.users.map(pubUser) }; }
  if (path === '/users' && method === 'POST') {
    checkPerm('permissions', 'edit');
    const email = String(body.email || '').trim().toLowerCase();
    if (db.users.some(x => x.email.toLowerCase() === email)) throw new Error('Email already exists.');
    const u = { id: 'USR-' + Date.now(), email, passHash: await kcHashStandPass(String(body.password || '')), name: String(body.fullName || '').trim(), role: body.role || 'admin', patientId: body.patientId || null, doctorId: body.doctorId || null, isActive: true, emailVerified: true, totpEnabled: false };
    db.users.push(u);
    kcStandAudit(db, curUser, 'create', 'user', u.name + ' (' + u.role + ')');
    kcSaveStand(db);
    return { user: pubUser(u) };
  }
  if (path.startsWith('/users/') && method === 'PATCH') {
    checkPerm('permissions', 'edit');
    const id = decodeURIComponent(path.split('/')[2]);
    const u = db.users.find(x => x.id === id);
    if (!u) throw new Error('User not found.');
    if (body.name !== undefined) u.name = String(body.name).trim();
    if (body.role !== undefined) u.role = body.role;
    if (body.isActive !== undefined) u.isActive = !!body.isActive;
    if (body.patientId !== undefined) u.patientId = body.patientId || null;
    if (body.doctorId !== undefined) u.doctorId = body.doctorId || null;
    if (body.newPassword) u.passHash = await kcHashStandPass(String(body.newPassword));
    kcStandAudit(db, curUser, 'edit', 'user', u.email);
    kcSaveStand(db);
    return { user: pubUser(u) };
  }
  if (path.startsWith('/users/') && method === 'DELETE') {
    checkPerm('permissions', 'edit');
    const id = decodeURIComponent(path.split('/')[2]);
    db.users = db.users.filter(x => x.id !== id || x.id === curUser?.id);
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/permissions' && method === 'GET') {
    checkPerm('permissions', 'view');
    return { permissions: db.permissions || KC_DEFAULT_PERMS };
  }
  if (path.startsWith('/permissions/') && method === 'PUT') {
    checkPerm('permissions', 'edit');
    const role = decodeURIComponent(path.split('/')[2] || '');
    if (!db.permissions) db.permissions = JSON.parse(JSON.stringify(KC_DEFAULT_PERMS));
    db.permissions[role] = body.permissions || {};
    kcStandAudit(db, curUser, 'edit', 'permissions', role);
    kcSaveStand(db);
    return { permissions: db.permissions };
  }
  if (path === '/notifications' && method === 'GET') {
    if (!curUser) throw new Error('Authentication required.');
    return { notifications: db.notifications || [] };
  }
  if (path.startsWith('/notifications/') && method === 'PATCH') {
    if (!curUser) throw new Error('Authentication required.');
    const id = decodeURIComponent(path.split('/')[2]);
    const n = (db.notifications || []).find(x => x.id === id);
    if (n) n.status = body.status || 'read';
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/notifications/read-all' && method === 'POST') {
    if (!curUser) throw new Error('Authentication required.');
    db.notifications = (db.notifications || []).map(n => ({ ...n, status: 'read' }));
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/notifications/send-reminders' && method === 'POST') {
    checkPerm('appointments', 'view');
    return { remindersSent: (db.appointments || []).filter(a => a.status === 'Scheduled').length };
  }
  if (path === '/billing/plans' && method === 'GET') {
    checkPerm('billing', 'view');
    return { plans: KC_STARTER_PLANS };
  }
  if (path === '/billing/subscription' && method === 'GET') {
    checkPerm('billing', 'view');
    const sub = db.subscription || { planId: 'pro', status: 'active', billingCycle: 'monthly' };
    const plan = KC_STARTER_PLANS.find(p => p.id === sub.planId) || KC_STARTER_PLANS[0];
    return {
      subscription: { ...sub, planName: plan.name, planNameAr: plan.nameAr, maxPatients: plan.maxPatients, maxMachines: plan.maxMachines, maxStaff: plan.maxStaff },
      usage: { patients: db.patients.length, maxPatients: plan.maxPatients, machines: db.machines.length, maxMachines: plan.maxMachines, staff: db.staff.length, maxStaff: plan.maxStaff },
    };
  }
  if (path === '/billing/checkout' && method === 'POST') {
    checkPerm('billing', 'edit');
    const planId = body.planId || 'pro';
    db.subscription = { planId, status: 'active', billingCycle: 'monthly', currentPeriodEnd: kcStandIsoOffset(30) };
    kcStandAudit(db, curUser, 'edit', 'billing', planId);
    kcSaveStand(db);
    return { ok: true, subscription: db.subscription };
  }
  if (path === '/specialists' && method === 'GET') {
    checkPerm('specialists', 'view');
    return { specialists: db.specialists || [] };
  }
  if (path === '/specialists' && method === 'POST') {
    checkPerm('specialists', 'create');
    const item = { id: 'DR-SP-' + Date.now().toString().slice(-4), tenantId: 'local', ...body };
    db.specialists.unshift(item);
    kcSaveStand(db);
    return { specialist: item };
  }
  if (path.startsWith('/specialists/') && method === 'DELETE') {
    checkPerm('specialists', 'delete');
    const id = decodeURIComponent(path.split('/')[2]);
    db.specialists = (db.specialists || []).filter(x => x.id !== id);
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/centers' && method === 'GET') {
    checkPerm('centers', 'view');
    return { centers: db.centers || [] };
  }
  if (path === '/centers' && method === 'POST') {
    checkPerm('centers', 'create');
    const item = { id: 'CTR-' + Date.now().toString().slice(-4), tenantId: 'local', ...body };
    db.centers.unshift(item);
    kcSaveStand(db);
    return { center: item };
  }
  if (path.startsWith('/centers/') && method === 'DELETE') {
    checkPerm('centers', 'delete');
    const id = decodeURIComponent(path.split('/')[2]);
    db.centers = (db.centers || []).filter(x => x.id !== id);
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/database/backup-now' && method === 'POST') {
    checkPerm('database', 'export');
    return { ok: true, destination: 'browser-download', fileName: 'kidneycare-demo-backup-' + kcStandIsoOffset(0) + '.json' };
  }
  if (path === '/database/import' && method === 'POST') {
    checkPerm('database', 'import');
    const src = body.data || {};
    let importedCollections = 0;
    const keyMap = { kcPatients_v1: 'patients', kcDoctors_v1: 'doctors', kcAppointments_v1: 'appointments', kcDialysisSessions_v1: 'dialysis', kcStaff_v1: 'staff', kcMachines_v1: 'machines', kcLabRecords_v1: 'labs', kcMedications_v1: 'medications' };
    for (const [k, col] of Object.entries(keyMap)) {
      if (Array.isArray(src[k])) { db[col] = src[k]; importedCollections++; }
    }
    kcSaveStand(db);
    return { ok: true, importedCollections };
  }
  if (/^\\/patients\\/[^/]+\\/export$/.test(path) && method === 'GET') {
    const id = decodeURIComponent(path.split('/')[2]);
    const pat = db.patients.find(p => p.id === id);
    if (!pat) throw new Error('Patient not found.');
    return {
      exportedAt: new Date().toISOString(),
      patient: pat,
      appointments: db.appointments.filter(a => a.patientId === id),
      dialysis: db.dialysis.filter(d => d.patientId === id),
      labs: db.labs.filter(l => l.patientId === id),
      medications: db.medications.filter(m => m.patientId === id),
    };
  }
  if (/^\\/patients\\/[^/]+\\/anonymize$/.test(path) && method === 'POST') {
    checkPerm('patients', 'edit');
    const id = decodeURIComponent(path.split('/')[2]);
    const pat = db.patients.find(p => p.id === id);
    if (!pat) throw new Error('Patient not found.');
    pat.name = 'Anonymized Patient ' + id;
    pat.email = 'redacted@anonymized.local';
    pat.phone = 'Redacted';
    pat.notes = 'Anonymized per GDPR request';
    kcSaveStand(db);
    return { ok: true };
  }
  if (path === '/audit') { checkPerm('database', 'view'); return { logs: db.audit }; }
  if (path === '/database/summary') {
    checkPerm('database', 'view');
    return { engine: 'browser-standalone', counts: { patients: db.patients.length, doctors: db.doctors.length, appointments: db.appointments.length, dialysis_sessions: db.dialysis.length, staff: db.staff.length, machines: db.machines.length, lab_records: db.labs.length, medications: db.medications.length, contactMessages: db.contactMessages.length, users: db.users.length } };
  }
  if (path === '/database/export') {
    checkPerm('database', 'export');
    return { app: 'Kidney Care', version: '2.0.0', exportedAt: new Date().toISOString(), data: { kcPatients_v1: db.patients, kcDoctors_v1: db.doctors, kcAppointments_v1: db.appointments, kcDialysisSessions_v1: db.dialysis, kcStaff_v1: db.staff, kcMachines_v1: db.machines, kcLabRecords_v1: db.labs, kcMedications_v1: db.medications } };
  }
  if (path === '/database/reset' && method === 'POST') {
    checkPerm('database', 'reset');
    const fresh = kcStandSeed();
    fresh.users = db.users; fresh.currentUserId = db.currentUserId; fresh.contactMessages = db.contactMessages;
    kcSaveStand(fresh);
    return { ok: true };
  }
  if (path === '/ai/chat' && method === 'POST') {
    checkPerm('ai', 'view');
    const q = String(body.message || '');
    const ar = body.lang === 'ar';
    const pid = curUser.role === 'patient' ? (visibleIds()[0] || '') : (body.patientId || db.patients[0]?.id || '');
    const lab = db.labs.find(l => l.patientId === pid);
    const meds = db.medications.filter(m => m.patientId === pid && m.status === 'Active');
    const sess = db.dialysis.filter(s => s.patientId === pid);
    let reply = ar ? 'أستطيع مساعدتك في مراجعة الجلسات والفحوصات والأدوية والتغذية ومراكز الغسيل.' : 'I can help you review recorded sessions, labs, medications, nutrition signals, and nearby centers.';
    if (/egfr|creatinine|potassium|فحص|تحليل/i.test(q)) {
      reply = lab ? (ar ? \`آخر فحص (\${lab.date}): eGFR \${lab.egfr||'—'}، البوتاسيوم \${lab.potassium||'—'}، الضغط \${lab.bp||'—'}.\` : \`Latest lab (\${lab.date}): eGFR \${lab.egfr||'—'}, Potassium \${lab.potassium||'—'}, BP \${lab.bp||'—'}.\`) : (ar ? 'لا توجد فحوصات مسجلة لهذا المريض.' : 'No lab records stored for this patient.');
    } else if (/med|drug|دواء|أدوية/i.test(q)) {
      reply = meds.length ? (ar ? 'الأدوية النشطة: ' + meds.map(m => m.name).join('، ') : 'Active medications: ' + meds.map(m => m.name).join(', ')) : (ar ? 'لا توجد أدوية نشطة.' : 'No active medications.');
    } else if (/session|dialysis|جلسة|غسيل/i.test(q)) {
      reply = ar ? \`يوجد \${sess.length} جلسة غسيل مسجلة.\` : \`Found \${sess.length} recorded dialysis session(s).\`;
    } else if (/eat|food|diet|أكل|غذاء/i.test(q)) {
      reply = ar ? 'الغذاء الكلوي يعتمد على أهداف البوتاسيوم والفوسفور والصوديوم والسوائل مع أخصائي التغذية.' : 'Renal diets depend on potassium, phosphate, sodium, and fluid targets set with your renal dietitian.';
    }
    return { reply };
  }

  // Generic collection CRUD
  const map = { patients: 'patients', doctors: 'doctors', appointments: 'appointments', dialysis: 'dialysis', staff: 'staff', machines: 'machines', labs: 'labs', medications: 'medications' };
  const parts = path.split('/').filter(Boolean);
  const col = map[parts[0]];
  if (!col) throw new Error('Unknown endpoint: ' + path);
  const id = parts[1] ? decodeURIComponent(parts[1]) : null;
  const list = db[col];

  if (method === 'GET') {
    if (parts[0] !== 'patients' || curUser?.role !== 'patient') checkPerm(parts[0], 'view');
    const out = ['patients','appointments','dialysis','labs','medications'].includes(parts[0])
      ? list.filter(r => canSee(r.patientId || r.id || r.patient))
      : list;
    return { [parts[0] === 'dialysis' ? 'sessions' : parts[0]]: out };
  }
  if (method === 'POST') {
    checkPerm(parts[0], 'create');
    const item = { ...body };
    if (!item.id) item.id = parts[0].slice(0, 2).toUpperCase() + '-' + Date.now().toString().slice(-5);
    if (parts[0] === 'appointments') {
      const pat = db.patients.find(p => p.id === item.patientId || p.name === item.patient);
      if (!pat) throw new Error('Selected patient does not exist.');
      item.patient = pat.name; item.patientId = pat.id;
      if (item.status !== 'Cancelled' && list.some(a => a.status !== 'Cancelled' && a.date === item.date && a.time === item.time && a.chair.toLowerCase() === String(item.chair || '').toLowerCase())) {
        throw new Error('Chair ' + item.chair + ' is already booked at ' + item.time);
      }
    }
    if (parts[0] === 'dialysis') {
      const pat = db.patients.find(p => p.id === item.patientId || p.name === item.patient);
      if (pat) { item.patient = pat.name; item.patientId = pat.id; }
    }
    list.unshift(item);
    kcStandAudit(db, curUser, 'create', parts[0], item.name || item.patient || item.id);
    kcSaveStand(db);
    return { item };
  }
  if (method === 'PUT' && id) {
    checkPerm(parts[0], 'edit');
    const idx = list.findIndex(x => x.id === id);
    if (idx < 0) throw new Error('Record not found.');
    const updated = { ...list[idx], ...body, id };
    if (parts[0] === 'appointments' || parts[0] === 'dialysis') {
      const pat = db.patients.find(p => p.id === updated.patientId || p.name === updated.patient);
      if (pat) { updated.patient = pat.name; updated.patientId = pat.id; }
    }
    list[idx] = updated;
    kcStandAudit(db, curUser, 'edit', parts[0], id);
    kcSaveStand(db);
    return { item: updated };
  }
  if (method === 'DELETE' && id) {
    checkPerm(parts[0], parts[0] === 'appointments' ? 'cancel' : 'delete');
    if (parts[0] === 'appointments') {
      const a = list.find(x => x.id === id);
      if (a) a.status = 'Cancelled';
    } else {
      db[col] = list.filter(x => x.id !== id);
    }
    kcStandAudit(db, curUser, 'delete', parts[0], id);
    kcSaveStand(db);
    return { ok: true };
  }
  throw new Error('Unsupported operation');
}
`;

let js = [
  standaloneApiShim,
  stripModuleSyntax(read('public/js/locales.js')),
  stripModuleSyntax(read('public/js/core.js')),
  stripModuleSyntax(read('public/js/publicPages.js')),
  stripModuleSyntax(read('public/js/clinicalData.js')),
  stripModuleSyntax(read('public/js/reportPrint.js')),
  stripModuleSyntax(read('public/js/viewsDashboards.js')),
  stripModuleSyntax(read('public/js/viewsAdmin.js')),
  stripModuleSyntax(read('public/js/clinicalViews.js')),
  stripModuleSyntax(read('public/js/clinicalModals.js')),
  stripModuleSyntax(read('public/js/main.js')),
].join('\n\n');

// Patch kcApi so ONLY explicit file:// standalone demo mode uses kcStandaloneApi.
// In HTTP/HTTPS deployments, network errors are reported explicitly without silent localStorage fallback.
js = js.replace(
  /export async function kcApi\(path, options = \{\}\) \{[\s\S]*?return data;\n\}/,
  ''
);
js = js.replace(
  /async function kcApi\(path, options = \{\}\) \{[\s\S]*?throw err;\n  \}\n  return data;\n\}/,
  `async function kcApi(path, options = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(tr('You appear to be offline. Check your internet connection and try again.', 'يبدو أنك غير متصل بالإنترنت. تحقق من الاتصال وحاول مجدداً.'));
  }
  if (location.protocol === 'file:') {
    return await kcStandaloneApi(path, options);
  }
  const method = (options.method || 'GET').toUpperCase();
  const csrf = state.csrfToken || (document.cookie.match(/(?:^|;\\s*)kc_csrf=([^;]+)/)?.[1] ? decodeURIComponent(document.cookie.match(/(?:^|;\\s*)kc_csrf=([^;]+)/)[1]) : '');
  const headers = {
    'X-Requested-With': 'KidneyCare',
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  let res;
  try {
    res = await fetch('/api' + path, { ...options, method, headers, credentials: 'include' });
  } catch {
    throw new Error(tr('Network connection failed. Server did not respond — data was NOT saved.', 'تعذر الاتصال بالخادم. لم يتم حفظ البيانات.'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || ('Request failed (' + res.status + ')'));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}`
);

// Patch history.pushState / replaceState & initial route so file:// navigation uses hash cleanly without SecurityError!
js = js.replace(
  `if (replace) {\n    history.replaceState({ route: state.route }, '', state.route);\n  } else if (window.location.pathname !== state.route) {\n    history.pushState({ route: state.route }, '', state.route);\n  }`,
  `if (location.protocol === 'file:') {\n    const targetHash = '#' + state.route;\n    if (window.location.hash !== targetHash) window.location.hash = targetHash;\n  } else if (replace) {\n    history.replaceState({ route: state.route }, '', state.route);\n  } else if (window.location.pathname !== state.route) {\n    history.pushState({ route: state.route }, '', state.route);\n  }`
);

js = js.replace(
  /const path = window\.location\.pathname === '\/' \? '\/' : window\.location\.pathname\.replace\(\/\\\/\+\$\/, ''\);/g,
  `const rawPath = location.protocol === 'file:' ? (window.location.hash.replace(/^#/, '') || '/') : window.location.pathname;\n  const path = rawPath === '/' ? '/' : rawPath.replace(/\\/+$/, '');`
);

// Replace image asset paths with embedded optimized WebP/PNG data URIs
js = js
  .replace(/<picture>\s*<source srcset="\/assets\/images\/logo\.webp"[^>]*>\s*<img src="\/assets\/images\/logo\.png"/g, `<img src="${logoWebp}"`)
  .replace(/<\/picture>/g, '')
  .replace(/<picture>\s*<source srcset="\/assets\/images\/kidney-hero\.webp"[^>]*>\s*<img class="kidneyImg" src="\/assets\/images\/kidney-hero\.png"/g, `<img class="kidneyImg" src="${kidneyPng}"`)
  .replace(/<picture>\s*<source srcset="\/assets\/images\/kidney-hero\.webp"[^>]*>\s*<img src="\/assets\/images\/kidney-hero\.png"/g, `<img src="${kidneyPng}"`);

const minCss = esbuild.transformSync(css, { loader: 'css', minify: true, charset: 'utf8' }).code;
const minJs = esbuild.transformSync(js, { loader: 'js', minify: true, charset: 'utf8' }).code.replace(/<\/script>/gi, '<\\/script>');

const finalHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kidney Care — Dialysis Center &amp; Patient Care Platform</title>
  <meta name="description" content="Integrated dialysis center management and patient care portal with session scheduling, laboratory tracking, medications, and verified regional directories." />
  <meta name="theme-color" content="#1677ff" />
  <link rel="icon" type="image/png" sizes="32x32" href="${faviconPng}" />
  <style>${minCss}</style>
</head>
<body>
  <div id="offlineBar" class="kc-offline-bar hidden" role="status" aria-live="polite">
    <span id="offlineMsg">You are currently offline. Changes cannot be saved until connection returns.</span>
    <button type="button" data-action="retry-connection" id="offlineRetryBtn">Retry</button>
  </div>
  <div id="root">
    <div class="kc-loading-box">
      <span class="kc-spinner" aria-hidden="true"></span>
      <span>Loading Kidney Care…</span>
    </div>
  </div>
  <div id="toastStack" class="kc-toast-stack" aria-live="polite" aria-atomic="true"></div>
  <div id="modalRoot"></div>
  <script>
${minJs}
  </script>
</body>
</html>
`;

const outPath = path.join(ROOT, 'Kidney-Care-Demo.html');
fs.writeFileSync(outPath, finalHtml, 'utf8');
console.log('Built standalone DEMO HTML:', outPath, 'size:', fs.statSync(outPath).size, 'bytes');
