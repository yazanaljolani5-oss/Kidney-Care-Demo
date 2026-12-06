export const state = {
  lang: 'en',
  user: null,
  permissions: {},
  csrfToken: '',
  meta: {
    demoMode: true,
    legalEntityName: 'Kidney Care Health Operations Ltd.',
    dpoEmail: 'privacy@kidneycare.example',
    termsVersion: '2026-12',
    privacyVersion: '2026-12',
  },
  route: '/',
  is404: false,
  activeSection: 'dashboard',
  selectedPatientId: '',
  appointmentViewMode: 'day',
  appointmentDate: '',
  reportRange: 'today',
  reportSearch: '',
  aiHistory: [],
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  loadingData: false,
  loadError: '',
  data: {
    patients: [],
    doctors: [],
    appointments: [],
    dialysis: [],
    staff: [],
    machines: [],
    labs: [],
    medications: [],
    specialists: [],
    centers: [],
    audit: [],
    contactMessages: [],
    dbSummary: null,
    allPermissions: null,
    users: [],
    billing: { plans: [], subscription: null, usage: null },
    notifications: [],
  },
};

try {
  const savedLang = localStorage.getItem('kcLang');
  if (savedLang === 'ar' || savedLang === 'en') state.lang = savedLang;
} catch {}

export function tr(en, ar) {
  return state.lang === 'ar' ? ar : en;
}

export function kcEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

export function kcISODate(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function kcISODateOffset(days = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + Number(days || 0));
  return kcISODate(d);
}

state.appointmentDate = kcISODate();

export function syncDocDirection() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  document.body.classList.toggle('rtl', state.lang === 'ar');
}

export function setLang(next) {
  state.lang = next === 'ar' ? 'ar' : 'en';
  try {
    localStorage.setItem('kcLang', state.lang);
  } catch {}
  syncDocDirection();
}

export function can(resource, action = 'view') {
  return !!(state.user && state.permissions?.[resource]?.includes(action));
}

export function guard(resource, action = 'view') {
  if (can(resource, action)) return true;
  kcToast(tr('You do not have permission for this action.', 'ليس لديك صلاحية لتنفيذ هذا الإجراء.'), 'error');
  return false;
}

export function kcToast(message, type = 'info', durationMs = 4200) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `kc-toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const icon = type === 'success' ? '✓' : type === 'error' ? '⚠' : type === 'warning' ? '!' : 'ℹ';
  el.innerHTML = `<span aria-hidden="true">${icon}</span><div>${kcEsc(message)}</div><button type="button" class="kc-toast-close" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>`;
  const close = () => {
    el.remove();
  };
  el.querySelector('.kc-toast-close')?.addEventListener('click', close);
  stack.appendChild(el);
  if (durationMs > 0) setTimeout(close, durationMs);
}

export function getFocusableElements(container) {
  if (!container) return [];
  return [...container.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

export function trapFocusIn(container, e) {
  if (e.key !== 'Tab') return;
  const focusables = getFocusableElements(container);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

export function kcConfirm({ title, message, confirmText, cancelText, danger = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modalRoot');
    if (!root) return resolve(false);
    const prevFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'kc-modal-backdrop';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = `
      <div class="kc-confirm-dialog kc-fade-in">
        <h3>${kcEsc(title)}</h3>
        <p>${kcEsc(message)}</p>
        <div class="kc-confirm-actions">
          <button type="button" class="kc-btn-secondary" data-confirm="no">${kcEsc(cancelText || tr('Cancel', 'إلغاء'))}</button>
          <button type="button" class="${danger ? 'kc-btn-danger' : 'kc-btn-primary'}" data-confirm="yes">${kcEsc(confirmText || tr('Confirm', 'تأكيد'))}</button>
        </div>
      </div>
    `;
    const cleanup = (val) => {
      document.removeEventListener('keydown', onKey);
      wrap.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch {}
      }
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(false);
      else trapFocusIn(wrap, e);
    };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) cleanup(false);
    });
    wrap.querySelector('[data-confirm="no"]')?.addEventListener('click', () => cleanup(false));
    wrap.querySelector('[data-confirm="yes"]')?.addEventListener('click', () => cleanup(true));
    root.appendChild(wrap);
    wrap.querySelector('[data-confirm="yes"]')?.focus();
  });
}

export function setButtonLoading(btn, isLoading, loadingText) {
  if (!btn) return;
  if (isLoading) {
    btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="kc-spinner" aria-hidden="true"></span> ${kcEsc(loadingText || tr('Saving…', 'جارٍ الحفظ…'))}`;
  } else {
    btn.disabled = false;
    if (btn.dataset.origHtml) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
    }
  }
}

function readCsrfCookie() {
  if (typeof document === 'undefined') return '';
  const m = document.cookie.match(/(?:^|;\s*)kc_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

export async function kcApi(path, options = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(tr('You appear to be offline. Check your internet connection and try again.', 'يبدو أنك غير متصل بالإنترنت. تحقق من الاتصال وحاول مجدداً.'));
  }
  const method = (options.method || 'GET').toUpperCase();
  const csrf = state.csrfToken || readCsrfCookie();
  const headers = {
    'X-Requested-With': 'KidneyCare',
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  let res;
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error(tr('Network connection failed. Please check your connection and retry.', 'تعذر الاتصال بالخادم. يرجى التحقق من الشبكة والمحاولة مجدداً.'));
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function roleName(r) {
  return {
    admin: tr('Center Admin', 'مدير المركز'),
    doctor: tr('Doctor', 'الطبيب'),
    nurse: tr('Nurse', 'الممرض/ة'),
    patient: tr('Patient', 'المريض'),
  }[r] || r;
}
