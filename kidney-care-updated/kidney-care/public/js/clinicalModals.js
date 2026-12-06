import {
  can,
  guard,
  kcApi,
  kcConfirm,
  kcEsc,
  kcISODate,
  kcToast,
  setButtonLoading,
  state,
  tr,
  trapFocusIn,
} from './core.js';
import {
  appointmentTypeText,
  dialysisStatusText,
  kcLatestLabs,
  kcPatient,
  machineStatusText,
  patientStatusText,
  refreshEntityData,
  staffRoleText,
} from './clinicalData.js';

let modalCloseCb = null;
let previousFocusedEl = null;
let modalKeyHandler = null;

export function closeModal() {
  const root = document.getElementById('modalRoot');
  if (root) root.innerHTML = '';
  document.body.classList.remove('kc-modal-open');
  document.body.style.overflow = '';
  if (modalKeyHandler) {
    document.removeEventListener('keydown', modalKeyHandler);
    modalKeyHandler = null;
  }
  const restoreEl = previousFocusedEl;
  previousFocusedEl = null;
  if (restoreEl && typeof restoreEl.focus === 'function' && document.contains(restoreEl)) {
    try { restoreEl.focus(); } catch {}
  }
  if (typeof modalCloseCb === 'function') {
    const cb = modalCloseCb;
    modalCloseCb = null;
    cb();
  }
}

function showModal(html, focusSelector = 'input:not([readonly]),select,button') {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  if (!previousFocusedEl) {
    previousFocusedEl = document.activeElement;
  }
  if (modalKeyHandler) {
    document.removeEventListener('keydown', modalKeyHandler);
  }
  root.innerHTML = `<div class="patientModal kc-fade-in" id="activeModal" role="dialog" aria-modal="true"><div class="patientDialog">${html}</div></div>`;
  document.body.classList.add('kc-modal-open');
  document.body.style.overflow = 'hidden';
  const modal = document.getElementById('activeModal');
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  modalKeyHandler = (e) => {
    if (!modal || !document.body.contains(modal)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    } else {
      trapFocusIn(modal, e);
    }
  };
  document.addEventListener('keydown', modalKeyHandler);
  setTimeout(() => {
    const target = modal?.querySelector(focusSelector) || modal?.querySelector('button');
    target?.focus();
  }, 20);
}

function doctorSelectOptions(selectedDoctorId = '', selectedDoctorName = '') {
  const docs = state.data.doctors || [];
  const opts = [`<option value="">${kcEsc(tr('Not assigned', 'غير معين'))}</option>`];
  for (const d of docs) {
    const sel = (selectedDoctorId && d.id === selectedDoctorId) || (!selectedDoctorId && selectedDoctorName && d.name === selectedDoctorName);
    opts.push(`<option value="${kcEsc(d.id)}" ${sel ? 'selected' : ''}>${kcEsc(d.name)} · ${kcEsc(d.specialty)}</option>`);
  }
  return opts.join('');
}

export function openClinicalPanel(type) {
  const p = kcPatient();
  const lab = p?.id ? kcLatestLabs(p.id) : null;
  const sessions = state.data.dialysis || [];
  const scoped = p?.id ? sessions.filter((x) => x.patientId === p.id || x.patient === p.name) : sessions;
  const completed = scoped.filter((x) => x.status === 'Completed');
  const latest = completed[0] || scoped[0] || null;
  const next = scoped.filter((x) => x.status !== 'Completed' && x.status !== 'Cancelled')[0] || null;
  const fluids = completed.map((x) => parseFloat(x.fluidRemoved)).filter(Number.isFinite);
  const avgF = fluids.length ? (fluids.reduce((a, b) => a + b, 0) / fluids.length).toFixed(1) + ' L' : tr('Not recorded', 'غير مسجل');

  const panels = {
    overview: {
      title: tr('Kidney Health Overview', 'نظرة شاملة على صحة الكلى'),
      sub: `${tr('Live recorded summary', 'ملخص مباشر من السجلات')}${p?.name ? ' · ' + p.name : ''}`,
      target: 'dialysis',
      items: [
        [tr('Vascular access', 'الوصول الوعائي'), p?.vascularAccess || tr('Not recorded', 'غير مسجل'), p?.schedule || ''],
        ['eGFR', lab?.egfr ? `${lab.egfr} mL/min` : tr('Not recorded', 'غير مسجل'), lab?.date || ''],
        [tr('Next session', 'الجلسة القادمة'), next ? `${next.date} · ${next.start}` : tr('None scheduled', 'لا توجد جلسة'), next ? `${tr('Chair', 'كرسي')} ${next.chair}` : ''],
        [tr('Avg. fluid removed', 'متوسط السوائل المسحوبة'), avgF, `${completed.length} ${tr('completed', 'مكتملة')}`],
      ],
    },
    vascular: {
      title: tr('Vascular access', 'الوصول الوعائي'),
      sub: tr('Access information documented for dialysis.', 'معلومات الوصول الوعائي الموثقة للغسيل.'),
      target: 'patients',
      items: [
        [tr('Patient', 'المريض'), p?.name || '—', p?.id || ''],
        [tr('Access type', 'نوع الوصول'), p?.vascularAccess || tr('Not recorded', 'غير مسجل'), tr('From patient record', 'من سجل المريض')],
        [tr('Assigned doctor', 'الطبيب المسؤول'), p?.doctor || '—', ''],
        [tr('Schedule', 'الجدول'), p?.schedule || tr('Not scheduled', 'غير مجدول'), ''],
      ],
    },
    function: {
      title: tr('Kidney function', 'وظائف الكلى'),
      sub: tr('eGFR and laboratory entries.', 'معلومات eGFR والفحوصات المخبرية.'),
      target: 'labs',
      items: [
        ['eGFR', lab?.egfr ? `${lab.egfr} mL/min/1.73m²` : tr('Not recorded', 'غير مسجل'), lab?.date || ''],
        [tr('Creatinine', 'الكرياتينين'), lab?.creatinine ? `${lab.creatinine} mg/dL` : tr('Not recorded', 'غير مسجل'), ''],
        [tr('Potassium', 'البوتاسيوم'), lab?.potassium ? `${lab.potassium} mmol/L` : tr('Not recorded', 'غير مسجل'), ''],
        [tr('Blood pressure', 'ضغط الدم'), lab?.bp || tr('Not recorded', 'غير مسجل'), ''],
      ],
    },
    plan: {
      title: tr('Dialysis plan', 'خطة الغسيل'),
      sub: tr('Treatment schedule and recorded sessions.', 'جدول العلاج وجلسات الغسيل المسجلة.'),
      target: 'dialysis',
      items: [
        [tr('Schedule', 'الجدول'), p?.schedule || tr('Not scheduled', 'غير مجدول'), p?.doctor || ''],
        [tr('Next session', 'الجلسة القادمة'), next ? `${next.date} · ${next.start}` : tr('None scheduled', 'لا توجد جلسة'), next?.status ? dialysisStatusText(next.status) : ''],
        [tr('Recorded sessions', 'الجلسات المسجلة'), String(scoped.length), `${completed.length} ${tr('completed', 'مكتملة')}`],
        [tr('Status', 'الحالة'), p?.status ? patientStatusText(p.status) : '—', ''],
      ],
    },
    fluid: {
      title: tr('Fluid balance', 'توازن السوائل'),
      sub: tr('Recorded treatment weights and fluid removal.', 'الأوزان والسوائل المسحوبة المسجلة.'),
      target: 'dialysis',
      items: [
        [tr('Pre-treatment weight', 'الوزن قبل العلاج'), latest?.preWeight ? `${latest.preWeight} kg` : tr('Not recorded', 'غير مسجل'), latest?.date || ''],
        [tr('Post-treatment weight', 'الوزن بعد العلاج'), latest?.postWeight ? `${latest.postWeight} kg` : tr('Not recorded', 'غير مسجل'), ''],
        [tr('Latest fluid removed', 'آخر سوائل مسحوبة'), latest?.fluidRemoved ? `${latest.fluidRemoved} L` : tr('Not recorded', 'غير مسجل'), ''],
        [tr('Average fluid removed', 'متوسط السوائل المسحوبة'), avgF, `${fluids.length} ${tr('sessions', 'جلسات')}`],
      ],
    },
  };

  const d = panels[type] || panels.overview;
  showModal(`
    <div class="clinicalHead">
      <div><h2>${kcEsc(d.title)}</h2><p>${kcEsc(d.sub)}</p></div>
      <button type="button" class="clinicalClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>
    </div>
    <div class="clinicalBody">
      ${d.items.map((x) => `<div class="clinicalItem"><small>${kcEsc(x[0])}</small><strong>${kcEsc(x[1])}</strong><span>${kcEsc(x[2])}</span></div>`).join('')}
    </div>
    <div class="clinicalActions">
      <button type="button" data-action="modal-nav" data-nav="${d.target}">${kcEsc(tr('Open related section', 'فتح القسم المرتبط'))}</button>
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `, '.clinicalClose');
}

