import {
  can,
  guard,
  kcApi,
  kcConfirm,
  kcEsc,
  kcToast,
  setButtonLoading,
  setLang,
  state,
  syncDocDirection,
  tr,
} from './core.js';
import { canOpenSection, loadAppData, refreshEntityData } from './clinicalData.js';
import {
  renderAppMetaAndBody,
  renderAppShell,
  renderAppointmentsList,
  renderCentersHtml,
  renderDialysisList,
  renderDoctorGrid,
  renderMachineGrid,
  renderPatientTable,
  renderStaffGrid,
  smartCountdown,
} from './clinicalViews.js';
import {
  downloadDirectReportPdf,
  exportStandaloneCsv,
  printCleanReportViaIframe,
} from './reportPrint.js';
import {
  closeModal,
  handleDeleteEntity,
  openAppointmentForm,
  openAppointmentModal,
  openCenterForm,
  openClinicalPanel,
  openCreateUserForm,
  openDialysisForm,
  openDoctorForm,
  openDoctorModal,
  openEditUserModal,
  openForgotPasswordModal,
  openLabForm,
  openMachineForm,
  openMedForm,
  openNotificationsModal,
  openPasswordModal,
  openPatientForm,
  openPatientModal,
  openSpecialistForm,
  openStaffForm,
} from './clinicalModals.js';
import { renderPublicShell } from './publicPages.js';

const KNOWN_PUBLIC_ROUTES = ['/', '/about', '/contact', '/privacy', '/terms', '/login', '/register', '/onboarding'];

function updateOfflineBanner() {
  const bar = document.getElementById('offlineBar');
  const msg = document.getElementById('offlineMsg');
  const btn = document.getElementById('offlineRetryBtn');
  if (!bar) return;
  const offline = navigator.onLine === false;
  state.online = !offline;
  bar.classList.toggle('hidden', !offline);
  if (msg) {
    msg.textContent = tr(
      'You are currently offline. Changes cannot be saved until connection returns.',
      'أنت غير متصل بالإنترنت حالياً. لا يمكن حفظ التغييرات حتى يعود الاتصال.'
    );
  }
  if (btn) btn.textContent = tr('Retry', 'إعادة المحاولة');
}

export function renderApp() {
  syncDocDirection();
  updateOfflineBanner();
  const root = document.getElementById('root');
  if (!root) return;

  if (state.route === '/app') {
    if (!state.user) {
      navigate('/login', { replace: true });
      return;
    }
    const existingApp = document.getElementById('app');
    if (existingApp && existingApp.dataset.userId === String(state.user.id || '') && existingApp.dataset.lang === state.lang) {
      renderAppMetaAndBody();
      bindPostRenderHandlers();
      return;
    }
    root.innerHTML = renderAppShell();
    bindPostRenderHandlers();
    return;
  }

  root.innerHTML = renderPublicShell();
  bindPostRenderHandlers();
}

export function navigate(path, { replace = false } = {}) {
  const clean = path === '/' ? '/' : path.replace(/\/+$/, '');
  state.route = clean;
  state.is404 = clean !== '/app' && !KNOWN_PUBLIC_ROUTES.includes(clean);

  if (clean === '/app' && !state.user) {
    state.route = '/login';
    state.is404 = false;
  }

  if (replace) {
    history.replaceState({ route: state.route }, '', state.route);
  } else if (window.location.pathname !== state.route) {
    history.pushState({ route: state.route }, '', state.route);
  }
  if (window.scrollY > 0) window.scrollTo(0, 0);
  renderApp();
}

function openSection(sec) {
  if (!canOpenSection(sec)) {
    kcToast(tr('This section is not available for your role.', 'هذا القسم غير متاح للدور الحالي.'), 'warning');
    return;
  }
  state.activeSection = sec;
  if (window.scrollY > 0) window.scrollTo(0, 0);
  renderApp();
}

