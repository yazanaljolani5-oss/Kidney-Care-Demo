/**
 * Input sanitization & validation helpers shared across API endpoints.
 */

export function cleanStr(val, maxLen = 250) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

export function isValidDateISO(val) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(val || ''))) return false;
  const d = new Date(`${val}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

export function isValidTimeHM(val) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(val || ''));
}

export function isValidDurationHM(val) {
  if (!val) return false;
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(val).trim());
  if (!m) return false;
  const total = Number(m[1]) * 60 + Number(m[2]);
  return total >= 15 && total <= 720;
}

export function timeToMinutes(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function durationToMinutes(hhmm, fallbackMinutes = 60) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(hhmm || '').trim());
  if (!m) return fallbackMinutes;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins > 0 ? mins : fallbackMinutes;
}

export function intervalsOverlap(startA, durA, startB, durB) {
  const a0 = timeToMinutes(startA);
  const b0 = timeToMinutes(startB);
  if (a0 === null || b0 === null) return false;
  const a1 = a0 + durA;
  const b1 = b0 + durB;
  return a0 < b1 && b0 < a1;
}

export function isValidPhone(val) {
  if (!val || val === 'Not recorded') return true;
  return /^[+\d\s().-]{6,30}$/.test(String(val).trim());
}

export function isValidOptionalNumber(val, min, max) {
  if (val === '' || val === null || val === undefined) return true;
  const num = Number(val);
  return Number.isFinite(num) && num >= min && num <= max;
}

export function toNullableNumber(val) {
  if (val === '' || val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function isValidBloodPressure(val) {
  if (!val) return true;
  return /^\d{2,3}\/\d{2,3}$/.test(String(val).trim());
}

export function enumCheck(val, allowed, fallback = null) {
  if (allowed.includes(val)) return val;
  return fallback;
}

/**
 * Reject HTML tags, script/event payloads, and dangerous URI schemes server-side.
 */
export function hasSuspiciousPayload(str) {
  if (!str) return false;
  const s = String(str);
  return /<\s*\/?\s*[a-zA-Z][^>]*>|javascript:|vbscript:|data\s*:\s*text\/html|on[a-z]+\s*=/i.test(s);
}

export function stripHtmlTags(str) {
  return String(str || '').replace(/<[^>]*>/g, '');
}