export function openPatientModal(id) {
  const p = (state.data.patients || []).find((x) => x.id === id);
  if (!p) return;
  showModal(`
    <div class="patientDialogHead">
      <div><h2>${kcEsc(tr('Patient profile', 'ملف المريض'))}</h2><p>${kcEsc(p.id)} · ${kcEsc(patientStatusText(p.status))}</p></div>
      <button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>
    </div>
    <div class="patientProfileTop"><div class="patientProfileAvatar">${kcEsc((p.name || 'P').slice(0, 2).toUpperCase())}</div><div><b>${kcEsc(p.name)}</b><small>${kcEsc(p.email)} · ${kcEsc(p.phone)}</small></div></div>
    <div class="patientInfoGrid">
      <div class="patientInfoItem"><small>${kcEsc(tr('Assigned doctor', 'الطبيب المسؤول'))}</small><strong>${kcEsc(p.doctor)}</strong></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Dialysis schedule', 'جدول الغسيل'))}</small><strong>${kcEsc(p.schedule)}</strong></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Vascular access', 'الوصول الوعائي'))}</small><strong>${kcEsc(p.vascularAccess || tr('Not recorded', 'غير مسجل'))}</strong></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Notes', 'ملاحظات'))}</small><strong>${kcEsc(p.notes || '—')}</strong></div>
    </div>
    <div class="patientModalActions">
      <button type="button" data-action="modal-nav" data-nav="dialysis">${kcEsc(tr('Open dialysis', 'فتح الغسيل'))}</button>
      ${can('patients', 'edit') ? `<button type="button" class="secondary" data-action="open-patient-form" data-id="${kcEsc(p.id)}">${kcEsc(tr('Edit record', 'تعديل السجل'))}</button>` : ''}
      <button type="button" class="secondary" data-action="export-patient-data" data-id="${kcEsc(p.id)}">${kcEsc(tr('Export JSON', 'تصدير بيانات المريض'))}</button>
      ${can('patients', 'delete') ? `<button type="button" class="kc-btn-danger" data-action="anonymize-patient" data-id="${kcEsc(p.id)}">${kcEsc(tr('Anonymize', 'إخفاء الهوية'))}</button>` : ''}
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `, '.patientClose');
}