function bindPostRenderHandlers() {
  const contactForm = document.getElementById('contactForm');
  if (contactForm) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('contactSubmitBtn');
      const fb = document.getElementById('contactFormFeedback');
      const data = Object.fromEntries(new FormData(contactForm).entries());
      data.lang = state.lang;

      if (!data.name || data.name.trim().length < 2) {
        fb.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please enter your full name.', 'يرجى إدخال الاسم الكامل.'))}</div>`;
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(data.email || '').trim())) {
        fb.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please enter a valid email address.', 'يرجى إدخال بريد إلكتروني صحيح.'))}</div>`;
        return;
      }
      if (!data.subject || data.subject.trim().length < 3 || !data.message || data.message.trim().length < 10) {
        fb.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please provide a subject and a message (at least 10 characters).', 'يرجى كتابة الموضوع والرسالة (10 أحرف على الأقل).'))}</div>`;
        return;
      }

      setButtonLoading(btn, true, tr('Sending…', 'جارٍ الإرسال…'));
      fb.innerHTML = '';
      try {
        const res = await kcApi('/contact', { method: 'POST', body: JSON.stringify(data) });
        contactForm.reset();
        fb.innerHTML = `<div class="kc-alert-banner success">${kcEsc(tr(`Message sent and saved! Reference ID: ${res.id}`, `تم إرسال رسالتك وحفظها بنجاح! رقم المرجع: ${res.id}`))}</div>`;
        kcToast(tr('Your message has been sent.', 'تم إرسال رسالتك بنجاح.'), 'success');
      } catch (err) {
        fb.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('loginSubmitBtn');
      const errEl = document.getElementById('authError');
      const payload = {
        email: document.getElementById('loginEmail')?.value.trim() || '',
        password: document.getElementById('loginPassword')?.value || '',
        role: document.getElementById('loginRole')?.value || '',
        totpCode: document.getElementById('loginTotpCode')?.value.trim() || '',
        remember: !!document.getElementById('loginRemember')?.checked,
      };
      if (!payload.email || !payload.password) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Email and password are required.', 'البريد الإلكتروني وكلمة المرور مطلوبان.'))}</div>`;
        return;
      }
      setButtonLoading(btn, true, tr('Signing in…', 'جارٍ الدخول…'));
      errEl.innerHTML = '';
      try {
        const res = await kcApi('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
        state.user = res.user;
        state.permissions = res.permissions || {};
        if (res.csrfToken) state.csrfToken = res.csrfToken;
        state.activeSection = 'dashboard';
        await loadAppData();
        kcToast(tr(`Welcome back, ${state.user.name}`, `مرحباً بعودتك، ${state.user.name}`), 'success');
        navigate('/app');
      } catch (err) {
        if (err.data?.requires2fa) {
          document.getElementById('login2faWrap')?.classList.remove('hidden');
          document.getElementById('loginTotpCode')?.focus();
        }
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
        setButtonLoading(btn, false);
      }
    });
  }

  const regForm = document.getElementById('registerForm');
  if (regForm) {
    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('registerSubmitBtn');
      const errEl = document.getElementById('authError');
      const fd = Object.fromEntries(new FormData(regForm).entries());
      const consent = !!document.getElementById('regConsent')?.checked;

      if (!fd.fullName || fd.fullName.trim().length < 2) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Full name must be at least 2 characters.', 'الاسم الكامل يجب أن يكون حرفين على الأقل.'))}</div>`;
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(fd.email || '').trim())) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please enter a valid email address.', 'يرجى إدخال بريد إلكتروني صحيح.'))}</div>`;
        return;
      }
      if (String(fd.password || '').length < 8 || !/[A-Za-z]/.test(fd.password) || !/\d/.test(fd.password)) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Password must be 8+ chars and include letters and numbers.', 'كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي حروفاً وأرقاماً.'))}</div>`;
        return;
      }
      if (fd.password !== fd.confirmPassword) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Passwords do not match.', 'كلمتا المرور غير متطابقتين.'))}</div>`;
        return;
      }
      if (!consent) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please accept the Privacy Policy and Terms of Use.', 'يرجى الموافقة على سياسة الخصوصية وشروط الاستخدام.'))}</div>`;
        return;
      }

      setButtonLoading(btn, true, tr('Creating account…', 'جارٍ إنشاء الحساب…'));
      errEl.innerHTML = '';
      try {
        const res = await kcApi('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ fullName: fd.fullName, email: fd.email, phone: fd.phone, password: fd.password, acceptTerms: true }),
        });
        state.user = res.user;
        state.permissions = res.permissions || {};
        if (res.csrfToken) state.csrfToken = res.csrfToken;
        state.activeSection = 'dashboard';
        await loadAppData();
        kcToast(tr('Account created! Welcome to Kidney Care.', 'تم إنشاء الحساب بنجاح! مرحباً بك في Kidney Care.'), 'success');
        navigate('/app');
      } catch (err) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
        setButtonLoading(btn, false);
      }
    });
  }

  const onboardingForm = document.getElementById('onboardingForm');
  if (onboardingForm) {
    onboardingForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('obSubmitBtn');
      const errEl = document.getElementById('authError');
      const fd = Object.fromEntries(new FormData(onboardingForm).entries());
      const consent = !!document.getElementById('obConsent')?.checked;
      if (!consent) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(tr('Please accept the Privacy Policy and Terms of Use.', 'يرجى الموافقة على سياسة الخصوصية وشروط الاستخدام.'))}</div>`;
        return;
      }
      setButtonLoading(btn, true, tr('Creating workspace…', 'جارٍ إنشاء المركز…'));
      errEl.innerHTML = '';
      try {
        const res = await kcApi('/auth/onboarding', {
          method: 'POST',
          body: JSON.stringify({ ...fd, acceptTerms: true }),
        });
        state.user = res.user;
        state.permissions = res.permissions || {};
        if (res.csrfToken) state.csrfToken = res.csrfToken;
        state.activeSection = 'dashboard';
        await loadAppData();
        kcToast(tr('Center workspace created successfully!', 'تم إنشاء مساحة عمل المركز بنجاح!'), 'success');
        navigate('/app');
      } catch (err) {
        errEl.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
        setButtonLoading(btn, false);
      }
    });
  }

  const aiForm = document.getElementById('aiChatForm');
  if (aiForm) {
    aiForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('kcAiInput');
      const btn = document.getElementById('aiSendBtn');
      const msg = input?.value.trim() || '';
      if (!msg) return;
      state.aiHistory.push({ role: 'user', text: msg });
      if (input) input.value = '';
      renderApp();
      const newBtn = document.getElementById('aiSendBtn');
      setButtonLoading(newBtn || btn, true, '…');
      try {
        const res = await kcApi('/ai/chat', {
          method: 'POST',
          body: JSON.stringify({ message: msg, lang: state.lang, patientId: state.selectedPatientId }),
        });
        state.aiHistory.push({ role: 'ai', text: res.reply });
      } catch (err) {
        state.aiHistory.push({ role: 'ai', text: err.message });
      }
      renderApp();
      const box = document.getElementById('kcMessages');
      if (box) box.scrollTop = box.scrollHeight;
    });
  }

  document.querySelectorAll('.permMatrixForm').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const role = form.dataset.role;
      const perms = {};
      form.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => {
        const [res, act] = cb.name.split(':');
        if (!perms[res]) perms[res] = [];
        perms[res].push(act);
      });
      try {
        const res = await kcApi(`/permissions/${encodeURIComponent(role)}`, {
          method: 'PUT',
          body: JSON.stringify({ permissions: perms }),
        });
        state.data.allPermissions = res.permissions;
        kcToast(tr(`Permissions updated for ${role}.`, `تم تحديث صلاحيات ${role}.`), 'success');
      } catch (err) {
        kcToast(err.message, 'error');
      }
    });
  });

  const licenseForm = document.getElementById('licenseKeyForm');
  if (licenseForm) {
    licenseForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const key = document.getElementById('licenseKeyInput')?.value.trim();
      if (!key) return;
      try {
        await kcApi('/billing/checkout', { method: 'POST', body: JSON.stringify({ planId: 'enterprise', licenseKey: key }) });
        await loadAppData();
        kcToast(tr('Enterprise license activated!', 'تم تفعيل ترخيص المؤسسات بنجاح!'), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
    });
  }

  const dbImportFile = document.getElementById('dbImportFile');
  if (dbImportFile) {
    dbImportFile.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        kcToast(tr('Backup file exceeds 5 MB limit.', 'حجم الملف يتجاوز 5 ميجابايت.'), 'error');
        e.target.value = '';
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = await kcApi('/database/import', { method: 'POST', body: JSON.stringify({ data: parsed.data || parsed }) });
        await loadAppData();
        kcToast(tr(`Imported ${res.importedCollections} collection(s) safely.`, `تم استيراد ${res.importedCollections} مجموعات بأمان.`), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message || tr('Invalid backup JSON file.', 'ملف النسخة الاحتياطية غير صالح.'), 'error');
      } finally {
        e.target.value = '';
      }
    });
  }

  const quickSearch = document.getElementById('dashQuickSearch');
  if (quickSearch) {
    quickSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const val = quickSearch.value.trim();
        const target = can('patients', 'view') && state.user?.role !== 'patient' ? 'patients' : 'dialysis';
        openSection(target);
        setTimeout(() => {
          const s = document.getElementById('patientSearch') || document.getElementById('dialysisSearch');
          if (s) {
            s.value = val;
            s.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }, 30);
      }
    });
  }
}

document.addEventListener('click', async (e) => {
  const navMore = document.getElementById('navMoreWrap');
  if (navMore && !e.target.closest?.('#navMoreWrap')) {
    navMore.classList.remove('open');
  }

  const routeEl = e.target.closest?.('[data-route]');
  if (routeEl) {
    e.preventDefault();
    navigate(routeEl.getAttribute('data-route') || '/');
    return;
  }

  const navEl = e.target.closest?.('[data-nav]');
  if (navEl && !navEl.dataset.action) {
    openSection(navEl.getAttribute('data-nav'));
    return;
  }

  const actEl = e.target.closest?.('[data-action]');
  if (!actEl) return;
  const action = actEl.dataset.action;

  switch (action) {
    case 'toggle-lang':
      setLang(state.lang === 'en' ? 'ar' : 'en');
      renderApp();
      break;
    case 'toggle-pub-nav': {
      const nav = document.getElementById('pubNav');
      const open = nav?.classList.toggle('open');
      actEl.setAttribute('aria-expanded', open ? 'true' : 'false');
      break;
    }
    case 'toggle-nav-more':
      e.stopPropagation();
      document.getElementById('navMoreWrap')?.classList.toggle('open');
      break;
    case 'retry-connection':
    case 'retry-load':
      updateOfflineBanner();
      if (navigator.onLine) {
        await bootstrap();
      }
      break;
    case 'toggle-pass': {
      const input = document.getElementById(actEl.dataset.target);
      if (input) input.type = input.type === 'password' ? 'text' : 'password';
      break;
    }
    case 'open-forgot-modal':
      openForgotPasswordModal();
      break;
    case 'fill-demo': {
      const emailInput = document.getElementById('loginEmail');
      const passInput = document.getElementById('loginPassword');
      const roleSelect = document.getElementById('loginRole');
      if (emailInput) emailInput.value = actEl.dataset.email || '';
      if (passInput) passInput.value = 'demo123';
      if (roleSelect) roleSelect.value = actEl.dataset.role || '';
      break;
    }
    case 'logout':
      try {
        await kcApi('/auth/logout', { method: 'POST' });
      } catch {}
      state.user = null;
      state.permissions = {};
      state.csrfToken = '';
      state.aiHistory = [];
      navigate('/login');
      kcToast(tr('Signed out securely.', 'تم تسجيل الخروج بأمان.'), 'info');
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'modal-nav':
      closeModal();
      openSection(actEl.dataset.nav || 'dashboard');
      break;
    case 'clinical-panel':
      openClinicalPanel(actEl.dataset.panel);
      break;
    case 'open-patient':
      openPatientModal(actEl.dataset.id);
      break;
    case 'open-patient-form':
      openPatientForm(actEl.dataset.id || '', renderApp);
      break;
    case 'export-patient-data': {
      try {
        const snap = await kcApi(`/patients/${encodeURIComponent(actEl.dataset.id)}/export`);
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `patient-${actEl.dataset.id}-export.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 500);
        kcToast(tr('Patient record exported.', 'تم تصدير سجل المريض.'), 'success');
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'anonymize-patient': {
      const ok = await kcConfirm({
        title: tr('Anonymize patient PII?', 'إخفاء الهوية الشخصية للمريض؟'),
        message: tr('This replaces name/email/phone with an anonymized identifier and disables linked portal login.', 'سيتم استبدال الاسم والبريد والهاتف بمعرف مجهول وتعطيل دخول الحساب المرتبط.'),
        confirmText: tr('Anonymize', 'إخفاء الهوية'),
        danger: true,
      });
      if (!ok) return;
      try {
        await kcApi(`/patients/${encodeURIComponent(actEl.dataset.id)}/anonymize`, { method: 'POST' });
        await loadAppData();
        closeModal();
        kcToast(tr('Patient anonymized.', 'تم إخفاء هوية المريض.'), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'open-appointment':
      openAppointmentModal(actEl.dataset.id);
      break;
    case 'open-appointment-form':
      openAppointmentForm(actEl.dataset.id || '', renderApp);
      break;
    case 'cancel-appointment': {
      const ok = await kcConfirm({
        title: tr('Cancel appointment?', 'إلغاء الموعد؟'),
        message: tr('This appointment will be marked as Cancelled.', 'سيتم تغيير حالة الموعد إلى ملغى.'),
        confirmText: tr('Cancel appointment', 'إلغاء الموعد'),
        danger: true,
      });
      if (!ok) return;
      try {
        await kcApi(`/appointments/${encodeURIComponent(actEl.dataset.id)}`, { method: 'DELETE' });
        await refreshEntityData('appointments');
        closeModal();
        kcToast(tr('Appointment cancelled.', 'تم إلغاء الموعد.'), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'appt-mode':
      state.appointmentViewMode = actEl.dataset.mode === 'week' ? 'week' : 'day';
      renderApp();
      break;
    case 'open-doctor':
      openDoctorModal(actEl.dataset.id);
      break;
    case 'open-doctor-form':
      openDoctorForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-dialysis-form':
      openDialysisForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-staff-form':
      openStaffForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-machine-form':
      openMachineForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-lab-form':
      openLabForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-med-form':
      openMedForm(actEl.dataset.id || '', renderApp);
      break;
    case 'open-password-modal':
      openPasswordModal();
      break;
    case 'open-notifications':
      openNotificationsModal(renderApp);
      break;
    case 'open-user-form':
      openCreateUserForm(renderApp);
      break;
    case 'open-edit-user':
      openEditUserModal(actEl.dataset.id, renderApp);
      break;
    case 'open-specialist-form':
      openSpecialistForm(renderApp);
      break;
    case 'open-center-form':
      openCenterForm(renderApp);
      break;
    case 'delete-entity':
      await handleDeleteEntity(actEl.dataset.entity, actEl.dataset.id, renderApp);
      break;
    case 'download-report-pdf':
      downloadDirectReportPdf();
      break;
    case 'print-page':
      triggerSafePrint();
      break;
    case 'export-csv':
      if (location.protocol === 'file:') {
        exportStandaloneCsv(actEl.dataset.type || 'sessions');
      } else {
        window.location.href = `/api/reports/export?type=${encodeURIComponent(actEl.dataset.type || 'sessions')}`;
      }
      break;
    case 'checkout-plan': {
      try {
        const res = await kcApi('/billing/checkout', { method: 'POST', body: JSON.stringify({ planId: actEl.dataset.plan }) });
        if (res.checkoutUrl) {
          window.location.href = res.checkoutUrl;
          return;
        }
        await refreshEntityData('billing');
        kcToast(tr('Subscription plan updated.', 'تم تحديث باقة الاشتراك.'), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'send-reminders': {
      try {
        const res = await kcApi('/notifications/send-reminders', { method: 'POST' });
        kcToast(tr(`Sent/queued ${res.remindersSent} reminder(s).`, `تم إرسال/جدولة ${res.remindersSent} تذكير(ات).`), 'success');
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'ask-ai': {
      const input = document.getElementById('kcAiInput');
      if (input) {
        input.value = actEl.dataset.q || '';
        document.getElementById('aiChatForm')?.requestSubmit();
      }
      break;
    }
    case 'find-nearby-centers': {
      if (!navigator.geolocation) {
        kcToast(tr('Geolocation is unavailable on this device.', 'تحديد الموقع غير متاح على هذا الجهاز.'), 'warning');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          const R = 6371;
          const dist = (lat2, lon2) => {
            const dLat = ((lat2 - latitude) * Math.PI) / 180;
            const dLon = ((lon2 - longitude) * Math.PI) / 180;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos((latitude * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
            return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          };
          const sorted = (state.data.centers || [])
            .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng))
            .map((c) => ({ ...c, _distance: dist(c.lat, c.lng) }))
            .sort((a, b) => a._distance - b._distance);
          const grid = document.getElementById('kcCenterGrid');
          if (grid) grid.innerHTML = renderCentersHtml(sorted);
          kcToast(tr('Centers sorted by distance.', 'تم ترتيب المراكز حسب الأقرب لموقعك.'), 'success');
        },
        () => kcToast(tr('Location permission denied. Search by city instead.', 'لم يتم منح إذن الموقع. ابحث بالمدينة بدلاً من ذلك.'), 'warning'),
        { enableHighAccuracy: true, timeout: 10000 }
      );
      break;
    }
    case 'reset-centers': {
      const input = document.getElementById('kcCenterSearch');
      if (input) input.value = '';
      const grid = document.getElementById('kcCenterGrid');
      if (grid) grid.innerHTML = renderCentersHtml(state.data.centers || []);
      break;
    }
    case 'focus-center': {
      const el = document.querySelector(`#kcCenterGrid .kcCenter[data-id="${CSS.escape(actEl.dataset.id || '')}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      break;
    }
    case 'export-db': {
      if (!guard('database', 'export')) return;
      try {
        const snap = await kcApi('/database/export');
        const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `kidney-care-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 500);
        kcToast(tr('Database backup exported.', 'تم تصدير النسخة الاحتياطية.'), 'success');
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'backup-now': {
      if (!guard('database', 'export')) return;
      try {
        const res = await kcApi('/database/backup-now', { method: 'POST' });
        kcToast(tr(`Encrypted backup saved (${res.destination}): ${res.fileName}`, `تم حفظ النسخة المشفرة (${res.destination}): ${res.fileName}`), 'success');
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'trigger-import-db':
      document.getElementById('dbImportFile')?.click();
      break;
    case 'migrate-local-db': {
      const keys = ['kcPatients_v1', 'kcAppointments_v1', 'kcDoctors_v1', 'kcDialysisSessions_v1', 'kcStaff_v1', 'kcMachines_v1', 'kcLabRecords_v1', 'kcMedications_v1'];
      const payload = {};
      keys.forEach((k) => {
        try {
          const val = JSON.parse(localStorage.getItem(k) || 'null');
          if (Array.isArray(val) && val.length) payload[k] = val;
        } catch {}
      });
      if (!Object.keys(payload).length) {
        kcToast(tr('No legacy browser records found.', 'لا توجد بيانات قديمة في المتصفح.'), 'info');
        return;
      }
      try {
        const res = await kcApi('/database/import', { method: 'POST', body: JSON.stringify({ data: payload }) });
        await loadAppData();
        kcToast(tr(`Migrated ${res.importedCollections} legacy collection(s) to database.`, `تم ترحيل ${res.importedCollections} مجموعات إلى قاعدة البيانات.`), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
    case 'reset-db': {
      const ok = await kcConfirm({
        title: tr('Reset starter dataset?', 'إعادة ضبط البيانات المبدئية؟'),
        message: tr('This restores default starter clinical records. User accounts and contact messages are preserved.', 'سيتم استعادة البيانات السريرية المبدئية مع الحفاظ على الحسابات ورسائل التواصل.'),
        confirmText: tr('Reset data', 'إعادة الضبط'),
        danger: true,
      });
      if (!ok) return;
      try {
        await kcApi('/database/reset', { method: 'POST' });
        await loadAppData();
        kcToast(tr('Starter dataset restored.', 'تمت استعادة البيانات المبدئية.'), 'success');
        renderApp();
      } catch (err) {
        kcToast(err.message, 'error');
      }
      break;
    }
  }
});

function handleFilterChange(target) {
  const filterType = target.dataset?.filter;
  if (!filterType) return;
  if (filterType === 'patients') {
    const q = (document.getElementById('patientSearch')?.value || '').trim().toLowerCase();
    const st = document.getElementById('patientFilter')?.value || 'all';
    const list = (state.data.patients || []).filter((p) => (st === 'all' || p.status === st) && (!q || `${p.name} ${p.id} ${p.email}`.toLowerCase().includes(q)));
    const host = document.getElementById('patientTableHost');
    if (host) host.innerHTML = renderPatientTable(list);
  } else if (filterType === 'appointments') {
    const date = document.getElementById('appointmentDate')?.value || state.appointmentDate;
    state.appointmentDate = date;
    const q = (document.getElementById('appointmentSearch')?.value || '').trim().toLowerCase();
    const st = document.getElementById('appointmentFilter')?.value || 'all';
    const list = (state.data.appointments || []).filter((a) => (!q || `${a.patient} ${a.id}`.toLowerCase().includes(q)) && (st === 'all' || a.status === st));
    const host = document.getElementById('appointmentHost');
    if (host) host.innerHTML = renderAppointmentsList(list, date, state.appointmentViewMode);
  } else if (filterType === 'doctors') {
    const q = (document.getElementById('doctorSearch')?.value || '').trim().toLowerCase();
    const st = document.getElementById('doctorFilter')?.value || 'all';
    const list = (state.data.doctors || []).filter((d) => (st === 'all' || d.status === st) && (!q || `${d.name} ${d.id} ${d.specialty} ${d.room}`.toLowerCase().includes(q)));
    const host = document.getElementById('doctorGridHost');
    if (host) host.innerHTML = renderDoctorGrid(list);
  } else if (filterType === 'dialysis') {
    const q = (document.getElementById('dialysisSearch')?.value || '').trim().toLowerCase();
    const st = document.getElementById('dialysisFilter')?.value || 'all';
    const d = document.getElementById('dialysisDate')?.value || '';
    const list = (state.data.dialysis || []).filter((x) => (!d || x.date === d) && (st === 'all' || x.status === st) && (!q || `${x.patient} ${x.patientId} ${x.doctor} ${x.chair}`.toLowerCase().includes(q)));
    const host = document.getElementById('dialysisList');
    if (host) host.innerHTML = renderDialysisList(list);
  } else if (filterType === 'staff') {
    const q = (document.getElementById('staffSearch')?.value || '').trim().toLowerCase();
    const f = document.getElementById('staffFilter')?.value || 'all';
    const list = (state.data.staff || []).filter((x) => (f === 'all' || x.role === f || x.status === f) && (!q || `${x.name} ${x.id} ${x.department}`.toLowerCase().includes(q)));
    const host = document.getElementById('staffGridHost');
    if (host) host.innerHTML = renderStaffGrid(list);
  } else if (filterType === 'machines') {
    const q = (document.getElementById('machineSearch')?.value || '').trim().toLowerCase();
    const f = document.getElementById('machineFilter')?.value || 'all';
    const list = (state.data.machines || []).filter((x) => (f === 'all' || x.status === f) && (!q || `${x.id} ${x.model} ${x.chair} ${x.room}`.toLowerCase().includes(q)));
    const host = document.getElementById('machineGridHost');
    if (host) host.innerHTML = renderMachineGrid(list);
  } else if (filterType === 'reports') {
    state.reportRange = document.getElementById('reportRange')?.value || 'today';
    renderApp();
    document.getElementById('reportRange')?.focus();
  } else if (filterType === 'specialists') {
    const q = (document.getElementById('kcDocSearch')?.value || '').toLowerCase().trim();
    const c = document.getElementById('kcDocCity')?.value || '';
    const h = document.getElementById('kcDocHospital')?.value || '';
    document.querySelectorAll('#kcDoctorGrid .kcDoctor').forEach((el) => {
      const hay = (el.dataset.search || '').toLowerCase();
      el.style.display = (!q || hay.includes(q)) && (!c || el.dataset.city === c) && (!h || el.dataset.hospital === h) ? '' : 'none';
    });
  } else if (filterType === 'centers') {
    const q = (document.getElementById('kcCenterSearch')?.value || '').toLowerCase().trim();
    const list = (state.data.centers || []).filter((c) => !q || [c.name, c.nameAr, c.city, c.country, c.address, c.addressAr, c.services, c.servicesAr].join(' ').toLowerCase().includes(q));
    const grid = document.getElementById('kcCenterGrid');
    if (grid) grid.innerHTML = renderCentersHtml(list);
  }
}

let isPrinting = false;
let filterTimer = null;

function finishPrintMode() {
  isPrinting = false;
  document.body.classList.remove('kc-printing');
}

function triggerSafePrint() {
  if (isPrinting) return;
  isPrinting = true;
  document.body.classList.add('kc-printing');
  if (state.route === '/app' && state.activeSection === 'reports') {
    requestAnimationFrame(() => printCleanReportViaIframe(finishPrintMode));
    return;
  }
  // Let the browser commit simplified print layout before invoking native print preview.
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(finishPrintMode, 1200);
      }
    }, 60);
  });
}

window.addEventListener('afterprint', finishPrintMode);

document.addEventListener('input', (e) => {
  const target = e.target;
  if (!target?.dataset?.filter) return;
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => handleFilterChange(target), 120);
});
document.addEventListener('change', async (e) => {
  handleFilterChange(e.target);
  if (e.target.dataset?.change === 'select-patient') {
    state.selectedPatientId = e.target.value;
    renderApp();
    document.querySelector('[data-change="select-patient"]')?.focus();
  } else if (e.target.dataset?.change === 'contact-status') {
    const id = e.target.dataset.id;
    const status = e.target.value;
    try {
      await kcApi(`/contact/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      kcToast(tr('Inquiry status updated.', 'تم تحديث حالة الرسالة.'), 'success');
    } catch (err) {
      kcToast(err.message, 'error');
    }
  }
});

window.addEventListener('popstate', () => {
  const path = window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');
  state.route = path;
  state.is404 = path !== '/app' && !KNOWN_PUBLIC_ROUTES.includes(path);
  renderApp();
});

window.addEventListener('online', () => {
  updateOfflineBanner();
  kcToast(tr('Internet connection restored.', 'تمت استعادة الاتصال بالإنترنت.'), 'success');
});
window.addEventListener('offline', () => {
  updateOfflineBanner();
  kcToast(tr('Connection lost. You are offline.', 'انقطع الاتصال بالإنترنت.'), 'warning');
});

setInterval(() => {
  if (isPrinting || document.hidden || state.route !== '/app' || state.activeSection !== 'dialysis') return;
  const el = document.getElementById('smartDTimer');
  if (el && el.dataset.nextTs) {
    el.textContent = smartCountdown(Number(el.dataset.nextTs));
  }
}, 1000);

async function bootstrap() {
  syncDocDirection();
  updateOfflineBanner();
  const path = window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');
  state.route = path;
  state.is404 = path !== '/app' && !KNOWN_PUBLIC_ROUTES.includes(path);

  try {
    const me = await kcApi('/auth/me');
    state.meta = {
      demoMode: me.demoMode ?? true,
      legalEntityName: me.legalEntityName || state.meta.legalEntityName,
      dpoEmail: me.dpoEmail || state.meta.dpoEmail,
      termsVersion: me.termsVersion || state.meta.termsVersion,
      privacyVersion: me.privacyVersion || state.meta.privacyVersion,
    };
    if (me.csrfToken) state.csrfToken = me.csrfToken;
    if (me.authenticated && me.user) {
      state.user = me.user;
      state.permissions = me.permissions || {};
      await loadAppData();
    }
  } catch {}

  renderApp();
}

bootstrap();