export function openPatientForm(id = '', onRefresh) {
  if (!guard('patients', id ? 'edit' : 'create')) return;
  const p = id ? (state.data.patients || []).find((x) => x.id === id) : null;
  const nextNum = ((state.data.patients || []).map((x) => parseInt(String(x.id).replace(/\D+/g, ''), 10)).filter(Number.isFinite).sort((a, b) => b - a)[0] || 1005) + 1;
  const hasDoctorsList = (state.data.doctors || []).length > 0;
  showModal(`
    <div class="patientDialogHead">
      <div><h2>${kcEsc(p ? tr('Edit patient', 'تعديل المريض') : tr('Add patient', 'إضافة مريض'))}</h2><p>${kcEsc(tr('Validated and persisted directly to database.', 'يتم التحقق والحفظ مباشرة في قاعدة البيانات.'))}</p></div>
      <button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>
    </div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="patient" data-edit-id="${kcEsc(p?.id || '')}" class="patientForm">
      <div class="patientFormGrid">
        <div><label>${kcEsc(tr('Full name *', 'الاسم الكامل *'))}</label><input name="name" required value="${kcEsc(p?.name || '')}" /></div>
        <div><label>${kcEsc(tr('Patient ID *', 'رقم المريض *'))}</label><input name="id" required value="${kcEsc(p?.id || `KC-${nextNum}`)}" ${p ? 'readonly' : ''} /></div>
        <div><label>${kcEsc(tr('Email', 'البريد الإلكتروني'))}</label><input name="email" type="email" value="${kcEsc(p && p.email !== 'Not recorded' ? p.email : '')}" /></div>
        <div><label>${kcEsc(tr('Phone', 'الهاتف'))}</label><input name="phone" value="${kcEsc(p && p.phone !== 'Not recorded' ? p.phone : '')}" /></div>
        <div><label>${kcEsc(tr('Assigned Doctor', 'الطبيب المسؤول'))}</label>${
          hasDoctorsList
            ? `<select name="doctorId">${doctorSelectOptions(p?.doctorId, p?.doctor)}</select>`
            : `<input name="doctor" value="${kcEsc(p && p.doctor !== 'Not assigned' ? p.doctor : '')}" />`
        }</div>
        <div><label>${kcEsc(tr('Schedule', 'الجدول'))}</label><input name="schedule" value="${kcEsc(p && p.schedule !== 'Not scheduled' ? p.schedule : '')}" /></div>
        <div><label>${kcEsc(tr('Vascular access', 'الوصول الوعائي'))}</label><input name="vascularAccess" value="${kcEsc(p && p.vascularAccess !== 'Not recorded' ? p.vascularAccess : '')}" /></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status"><option value="Active" ${p?.status === 'Active' ? 'selected' : ''}>${kcEsc(tr('Active', 'نشط'))}</option><option value="Review" ${p?.status === 'Review' ? 'selected' : ''}>${kcEsc(tr('Review', 'قيد المراجعة'))}</option><option value="Paused" ${p?.status === 'Paused' ? 'selected' : ''}>${kcEsc(tr('Paused', 'متوقف'))}</option></select></div>
      </div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Save patient', 'حفظ المريض'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${p && can('patients', 'delete') ? `<button type="button" class="kc-btn-danger" data-action="delete-entity" data-entity="patients" data-id="${kcEsc(p.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openAppointmentModal(id) {
  const a = (state.data.appointments || []).find((x) => x.id === id);
  if (!a) return;
  showModal(`
    <div class="patientDialogHead">
      <div><h2>${kcEsc(tr('Appointment details', 'تفاصيل الموعد'))}</h2><p>${kcEsc(a.date)} · ${kcEsc(a.time)} (${kcEsc(a.duration || '01:00')})</p></div>
      <button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>
    </div>
    <div class="patientInfoGrid">
      <div class="patientInfoItem"><small>${kcEsc(tr('Patient', 'المريض'))}</small><strong>${kcEsc(a.patient)}</strong><span>${kcEsc(a.id)}</span></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Doctor', 'الطبيب'))}</small><strong>${kcEsc(a.doctor)}</strong></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Chair', 'الكرسي'))}</small><strong>${kcEsc(a.chair)}</strong><span>${kcEsc(appointmentTypeText(a.type))}</span></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Status', 'الحالة'))}</small><strong>${kcEsc(dialysisStatusText(a.status))}</strong><span>${kcEsc(a.notes || '—')}</span></div>
    </div>
    <div class="appointmentActions">
      ${can('appointments', 'edit') ? `<button type="button" data-action="open-appointment-form" data-id="${kcEsc(a.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}
      ${can('appointments', 'cancel') && a.status !== 'Cancelled' ? `<button type="button" class="danger" data-action="cancel-appointment" data-id="${kcEsc(a.id)}">${kcEsc(tr('Cancel appointment', 'إلغاء الموعد'))}</button>` : ''}
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `, '.patientClose');
}

export function openAppointmentForm(id = '', onRefresh) {
  if (!guard('appointments', id ? 'edit' : 'create')) return;
  const a = id ? (state.data.appointments || []).find((x) => x.id === id) : null;
  const patients = state.data.patients || [];
  const hasDoctorsList = (state.data.doctors || []).length > 0;
  showModal(`
    <div class="patientDialogHead">
      <div><h2>${kcEsc(a ? tr('Edit appointment', 'تعديل الموعد') : tr('New appointment', 'موعد جديد'))}</h2></div>
      <button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button>
    </div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="appointment" data-edit-id="${kcEsc(a?.id || '')}">
      <div class="appointmentFormGrid">
        <div><label>${kcEsc(tr('Patient *', 'المريض *'))}</label><select name="patientId" required>${patients.map((p) => `<option value="${kcEsc(p.id)}" ${a?.patientId === p.id || a?.patient === p.name ? 'selected' : ''}>${kcEsc(p.name)} · ${kcEsc(p.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Doctor *', 'الطبيب *'))}</label>${
          hasDoctorsList
            ? `<select name="doctorId">${doctorSelectOptions(a?.doctorId, a?.doctor || 'Dr. Ahmad')}</select>`
            : `<input name="doctor" required value="${kcEsc(a?.doctor || 'Dr. Ahmad')}" />`
        }</div>
        <div><label>${kcEsc(tr('Date *', 'التاريخ *'))}</label><input name="date" type="date" required value="${kcEsc(a?.date || kcISODate())}" /></div>
        <div><label>${kcEsc(tr('Time *', 'الوقت *'))}</label><input name="time" type="time" required value="${kcEsc(a?.time || '18:00')}" /></div>
        <div><label>${kcEsc(tr('Duration (HH:MM)', 'المدة (ساعة:دقيقة)'))}</label><input name="duration" value="${kcEsc(a?.duration || '01:00')}" placeholder="01:00" /></div>
        <div><label>${kcEsc(tr('Chair *', 'الكرسي *'))}</label><input name="chair" required value="${kcEsc(a?.chair || 'C-01')}" /></div>
        <div><label>${kcEsc(tr('Type', 'النوع'))}</label><select name="type">
          <option value="Dialysis" ${a?.type === 'Dialysis' ? 'selected' : ''}>${kcEsc(appointmentTypeText('Dialysis'))}</option>
          <option value="Doctor review" ${a?.type === 'Doctor review' ? 'selected' : ''}>${kcEsc(appointmentTypeText('Doctor review'))}</option>
          <option value="Consultation" ${a?.type === 'Consultation' ? 'selected' : ''}>${kcEsc(appointmentTypeText('Consultation'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status">
          <option value="Scheduled" ${a?.status === 'Scheduled' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Scheduled'))}</option>
          <option value="In progress" ${a?.status === 'In progress' ? 'selected' : ''}>${kcEsc(dialysisStatusText('In progress'))}</option>
          <option value="Completed" ${a?.status === 'Completed' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Completed'))}</option>
          <option value="Cancelled" ${a?.status === 'Cancelled' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Cancelled'))}</option>
        </select></div>
        <div style="grid-column:1/-1"><label>${kcEsc(tr('Notes', 'ملاحظات'))}</label><textarea name="notes">${kcEsc(a?.notes || '')}</textarea></div>
      </div>
      <div class="appointmentActions">
        <button type="submit">${kcEsc(tr('Save appointment', 'حفظ الموعد'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openDoctorModal(id) {
  const d = (state.data.doctors || []).find((x) => x.id === id);
  if (!d) return;
  const assigned = (state.data.patients || []).filter((p) => p.doctorId === d.id || p.doctor === d.name);
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Doctor profile', 'ملف الطبيب'))}</h2><p>${kcEsc(d.id)} · ${kcEsc(d.specialty)}</p></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div class="patientInfoGrid">
      <div class="patientInfoItem"><small>${kcEsc(tr('Name', 'الاسم'))}</small><strong>${kcEsc(d.name)}</strong><span>${kcEsc(d.room)}</span></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Contact', 'التواصل'))}</small><strong>${kcEsc(d.phone)}</strong><span>${kcEsc(d.email)}</span></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Assigned patients', 'المرضى المرتبطون'))}</small><strong>${assigned.length}</strong><span>${assigned.length ? kcEsc(assigned.map((p) => p.name).join(', ')) : '—'}</span></div>
      <div class="patientInfoItem"><small>${kcEsc(tr('Status', 'الحالة'))}</small><strong>${kcEsc(d.status === 'Available' ? tr('Available', 'متاح') : tr('On leave', 'في إجازة'))}</strong></div>
    </div>
    <div class="doctorActions">
      ${can('doctors', 'edit') ? `<button type="button" data-action="open-doctor-form" data-id="${kcEsc(d.id)}">${kcEsc(tr('Edit doctor', 'تعديل الطبيب'))}</button>` : ''}
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `, '.patientClose');
}

export function openDoctorForm(id = '', onRefresh) {
  if (!guard('doctors', id ? 'edit' : 'create')) return;
  const d = id ? (state.data.doctors || []).find((x) => x.id === id) : null;
  const nextNum = ((state.data.doctors || []).map((x) => parseInt(String(x.id).replace(/\D+/g, ''), 10)).filter(Number.isFinite).sort((a, b) => b - a)[0] || 4) + 1;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(d ? tr('Edit doctor', 'تعديل الطبيب') : tr('Add doctor', 'إضافة طبيب'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="doctor" data-edit-id="${kcEsc(d?.id || '')}">
      <div class="doctorFormGrid">
        <div><label>${kcEsc(tr('Full name *', 'الاسم الكامل *'))}</label><input name="name" required value="${kcEsc(d?.name || 'Dr. ')}" /></div>
        <div><label>${kcEsc(tr('Doctor ID *', 'رقم الطبيب *'))}</label><input name="id" required value="${kcEsc(d?.id || `DR-${String(nextNum).padStart(3, '0')}`)}" ${d ? 'readonly' : ''} /></div>
        <div><label>${kcEsc(tr('Specialty *', 'الاختصاص *'))}</label><input name="specialty" required value="${kcEsc(d?.specialty || 'Nephrology')}" /></div>
        <div><label>${kcEsc(tr('Room', 'العيادة'))}</label><input name="room" value="${kcEsc(d?.room || '')}" /></div>
        <div><label>${kcEsc(tr('Phone', 'الهاتف'))}</label><input name="phone" value="${kcEsc(d && d.phone !== 'Not recorded' ? d.phone : '')}" /></div>
        <div><label>${kcEsc(tr('Email', 'البريد الإلكتروني'))}</label><input name="email" type="email" value="${kcEsc(d && d.email !== 'Not recorded' ? d.email : '')}" /></div>
        <div><label>${kcEsc(tr('Availability', 'التوفر'))}</label><select name="status"><option value="Available" ${d?.status !== 'On leave' ? 'selected' : ''}>${kcEsc(tr('Available', 'متاح'))}</option><option value="On leave" ${d?.status === 'On leave' ? 'selected' : ''}>${kcEsc(tr('On leave', 'في إجازة'))}</option></select></div>
      </div>
      <div class="doctorActions">
        <button type="submit">${kcEsc(tr('Save doctor', 'حفظ الطبيب'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${d && can('doctors', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="doctors" data-id="${kcEsc(d.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openDialysisForm(id = '', onRefresh) {
  const x = id ? (state.data.dialysis || []).find((v) => v.id === id) : null;
  if (!x && !guard('dialysis', 'create')) return;
  const canEdit = can('dialysis', x ? 'edit' : 'create');
  const patients = state.data.patients || [];
  const doctors = state.data.doctors || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(x ? tr('Dialysis session', 'جلسة غسيل') : tr('New dialysis session', 'جلسة غسيل جديدة'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="dialysis" data-edit-id="${kcEsc(x?.id || '')}">
      <div class="dialysisFormGrid">
        <div><label>${kcEsc(tr('Patient *', 'المريض *'))}</label><select name="patientId" ${canEdit ? '' : 'disabled'}>${patients.map((p) => `<option value="${kcEsc(p.id)}" ${p.id === x?.patientId || p.name === x?.patient ? 'selected' : ''}>${kcEsc(p.name)} · ${kcEsc(p.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Doctor', 'الطبيب'))}</label>${
          doctors.length
            ? `<select name="doctorId" ${canEdit ? '' : 'disabled'}>${doctorSelectOptions(x?.doctorId, x?.doctor || doctors[0]?.name)}</select>`
            : `<input name="doctor" ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.doctor || 'Dr. Ahmad')}" />`
        }</div>
        <div><label>${kcEsc(tr('Date *', 'التاريخ *'))}</label><input name="date" type="date" required ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.date || kcISODate())}" /></div>
        <div><label>${kcEsc(tr('Start time *', 'وقت البداية *'))}</label><input name="start" type="time" required ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.start || '18:00')}" /></div>
        <div><label>${kcEsc(tr('Duration', 'المدة'))}</label><input name="duration" ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.duration || '02:30')}" /></div>
        <div><label>${kcEsc(tr('Chair *', 'الكرسي *'))}</label><input name="chair" required ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.chair || 'C-01')}" /></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status" ${canEdit ? '' : 'disabled'}>
          <option value="Scheduled" ${x?.status === 'Scheduled' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Scheduled'))}</option>
          <option value="In progress" ${x?.status === 'In progress' ? 'selected' : ''}>${kcEsc(dialysisStatusText('In progress'))}</option>
          <option value="Completed" ${x?.status === 'Completed' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Completed'))}</option>
          <option value="Cancelled" ${x?.status === 'Cancelled' ? 'selected' : ''}>${kcEsc(dialysisStatusText('Cancelled'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Pre weight (kg)', 'الوزن قبل (كغ)'))}</label><input name="preWeight" type="number" step="0.1" ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.preWeight ?? '')}" /></div>
        <div><label>${kcEsc(tr('Post weight (kg)', 'الوزن بعد (كغ)'))}</label><input name="postWeight" type="number" step="0.1" ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.postWeight ?? '')}" /></div>
        <div><label>${kcEsc(tr('Fluid removed (L)', 'السوائل المسحوبة (لتر)'))}</label><input name="fluidRemoved" type="number" step="0.1" ${canEdit ? '' : 'disabled'} value="${kcEsc(x?.fluidRemoved ?? '')}" /></div>
        <div style="grid-column:1/-1"><label>${kcEsc(tr('Notes', 'ملاحظات'))}</label><textarea name="notes" ${canEdit ? '' : 'disabled'}>${kcEsc(x?.notes || '')}</textarea></div>
      </div>
      <div class="dialysisActions">
        ${canEdit ? `<button type="submit">${kcEsc(tr('Save session', 'حفظ الجلسة'))}</button>` : ''}
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
        ${x && can('dialysis', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="dialysis" data-id="${kcEsc(x.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openStaffForm(id = '', onRefresh) {
  if (!guard('staff', id ? 'edit' : 'create')) return;
  const s = id ? (state.data.staff || []).find((x) => x.id === id) : null;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(s ? tr('Edit staff', 'تعديل موظف') : tr('Add staff', 'إضافة موظف'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="staff" data-edit-id="${kcEsc(s?.id || '')}">
      <div class="staffFormGrid">
        <div><label>${kcEsc(tr('Full name *', 'الاسم *'))}</label><input name="name" required value="${kcEsc(s?.name || '')}" /></div>
        <div><label>${kcEsc(tr('Staff ID *', 'رقم الموظف *'))}</label><input name="id" required value="${kcEsc(s?.id || '')}" ${s ? 'readonly' : ''} placeholder="ST-005" /></div>
        <div><label>${kcEsc(tr('Role', 'الدور'))}</label><select name="role">
          <option value="Nurse" ${s?.role === 'Nurse' ? 'selected' : ''}>${kcEsc(staffRoleText('Nurse'))}</option>
          <option value="Technician" ${s?.role === 'Technician' ? 'selected' : ''}>${kcEsc(staffRoleText('Technician'))}</option>
          <option value="Administrator" ${s?.role === 'Administrator' ? 'selected' : ''}>${kcEsc(staffRoleText('Administrator'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Department', 'القسم'))}</label><input name="department" value="${kcEsc(s?.department || '')}" /></div>
        <div><label>${kcEsc(tr('Phone', 'الهاتف'))}</label><input name="phone" value="${kcEsc(s?.phone || '')}" /></div>
        <div><label>${kcEsc(tr('Email', 'البريد'))}</label><input name="email" type="email" value="${kcEsc(s?.email || '')}" /></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status">
          <option value="Active" ${s?.status !== 'On leave' ? 'selected' : ''}>${kcEsc(tr('Active', 'نشط'))}</option>
          <option value="On leave" ${s?.status === 'On leave' ? 'selected' : ''}>${kcEsc(tr('On leave', 'في إجازة'))}</option>
        </select></div>
      </div>
      <div class="staffActions">
        <button type="submit">${kcEsc(tr('Save staff', 'حفظ الموظف'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${s && can('staff', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="staff" data-id="${kcEsc(s.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openMachineForm(id = '', onRefresh) {
  if (!guard('machines', id ? 'edit' : 'create')) return;
  const m = id ? (state.data.machines || []).find((x) => x.id === id) : null;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(m ? tr('Edit machine', 'تعديل جهاز') : tr('Add machine', 'إضافة جهاز'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="machine" data-edit-id="${kcEsc(m?.id || '')}">
      <div class="machineFormGrid">
        <div><label>${kcEsc(tr('Machine ID *', 'رقم الجهاز *'))}</label><input name="id" required value="${kcEsc(m?.id || '')}" ${m ? 'readonly' : ''} placeholder="M-07" /></div>
        <div><label>${kcEsc(tr('Model *', 'الموديل *'))}</label><input name="model" required value="${kcEsc(m?.model || '')}" /></div>
        <div><label>${kcEsc(tr('Chair', 'الكرسي'))}</label><input name="chair" value="${kcEsc(m?.chair || '')}" /></div>
        <div><label>${kcEsc(tr('Room', 'الغرفة'))}</label><input name="room" value="${kcEsc(m?.room || '')}" /></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status">
          <option value="Available" ${m?.status === 'Available' ? 'selected' : ''}>${kcEsc(machineStatusText('Available'))}</option>
          <option value="In Use" ${m?.status === 'In Use' ? 'selected' : ''}>${kcEsc(machineStatusText('In Use'))}</option>
          <option value="Maintenance" ${m?.status === 'Maintenance' ? 'selected' : ''}>${kcEsc(machineStatusText('Maintenance'))}</option>
          <option value="Offline" ${m?.status === 'Offline' ? 'selected' : ''}>${kcEsc(machineStatusText('Offline'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Last maintenance', 'آخر صيانة'))}</label><input name="lastMaintenance" type="date" value="${kcEsc(m?.lastMaintenance || '')}" /></div>
        <div><label>${kcEsc(tr('Next maintenance', 'الصيانة القادمة'))}</label><input name="nextMaintenance" type="date" value="${kcEsc(m?.nextMaintenance || '')}" /></div>
        <div><label>${kcEsc(tr('Notes', 'ملاحظات'))}</label><textarea name="notes">${kcEsc(m?.notes || '')}</textarea></div>
      </div>
      <div class="machineActions">
        <button type="submit">${kcEsc(tr('Save machine', 'حفظ الجهاز'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${m && can('machines', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="machines" data-id="${kcEsc(m.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openLabForm(id = '', onRefresh) {
  if (!guard('labs', id ? 'edit' : 'create')) return;
  const l = id ? (state.data.labs || []).find((x) => x.id === id) : null;
  const p = kcPatient();
  const patients = state.data.patients || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(l ? tr('Edit lab record', 'تعديل فحص') : tr('New lab record', 'فحص جديد'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="lab" data-edit-id="${kcEsc(l?.id || '')}">
      <div class="dialysisFormGrid">
        <div><label>${kcEsc(tr('Patient *', 'المريض *'))}</label><select name="patientId" required>${patients.map((q) => `<option value="${kcEsc(q.id)}" ${q.id === (l?.patientId || p.id) ? 'selected' : ''}>${kcEsc(q.name)} · ${kcEsc(q.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Date *', 'التاريخ *'))}</label><input name="date" type="date" required value="${kcEsc(l?.date || kcISODate())}" /></div>
        <div><label>Creatinine (mg/dL)</label><input name="creatinine" type="number" step="0.01" value="${kcEsc(l?.creatinine ?? '')}" /></div>
        <div><label>eGFR</label><input name="egfr" type="number" step="0.1" value="${kcEsc(l?.egfr ?? '')}" /></div>
        <div><label>Potassium (mmol/L)</label><input name="potassium" type="number" step="0.01" value="${kcEsc(l?.potassium ?? '')}" /></div>
        <div><label>Sodium (mmol/L)</label><input name="sodium" type="number" step="0.1" value="${kcEsc(l?.sodium ?? '')}" /></div>
        <div><label>Phosphate (mg/dL)</label><input name="phosphate" type="number" step="0.01" value="${kcEsc(l?.phosphate ?? '')}" /></div>
        <div><label>${kcEsc(tr('Weight (kg)', 'الوزن (كغ)'))}</label><input name="weight" type="number" step="0.1" value="${kcEsc(l?.weight ?? '')}" /></div>
        <div><label>${kcEsc(tr('Blood pressure', 'ضغط الدم'))}</label><input name="bp" placeholder="120/80" value="${kcEsc(l?.bp || '')}" /></div>
        <div style="grid-column:1/-1"><label>${kcEsc(tr('Notes', 'ملاحظات'))}</label><textarea name="notes">${kcEsc(l?.notes || '')}</textarea></div>
      </div>
      <div class="dialysisActions">
        <button type="submit">${kcEsc(tr('Save lab record', 'حفظ الفحص'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${l && can('labs', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="labs" data-id="${kcEsc(l.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openMedForm(id = '', onRefresh) {
  if (!guard('medications', id ? 'edit' : 'create')) return;
  const m = id ? (state.data.medications || []).find((x) => x.id === id) : null;
  const p = kcPatient();
  const patients = state.data.patients || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(m ? tr('Edit medication', 'تعديل دواء') : tr('Add medication', 'إضافة دواء'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="medication" data-edit-id="${kcEsc(m?.id || '')}">
      <div class="dialysisFormGrid">
        <div><label>${kcEsc(tr('Patient *', 'المريض *'))}</label><select name="patientId" required>${patients.map((q) => `<option value="${kcEsc(q.id)}" ${q.id === (m?.patientId || p.id) ? 'selected' : ''}>${kcEsc(q.name)} · ${kcEsc(q.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Medication name *', 'اسم الدواء *'))}</label><input name="name" required value="${kcEsc(m?.name || '')}" /></div>
        <div><label>${kcEsc(tr('Dose', 'الجرعة'))}</label><input name="dose" value="${kcEsc(m?.dose || '')}" /></div>
        <div><label>${kcEsc(tr('When', 'الموعد'))}</label><input name="time" value="${kcEsc(m?.time || '')}" /></div>
        <div><label>${kcEsc(tr('Status', 'الحالة'))}</label><select name="status">
          <option value="Active" ${m?.status !== 'Stopped' ? 'selected' : ''}>${kcEsc(tr('Active', 'نشط'))}</option>
          <option value="Stopped" ${m?.status === 'Stopped' ? 'selected' : ''}>${kcEsc(tr('Stopped', 'متوقف'))}</option>
        </select></div>
        <div style="grid-column:1/-1"><label>${kcEsc(tr('Notes', 'ملاحظات'))}</label><textarea name="note">${kcEsc(m?.note || '')}</textarea></div>
      </div>
      <div class="dialysisActions">
        <button type="submit">${kcEsc(tr('Save medication', 'حفظ الدواء'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
        ${m && can('medications', 'delete') ? `<button type="button" class="danger" data-action="delete-entity" data-entity="medications" data-id="${kcEsc(m.id)}">${kcEsc(tr('Delete', 'حذف'))}</button>` : ''}
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openPasswordModal() {
  const totpEnabled = !!state.user?.totpEnabled;
  const emailVerified = !!state.user?.emailVerified;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Account Security & 2FA', 'أمان الحساب والمصادقة الثنائية'))}</h2><p>${kcEsc(tr('Manage password, email verification, and TOTP two-factor authentication.', 'إدارة كلمة المرور وتأكيد البريد والمصادقة الثنائية TOTP.'))}</p></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalPasswordForm" class="patientForm">
      <div class="pub-field"><label>${kcEsc(tr('Current password *', 'كلمة المرور الحالية *'))}</label><input name="currentPassword" type="password" required /></div>
      <div class="pub-field"><label>${kcEsc(tr('New password * (8+ chars, letters & numbers)', 'كلمة المرور الجديدة * (8+ أحرف مع أرقام وحروف)'))}</label><input name="newPassword" type="password" required minlength="8" /></div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Update Password', 'تحديث كلمة المرور'))}</button>
      </div>
    </form>
    <hr style="border:none;border-top:1px solid var(--line);margin:14px 0" />
    <div style="display:grid;gap:10px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div><b>${kcEsc(tr('Email Verification', 'تأكيد البريد الإلكتروني'))}</b><div class="subtle">${emailVerified ? kcEsc(tr('Verified', 'موثق')) : kcEsc(tr('Pending verification', 'بانتظار التوثيق'))}</div></div>
        ${!emailVerified ? `<button type="button" class="secondary" id="resendVerifyBtn">${kcEsc(tr('Send verification code', 'إرسال رمز التأكيد'))}</button>` : `<span class="staffPill active">✓ ${kcEsc(tr('Verified', 'موثق'))}</span>`}
      </div>
      <div id="verifyEmailBox" class="hidden" style="display:flex;gap:8px"><input id="verifyTokenInput" placeholder="${kcEsc(tr('Verification code', 'رمز التأكيد'))}" /><button type="button" id="confirmVerifyBtn">${kcEsc(tr('Verify', 'تأكيد'))}</button></div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div><b>${kcEsc(tr('Two-Factor Auth (TOTP)', 'المصادقة الثنائية (2FA)'))}</b><div class="subtle">${totpEnabled ? kcEsc(tr('Enabled on this account', 'مفعلة على هذا الحساب')) : kcEsc(tr('Recommended for doctors & admins', 'موصى بها للأطباء والمديرين'))}</div></div>
        ${!totpEnabled ? `<button type="button" class="secondary" id="setup2faBtn">${kcEsc(tr('Setup 2FA', 'إعداد 2FA'))}</button>` : `<button type="button" class="danger" id="disable2faBtn">${kcEsc(tr('Disable 2FA', 'تعطيل 2FA'))}</button>`}
      </div>
      <div id="twoFaSetupBox"></div>
    </div>
    <div class="patientModalActions" style="margin-top:14px">
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `);

  document.getElementById('modalPasswordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const errBox = document.getElementById('modalFormErr');
    const data = Object.fromEntries(new FormData(form).entries());
    setButtonLoading(btn, true, tr('Updating…', 'جارٍ التحديث…'));
    if (errBox) errBox.innerHTML = '';
    try {
      const res = await kcApi('/auth/change-password', { method: 'POST', body: JSON.stringify(data) });
      if (res.csrfToken) state.csrfToken = res.csrfToken;
      closeModal();
      kcToast(tr('Password updated & prior sessions invalidated.', 'تم تحديث كلمة المرور وإبطال الجلسات السابقة.'), 'success');
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('resendVerifyBtn')?.addEventListener('click', async () => {
    try {
      await kcApi('/auth/resend-verification', { method: 'POST' });
      const box = document.getElementById('verifyEmailBox');
      if (box) box.classList.remove('hidden');
      kcToast(tr('Verification code sent to your email.', 'تم إرسال رمز التأكيد لبريدك.'), 'info');
    } catch (err) {
      kcToast(err.message, 'error');
    }
  });

  document.getElementById('confirmVerifyBtn')?.addEventListener('click', async () => {
    const token = document.getElementById('verifyTokenInput')?.value.trim();
    if (!token) return;
    try {
      await kcApi('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
      if (state.user) state.user.emailVerified = true;
      closeModal();
      kcToast(tr('Email verified successfully.', 'تم توثيق البريد بنجاح.'), 'success');
    } catch (err) {
      kcToast(err.message, 'error');
    }
  });

  document.getElementById('setup2faBtn')?.addEventListener('click', async () => {
    try {
      const res = await kcApi('/auth/2fa/setup', { method: 'POST' });
      const box = document.getElementById('twoFaSetupBox');
      if (box) {
        box.innerHTML = `
          <div style="border:1px solid var(--line);border-radius:10px;padding:10px;display:grid;gap:8px">
            <small>${kcEsc(tr('Secret Key (enter in Authenticator app):', 'المفتاح السري (أدخله في تطبيق المصادقة):'))}</small>
            <code style="font-size:13px;word-break:break-all">${kcEsc(res.secret)}</code>
            <div style="display:flex;gap:8px">
              <input id="totpVerifyCode" maxlength="6" placeholder="123456" />
              <button type="button" id="enable2faConfirmBtn">${kcEsc(tr('Enable 2FA', 'تفعيل 2FA'))}</button>
            </div>
          </div>`;
        document.getElementById('enable2faConfirmBtn')?.addEventListener('click', async () => {
          const code = document.getElementById('totpVerifyCode')?.value.trim();
          try {
            await kcApi('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
            if (state.user) state.user.totpEnabled = true;
            closeModal();
            kcToast(tr('Two-factor authentication enabled!', 'تم تفعيل المصادقة الثنائية بنجاح!'), 'success');
          } catch (err) {
            kcToast(err.message, 'error');
          }
        });
      }
    } catch (err) {
      kcToast(err.message, 'error');
    }
  });

  document.getElementById('disable2faBtn')?.addEventListener('click', async () => {
    const box = document.getElementById('twoFaSetupBox');
    if (box) {
      box.innerHTML = `<div style="display:flex;gap:8px"><input id="disable2faPass" type="password" placeholder="${kcEsc(tr('Current password', 'كلمة المرور الحالية'))}" /><button type="button" class="danger" id="confirmDisable2fa">${kcEsc(tr('Confirm disable', 'تأكيد التعطيل'))}</button></div>`;
      document.getElementById('confirmDisable2fa')?.addEventListener('click', async () => {
        const password = document.getElementById('disable2faPass')?.value || '';
        try {
          await kcApi('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password }) });
          if (state.user) state.user.totpEnabled = false;
          closeModal();
          kcToast(tr('Two-factor authentication disabled.', 'تم تعطيل المصادقة الثنائية.'), 'info');
        } catch (err) {
          kcToast(err.message, 'error');
        }
      });
    }
  });
}

export function openForgotPasswordModal() {
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Reset Password', 'استعادة كلمة المرور'))}</h2><p>${kcEsc(tr('Request a reset code by email and set a new password.', 'اطلب رمز الاستعادة عبر البريد وحدد كلمة مرور جديدة.'))}</p></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="forgotReqForm" class="patientForm">
      <div class="pub-field"><label>${kcEsc(tr('Account Email *', 'البريد الإلكتروني *'))}</label><input id="forgotEmail" name="email" type="email" required placeholder="user@example.com" /></div>
      <div class="patientModalActions"><button type="submit">${kcEsc(tr('Send Reset Code', 'إرسال رمز الاستعادة'))}</button></div>
    </form>
    <hr style="border:none;border-top:1px solid var(--line);margin:12px 0" />
    <form id="forgotCompleteForm" class="patientForm">
      <div class="pub-field"><label>${kcEsc(tr('Reset Code *', 'رمز الاستعادة *'))}</label><input name="token" required placeholder="${kcEsc(tr('Paste code from email', 'ألصق الرمز المرسل لبريدك'))}" /></div>
      <div class="pub-field"><label>${kcEsc(tr('New Password *', 'كلمة المرور الجديدة *'))}</label><input name="newPassword" type="password" required minlength="8" /></div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Reset Password', 'تعيين كلمة المرور'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
      </div>
    </form>
  `);

  document.getElementById('forgotReqForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modalFormErr');
    const email = document.getElementById('forgotEmail')?.value.trim() || '';
    try {
      const res = await kcApi('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner success">${kcEsc(res.message)}</div>`;
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
    }
  });

  document.getElementById('forgotCompleteForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modalFormErr');
    const data = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      await kcApi('/auth/reset-password', { method: 'POST', body: JSON.stringify(data) });
      closeModal();
      kcToast(tr('Password reset complete! You can now sign in.', 'تمت إعادة تعيين كلمة المرور! يمكنك تسجيل الدخول الآن.'), 'success');
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
    }
  });
}

export function openCreateUserForm(onRefresh) {
  if (!guard('permissions', 'edit')) return;
  const patients = state.data.patients || [];
  const doctors = state.data.doctors || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Add Team / User Account', 'إضافة حساب فريق / مستخدم'))}</h2><p>${kcEsc(tr('Create an account and optionally link it to a patient or doctor record.', 'أنشئ حساباً واربطه اختيارياً بملف مريض أو طبيب.'))}</p></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalUserForm" class="patientForm">
      <div class="patientFormGrid">
        <div><label>${kcEsc(tr('Full name *', 'الاسم الكامل *'))}</label><input name="fullName" required minlength="2" placeholder="${kcEsc(tr('Partner Name', 'اسم المستخدم'))}" /></div>
        <div><label>${kcEsc(tr('Email *', 'البريد الإلكتروني *'))}</label><input name="email" type="email" required placeholder="user@center.org" /></div>
        <div><label>${kcEsc(tr('Role *', 'الدور *'))}</label><select name="role"><option value="admin" selected>${kcEsc(tr('Center Admin', 'مدير المركز'))}</option><option value="doctor">${kcEsc(tr('Doctor', 'طبيب'))}</option><option value="nurse">${kcEsc(tr('Nurse', 'ممرض/ة'))}</option><option value="patient">${kcEsc(tr('Patient', 'مريض'))}</option></select></div>
        <div><label>${kcEsc(tr('Password * (8+ chars, letters & numbers)', 'كلمة المرور * (8+ أحرف مع أرقام وحروف)'))}</label><input name="password" type="password" required minlength="8" /></div>
        <div><label>${kcEsc(tr('Link Patient (optional)', 'ربط مريض (اختياري)'))}</label><select name="patientId"><option value="">—</option>${patients.map((p) => `<option value="${kcEsc(p.id)}">${kcEsc(p.name)} · ${kcEsc(p.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Link Doctor (optional)', 'ربط طبيب (اختياري)'))}</label><select name="doctorId"><option value="">—</option>${doctors.map((d) => `<option value="${kcEsc(d.id)}">${kcEsc(d.name)} · ${kcEsc(d.id)}</option>`).join('')}</select></div>
      </div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Create Account', 'إنشاء الحساب'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
      </div>
    </form>
  `);

  document.getElementById('modalUserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const errBox = document.getElementById('modalFormErr');
    const data = Object.fromEntries(new FormData(form).entries());
    setButtonLoading(btn, true, tr('Creating…', 'جارٍ الإنشاء…'));
    if (errBox) errBox.innerHTML = '';
    try {
      await kcApi('/users', { method: 'POST', body: JSON.stringify(data) });
      await loadAppData();
      closeModal();
      kcToast(tr('User account created.', 'تم إنشاء الحساب بنجاح.'), 'success');
      if (typeof onRefresh === 'function') onRefresh();
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
      setButtonLoading(btn, false);
    }
  });
}

export function openEditUserModal(userId, onRefresh) {
  if (!guard('permissions', 'edit')) return;
  const u = (state.data.users || []).find((x) => x.id === userId);
  if (!u) return;
  const patients = state.data.patients || [];
  const doctors = state.data.doctors || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Manage User Account', 'إدارة حساب المستخدم'))}</h2><p>${kcEsc(u.email)}</p></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalEditUserForm" class="patientForm">
      <div class="patientFormGrid">
        <div><label>${kcEsc(tr('Full name *', 'الاسم الكامل *'))}</label><input name="fullName" required value="${kcEsc(u.name)}" /></div>
        <div><label>${kcEsc(tr('Role *', 'الدور *'))}</label><select name="role">
          <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>${kcEsc(tr('Center Admin', 'مدير المركز'))}</option>
          <option value="doctor" ${u.role === 'doctor' ? 'selected' : ''}>${kcEsc(tr('Doctor', 'طبيب'))}</option>
          <option value="nurse" ${u.role === 'nurse' ? 'selected' : ''}>${kcEsc(tr('Nurse', 'ممرض/ة'))}</option>
          <option value="patient" ${u.role === 'patient' ? 'selected' : ''}>${kcEsc(tr('Patient', 'مريض'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Account Status', 'حالة الحساب'))}</label><select name="isActive">
          <option value="1" ${u.isActive ? 'selected' : ''}>${kcEsc(tr('Active', 'نشط'))}</option>
          <option value="0" ${!u.isActive ? 'selected' : ''}>${kcEsc(tr('Disabled (Revokes access)', 'معطل (إيقاف فوري)'))}</option>
        </select></div>
        <div><label>${kcEsc(tr('Reset Password (optional)', 'تعيين كلمة مرور جديدة (اختياري)'))}</label><input name="password" type="password" minlength="8" placeholder="${kcEsc(tr('Leave blank to keep current', 'اتركه فارغاً للإبقاء'))}" /></div>
        <div><label>${kcEsc(tr('Linked Patient', 'المريض المرتبط'))}</label><select name="patientId"><option value="">—</option>${patients.map((p) => `<option value="${kcEsc(p.id)}" ${u.patientId === p.id ? 'selected' : ''}>${kcEsc(p.name)} · ${kcEsc(p.id)}</option>`).join('')}</select></div>
        <div><label>${kcEsc(tr('Linked Doctor', 'الطبيب المرتبط'))}</label><select name="doctorId"><option value="">—</option>${doctors.map((d) => `<option value="${kcEsc(d.id)}" ${u.doctorId === d.id ? 'selected' : ''}>${kcEsc(d.name)} · ${kcEsc(d.id)}</option>`).join('')}</select></div>
      </div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Save Changes', 'حفظ التغييرات'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
      </div>
    </form>
  `);

  document.getElementById('modalEditUserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const errBox = document.getElementById('modalFormErr');
    const fd = Object.fromEntries(new FormData(form).entries());
    const payload = {
      fullName: fd.fullName,
      role: fd.role,
      isActive: fd.isActive === '1',
      patientId: fd.patientId || null,
      doctorId: fd.doctorId || null,
      ...(fd.password ? { password: fd.password } : {}),
    };
    setButtonLoading(btn, true, tr('Saving…', 'جارٍ الحفظ…'));
    if (errBox) errBox.innerHTML = '';
    try {
      await kcApi(`/users/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      await loadAppData();
      closeModal();
      kcToast(tr('User updated successfully.', 'تم تحديث المستخدم بنجاح.'), 'success');
      if (typeof onRefresh === 'function') onRefresh();
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
      setButtonLoading(btn, false);
    }
  });
}

export function openNotificationsModal(onRefresh) {
  const list = state.data.notifications || [];
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Notifications & Reminders', 'التنبيهات وتذكير المواعيد'))}</h2></div><button type="button" class="patientClose" data-action="close-modal" aria-label="${kcEsc(tr('Close', 'إغلاق'))}">×</button></div>
    <div class="kcList" style="max-height:360px;overflow:auto">
      ${list.length ? list.map((n) => `
        <div class="kcListRow" style="align-items:flex-start;gap:10px">
          <div>
            <b>${kcEsc(n.title)}</b>
            <div class="subtle" style="margin-top:3px">${kcEsc(n.body)}</div>
            <small class="subtle">${kcEsc(new Date(n.created_at || n.createdAt).toLocaleString())}</small>
          </div>
          ${n.status === 'unread' ? `<button type="button" class="kcBtn secondary" style="padding:4px 10px" data-notif-read="${kcEsc(n.id)}">${kcEsc(tr('Mark read', 'تمت القراءة'))}</button>` : `<span class="staffPill active">${kcEsc(tr('Read', 'مقروء'))}</span>`}
        </div>`).join('') : `<div class="subtle">${kcEsc(tr('No notifications yet.', 'لا توجد تنبيهات حالياً.'))}</div>`}
    </div>
    <div class="patientModalActions">
      <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Close', 'إغلاق'))}</button>
    </div>
  `, '.patientClose');

  document.querySelectorAll('[data-notif-read]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.notifRead;
      try {
        await kcApi(`/notifications/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'read' }) });
        const item = (state.data.notifications || []).find((x) => x.id === id);
        if (item) item.status = 'read';
        openNotificationsModal(onRefresh);
        if (typeof onRefresh === 'function') onRefresh();
      } catch (err) {
        kcToast(err.message, 'error');
      }
    });
  });
}

export function openSpecialistForm(onRefresh) {
  if (!guard('specialists', 'create')) return;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Add Kidney Specialist', 'إضافة طبيب كلى للدليل'))}</h2></div><button type="button" class="patientClose" data-action="close-modal">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="specialist" data-edit-id="">
      <div class="patientFormGrid">
        <div><label>${kcEsc(tr('Name (EN) *', 'الاسم بالإنجليزية *'))}</label><input name="name" required /></div>
        <div><label>${kcEsc(tr('Name (AR)', 'الاسم بالعربية'))}</label><input name="nameAr" /></div>
        <div><label>${kcEsc(tr('Specialty *', 'التخصص *'))}</label><input name="specialty" required value="Consultant Nephrologist" /></div>
        <div><label>${kcEsc(tr('Clinic / Hospital *', 'العيادة / المستشفى *'))}</label><input name="clinic" required /></div>
        <div><label>${kcEsc(tr('City', 'المدينة'))}</label><input name="city" value="Amman" /></div>
        <div><label>${kcEsc(tr('Country', 'الدولة'))}</label><input name="country" value="Jordan" /></div>
        <div><label>${kcEsc(tr('Phone', 'الهاتف'))}</label><input name="phone" /></div>
        <div><label>${kcEsc(tr('Official URL', 'الرابط الرسمي'))}</label><input name="source" type="url" /></div>
      </div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Add Specialist', 'إضافة الطبيب'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

export function openCenterForm(onRefresh) {
  if (!guard('centers', 'create')) return;
  showModal(`
    <div class="patientDialogHead"><div><h2>${kcEsc(tr('Add Dialysis Center', 'إضافة مركز غسيل للدليل'))}</h2></div><button type="button" class="patientClose" data-action="close-modal">×</button></div>
    <div id="modalFormErr"></div>
    <form id="modalCrudForm" data-entity="center" data-edit-id="">
      <div class="patientFormGrid">
        <div><label>${kcEsc(tr('Center Name (EN) *', 'اسم المركز *'))}</label><input name="name" required /></div>
        <div><label>${kcEsc(tr('Center Name (AR)', 'اسم المركز بالعربية'))}</label><input name="nameAr" /></div>
        <div><label>${kcEsc(tr('Address *', 'العنوان *'))}</label><input name="address" required /></div>
        <div><label>${kcEsc(tr('City', 'المدينة'))}</label><input name="city" value="Amman" /></div>
        <div><label>${kcEsc(tr('Country', 'الدولة'))}</label><input name="country" value="Jordan" /></div>
        <div><label>${kcEsc(tr('Phone', 'الهاتف'))}</label><input name="phone" /></div>
        <div><label>${kcEsc(tr('Services', 'الخدمات'))}</label><input name="services" value="Hemodialysis" /></div>
        <div><label>${kcEsc(tr('Hours', 'ساعات العمل'))}</label><input name="hours" value="24/7" /></div>
      </div>
      <div class="patientModalActions">
        <button type="submit">${kcEsc(tr('Add Center', 'إضافة المركز'))}</button>
        <button type="button" class="secondary" data-action="close-modal">${kcEsc(tr('Cancel', 'إلغاء'))}</button>
      </div>
    </form>
  `);
  bindModalFormSubmit(onRefresh);
}

function bindModalFormSubmit(onRefresh) {
  const form = document.getElementById('modalCrudForm');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    const errBox = document.getElementById('modalFormErr');
    const entity = form.dataset.entity;
    const editId = form.dataset.editId;
    const payload = Object.fromEntries(new FormData(form).entries());

    const endpointMap = {
      patient: '/patients',
      appointment: '/appointments',
      doctor: '/doctors',
      dialysis: '/dialysis',
      staff: '/staff',
      machine: '/machines',
      lab: '/labs',
      medication: '/medications',
      specialist: '/specialists',
      center: '/centers',
    };
    const base = endpointMap[entity];
    if (!base) return;

    setButtonLoading(btn, true, tr('Saving…', 'جارٍ الحفظ…'));
    if (errBox) errBox.innerHTML = '';
    try {
      await kcApi(editId ? `${base}/${encodeURIComponent(editId)}` : base, {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      await refreshEntityData(base);
      closeModal();
      kcToast(tr('Saved to database successfully.', 'تم الحفظ في قاعدة البيانات بنجاح.'), 'success');
      if (typeof onRefresh === 'function') onRefresh();
    } catch (err) {
      if (errBox) errBox.innerHTML = `<div class="kc-alert-banner error">${kcEsc(err.message)}</div>`;
      setButtonLoading(btn, false);
    }
  });
}

export async function handleDeleteEntity(entity, id, onRefresh) {
  const confirmed = await kcConfirm({
    title: tr('Confirm deletion', 'تأكيد الحذف'),
    message: tr('Are you sure you want to permanently delete this record?', 'هل أنت متأكد من حذف هذا السجل نهائياً؟'),
    confirmText: tr('Delete', 'حذف'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await kcApi(`/${entity}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshEntityData(entity);
    closeModal();
    kcToast(tr('Record deleted.', 'تم حذف السجل.'), 'success');
    if (typeof onRefresh === 'function') onRefresh();
  } catch (err) {
    kcToast(err.message, 'error');
  }
}
