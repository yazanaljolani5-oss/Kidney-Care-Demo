import { can, kcEsc, kcISODate, roleName, state, tr } from './core.js';
import {
  appointmentTypeText,
  dialysisStatusText,
  kcLatestLabs,
  kcPatient,
  kcPatientMeds,
  machineStatusText,
  NAV,
  patientStatusText,
  staffRoleText,
} from './clinicalData.js';
import { adminDashboard, doctorDashboard, initials, nurseDashboard, patientDashboard } from './viewsDashboards.js';
import { billingView, databaseView, permissionsView } from './viewsAdmin.js';
import { buildReportChartSvg, computeReportSnapshot } from './reportPrint.js';

function fmtDateShort(d) {
  if (!d) return '—';
  const x = new Date(`${d}T12:00:00`);
  if (Number.isNaN(x.getTime())) return d;
  return new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-JO' : 'en-US', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(x);
}

function patientPickerHtml() {
  if (!state.user || state.user.role === 'patient') return '';
  const visible = state.data.patients || [];
  if (!visible.length) return '';
  const cur = kcPatient();
  return `<select class="kcSelect" data-change="select-patient" aria-label="${kcEsc(tr('Select patient', 'اختر مريضاً'))}">${visible
    .map((p) => `<option value="${kcEsc(p.id)}" ${p.id === cur.id ? 'selected' : ''}>${kcEsc(p.name)} · ${kcEsc(p.id)}</option>`)
    .join('')}</select>`;
}

export function renderPatientTable(list) {
  if (!list.length) return `<div class="patientEmpty">${kcEsc(tr('No patients match your search.', 'لا يوجد مرضى مطابقون لبحثك.'))}</div>`;
  return `
    <table class="patientTable">
      <thead><tr><th>${kcEsc(tr('Patient', 'المريض'))}</th><th>${kcEsc(tr('Patient ID', 'رقم المريض'))}</th><th>${kcEsc(tr('Doctor', 'الطبيب'))}</th><th>${kcEsc(tr('Schedule', 'الجدول'))}</th><th>${kcEsc(tr('Status', 'الحالة'))}</th><th></th></tr></thead>
      <tbody>
        ${list.map((p) => `
          <tr>
            <td><div class="patientPerson"><div class="patientAvatar">${kcEsc(initials(p.name, 'P'))}</div><div><b>${kcEsc(p.name)}</b><small>${kcEsc(p.email)}</small></div></div></td>
            <td>${kcEsc(p.id)}</td><td>${kcEsc(p.doctor)}</td><td>${kcEsc(p.schedule)}</td>
            <td><span class="patientStatus ${p.status === 'Active' ? 'active' : p.status === 'Paused' ? 'paused' : 'review'}">${kcEsc(patientStatusText(p.status))}</span></td>
            <td><button type="button" class="patientAction" data-action="open-patient" data-id="${kcEsc(p.id)}">${kcEsc(tr('View', 'عرض'))}</button></td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

function patientsView() {
  if (!can('patients', 'view')) return `<div class="card panel"><h2>${kcEsc(tr('Access denied', 'الوصول مرفوض'))}</h2></div>`;
  const list = state.data.patients || [];
  return `
    <div class="patientsPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(state.user.role === 'doctor' ? tr('My Patients', 'مرضاي') : tr('Patients', 'المرضى'))}</h2><p class="subtle">${kcEsc(tr('Patient profiles, schedules and recorded care information.', 'ملفات المرضى والجداول ومعلومات الرعاية المسجلة.'))}</p></div>
        ${can('patients', 'create') ? `<button type="button" class="action" data-action="open-patient-form">＋ ${kcEsc(tr('Add patient', 'إضافة مريض'))}</button>` : ''}
      </div>
      <div class="patientStats">
        <div class="patientStat"><small>${kcEsc(tr('Total patients', 'إجمالي المرضى'))}</small><strong>${list.length}</strong><span>${kcEsc(tr('Registered records', 'سجلات مسجلة'))}</span></div>
        <div class="patientStat"><small>${kcEsc(tr('Active', 'النشطون'))}</small><strong>${list.filter((x) => x.status === 'Active').length}</strong><span>${kcEsc(tr('Currently active', 'نشطون حالياً'))}</span></div>
        <div class="patientStat"><small>${kcEsc(tr('Review', 'قيد المراجعة'))}</small><strong>${list.filter((x) => x.status === 'Review').length}</strong><span>${kcEsc(tr('Needs review', 'بحاجة للمراجعة'))}</span></div>
        <div class="patientStat"><small>${kcEsc(tr('Paused', 'متوقفون'))}</small><strong>${list.filter((x) => x.status === 'Paused').length}</strong><span>${kcEsc(tr('Treatment paused', 'العلاج متوقف'))}</span></div>
      </div>
      <section class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Patient directory', 'دليل المرضى'))}</h3></div>
        <div class="patientToolbar">
          <input class="patientSearch" id="patientSearch" data-filter="patients" placeholder="${kcEsc(tr('Search by name, ID or email…', 'ابحث بالاسم أو الرقم أو البريد…'))}" />
          <select class="patientFilter" id="patientFilter" data-filter="patients">
            <option value="all">${kcEsc(tr('All statuses', 'كل الحالات'))}</option>
            <option value="Active">${kcEsc(tr('Active', 'نشط'))}</option>
            <option value="Review">${kcEsc(tr('Review', 'قيد المراجعة'))}</option>
            <option value="Paused">${kcEsc(tr('Paused', 'متوقف'))}</option>
          </select>
        </div>
        <div class="patientTableWrap" id="patientTableHost" style="margin-top:13px">${renderPatientTable(list)}</div>
      </section>
    </div>`;
}

export function renderAppointmentsList(list, date, mode) {
  if (mode === 'week') {
    const base = new Date(`${date}T12:00:00`);
    const start = new Date(base);
    start.setDate(base.getDate() - base.getDay());
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = kcISODate(d);
      return {
        key,
        label: new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-JO' : 'en-US', { weekday: 'short' }).format(d),
        num: d.getDate(),
        items: list.filter((a) => a.date === key).sort((a, b) => a.time.localeCompare(b.time)),
      };
    });
    return `<div class="appointmentWeek">${days
      .map(
        (d) => `<div class="weekDay ${d.key === date ? 'today' : ''}"><div class="weekDayHead"><b>${kcEsc(d.label)}</b><span>${d.num}</span></div>${
          d.items.length
            ? d.items.map((a) => `<div class="weekAppt" data-action="open-appointment" data-id="${kcEsc(a.id)}"><b>${kcEsc(a.time)} · ${kcEsc(a.patient)}</b><small>${kcEsc(appointmentTypeText(a.type))} · ${kcEsc(a.chair)}</small></div>`).join('')
            : `<div class="subtle">${kcEsc(tr('No bookings', 'لا حجوزات'))}</div>`
        }</div>`
      )
      .join('')}</div>`;
  }
  const dayList = list.filter((a) => a.date === date).sort((a, b) => a.time.localeCompare(b.time));
  if (!dayList.length) return `<div class="appointmentEmpty">${kcEsc(tr('No appointments for this day.', 'لا توجد مواعيد لهذا اليوم.'))}</div>`;
  return `<div class="appointmentDayHead"><h3>${kcEsc(fmtDateShort(date))}</h3><span>${dayList.length} ${kcEsc(tr('appointments', 'مواعيد'))}</span></div><div class="appointmentList">${dayList
    .map(
      (a) => `<div class="appointmentRow"><div class="appointmentTime">${kcEsc(a.time)}</div><div class="appointmentMain"><div class="appointmentAvatar">${kcEsc(initials(a.patient, 'P'))}</div><div><b>${kcEsc(a.patient)}</b><small>${kcEsc(appointmentTypeText(a.type))} · ${kcEsc(a.doctor)} · ${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(a.chair)}</small></div></div><div class="appointmentMeta"><span class="appointmentStatus ${a.status.toLowerCase().replace(/\s+/g, '-')}">${kcEsc(dialysisStatusText(a.status))}</span><button type="button" class="appointmentAction" data-action="open-appointment" data-id="${kcEsc(a.id)}">${kcEsc(tr('View', 'عرض'))}</button></div></div>`
    )
    .join('')}</div>`;
}

function appointmentsView() {
  const list = state.data.appointments || [];
  const today = state.appointmentDate || kcISODate();
  return `
    <div class="appointmentsPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Appointments / Schedule', 'المواعيد / الجدول'))}</h2><p class="subtle">${kcEsc(tr('Manage appointments with interval-overlap conflict protection.', 'إدارة المواعيد مع منع تعارض الفترات الزمنية للكراسي والمرضى.'))}</p></div>
        ${can('appointments', 'create') ? `<button type="button" class="action" data-action="open-appointment-form">＋ ${kcEsc(tr('New appointment', 'موعد جديد'))}</button>` : ''}
      </div>
      <div class="appointmentStats">
        <div class="appointmentStat"><small>${kcEsc(tr('Today', 'اليوم'))}</small><strong>${list.filter((a) => a.date === kcISODate()).length}</strong><span>${kcEsc(tr('Appointments', 'مواعيد'))}</span></div>
        <div class="appointmentStat"><small>${kcEsc(tr('Scheduled', 'مجدولة'))}</small><strong>${list.filter((a) => a.status === 'Scheduled').length}</strong><span>${kcEsc(tr('Upcoming', 'قادمة'))}</span></div>
        <div class="appointmentStat"><small>${kcEsc(tr('In progress', 'قيد الجلسة'))}</small><strong>${list.filter((a) => a.status === 'In progress').length}</strong><span>${kcEsc(tr('Running', 'تجري حالياً'))}</span></div>
        <div class="appointmentStat"><small>${kcEsc(tr('Completed', 'مكتملة'))}</small><strong>${list.filter((a) => a.status === 'Completed').length}</strong><span>${kcEsc(tr('Recorded', 'مسجلة'))}</span></div>
      </div>
      <section class="card panel">
        <div class="appointmentToolbar">
          <div class="appointmentToolsLeft">
            <input class="appointmentDate" id="appointmentDate" type="date" value="${kcEsc(today)}" data-filter="appointments" />
            <input class="appointmentSearch" id="appointmentSearch" data-filter="appointments" placeholder="${kcEsc(tr('Search patient…', 'ابحث عن مريض…'))}" />
            <select class="appointmentFilter" id="appointmentFilter" data-filter="appointments">
              <option value="all">${kcEsc(tr('All statuses', 'كل الحالات'))}</option>
              <option value="Scheduled">${kcEsc(tr('Scheduled', 'مجدولة'))}</option>
              <option value="In progress">${kcEsc(tr('In progress', 'قيد الجلسة'))}</option>
              <option value="Completed">${kcEsc(tr('Completed', 'مكتملة'))}</option>
              <option value="Cancelled">${kcEsc(tr('Cancelled', 'ملغاة'))}</option>
            </select>
          </div>
          <div class="appointmentToolsRight"><div class="viewToggle">
            <button type="button" class="${state.appointmentViewMode === 'day' ? 'active' : ''}" data-action="appt-mode" data-mode="day">${kcEsc(tr('Day', 'يوم'))}</button>
            <button type="button" class="${state.appointmentViewMode === 'week' ? 'active' : ''}" data-action="appt-mode" data-mode="week">${kcEsc(tr('Week', 'أسبوع'))}</button>
          </div></div>
        </div>
        <div id="appointmentHost" style="margin-top:14px">${renderAppointmentsList(list, today, state.appointmentViewMode)}</div>
      </section>
    </div>`;
}

export function renderDoctorGrid(list) {
  if (!list.length) return `<div class="doctorEmpty">${kcEsc(tr('No doctors match your search.', 'لا يوجد أطباء مطابقون لبحثك.'))}</div>`;
  const patients = state.data.patients || [];
  return `<div class="doctorGrid">${list
    .map((d) => {
      const assigned = patients.filter((p) => p.doctorId === d.id || p.doctor === d.name).length;
      return `<article class="doctorCard">
        <div class="doctorTop"><div class="doctorAvatar">${kcEsc(initials(d.name, 'DR'))}</div><div><b>${kcEsc(d.name)}</b><small>${kcEsc(d.id)} · ${kcEsc(d.specialty)}</small></div><span class="doctorStatus ${d.status !== 'Available' ? 'off' : ''}">${kcEsc(d.status === 'Available' ? tr('Available', 'متاح') : tr('On leave', 'في إجازة'))}</span></div>
        <div class="doctorMeta">
          <div class="doctorMetaItem"><small>${kcEsc(tr('Assigned patients', 'المرضى المرتبطون'))}</small><strong>${assigned}</strong></div>
          <div class="doctorMetaItem"><small>${kcEsc(tr('Room', 'العيادة'))}</small><strong>${kcEsc(d.room)}</strong></div>
          <div class="doctorMetaItem"><small>${kcEsc(tr('Phone', 'الهاتف'))}</small><strong>${kcEsc(d.phone)}</strong></div>
          <div class="doctorMetaItem"><small>${kcEsc(tr('Email', 'البريد'))}</small><strong>${kcEsc(d.email)}</strong></div>
        </div>
        <div class="doctorCardActions"><button type="button" class="doctorAction primary" data-action="open-doctor" data-id="${kcEsc(d.id)}">${kcEsc(tr('View profile', 'عرض الملف'))}</button>${can('doctors', 'edit') ? `<button type="button" class="doctorAction" data-action="open-doctor-form" data-id="${kcEsc(d.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}</div>
      </article>`;
    })
    .join('')}</div>`;
}

function doctorsView() {
  const list = state.data.doctors || [];
  return `
    <div class="doctorsPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Doctors', 'الأطباء'))}</h2><p class="subtle">${kcEsc(tr('Doctor roster, availability and assigned patient overview.', 'قائمة الأطباء والتوفر ونظرة عامة على المرضى.'))}</p></div>
        ${can('doctors', 'create') ? `<button type="button" class="action" data-action="open-doctor-form">＋ ${kcEsc(tr('Add doctor', 'إضافة طبيب'))}</button>` : ''}
      </div>
      <div class="doctorStats">
        <div class="doctorStat"><small>${kcEsc(tr('Total doctors', 'إجمالي الأطباء'))}</small><strong>${list.length}</strong><span>${kcEsc(tr('Registered', 'مسجلون'))}</span></div>
        <div class="doctorStat"><small>${kcEsc(tr('Available', 'المتاحون'))}</small><strong>${list.filter((d) => d.status === 'Available').length}</strong><span>${kcEsc(tr('Currently available', 'متاحون حالياً'))}</span></div>
        <div class="doctorStat"><small>${kcEsc(tr('Nephrology', 'أمراض الكلى'))}</small><strong>${list.filter((d) => d.specialty === 'Nephrology').length}</strong><span>${kcEsc(tr('Specialists', 'اختصاصيون'))}</span></div>
        <div class="doctorStat"><small>${kcEsc(tr('Assigned patients', 'المرضى المرتبطون'))}</small><strong>${(state.data.patients || []).filter((p) => list.some((d) => p.doctorId === d.id || p.doctor === d.name)).length}</strong><span>${kcEsc(tr('In records', 'في السجلات'))}</span></div>
      </div>
      <section class="card panel">
        <div class="doctorToolbar"><div class="doctorTools">
          <input class="doctorSearch" id="doctorSearch" data-filter="doctors" placeholder="${kcEsc(tr('Search by name, ID or specialty…', 'ابحث بالاسم أو الرقم أو الاختصاص…'))}" />
          <select class="doctorFilter" id="doctorFilter" data-filter="doctors"><option value="all">${kcEsc(tr('All availability', 'كل حالات التوفر'))}</option><option value="Available">${kcEsc(tr('Available', 'متاح'))}</option><option value="On leave">${kcEsc(tr('On leave', 'في إجازة'))}</option></select>
        </div></div>
        <div id="doctorGridHost" style="margin-top:14px">${renderDoctorGrid(list)}</div>
      </section>
    </div>`;
}

export function renderDialysisList(list) {
  if (!list.length) return `<div class="dialysisEmpty">${kcEsc(tr('No dialysis sessions match the selected filters.', 'لا توجد جلسات غسيل مطابقة للفلاتر المحددة.'))}</div>`;
  return list
    .map(
      (x) => `<div class="dialysisRow"><div class="dialysisTime">${kcEsc(x.start || '—')}</div><div class="dialysisMain"><div class="dialysisAvatar">${kcEsc(initials(x.patient, 'P'))}</div><div><b>${kcEsc(x.patient)}</b><small>${kcEsc(x.date)} · ${kcEsc(x.patientId || '—')} · ${kcEsc(x.doctor || '—')} · ${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(x.chair || '—')}</small></div></div><div class="dialysisMeta"><span class="dialysisPill ${x.status === 'Completed' ? 'completed' : x.status === 'In progress' ? 'progress' : x.status === 'Cancelled' ? 'cancelled' : ''}">${kcEsc(dialysisStatusText(x.status))}</span>${x.fluidRemoved ? `<span class="dialysisPill">${kcEsc(x.fluidRemoved)} L</span>` : ''}<button type="button" class="dialysisAction" data-action="open-dialysis-form" data-id="${kcEsc(x.id)}">${kcEsc(can('dialysis', 'edit') ? tr('View / Edit', 'عرض / تعديل') : tr('View', 'عرض'))}</button></div></div>`
    )
    .join('');
}

export function smartCountdown(ts) {
  if (!Number.isFinite(ts)) return '—';
  let ms = Math.max(0, ts - Date.now());
  const d = Math.floor(ms / 86400000);
  ms %= 86400000;
  const h = Math.floor(ms / 3600000);
  ms %= 3600000;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${d ? d + 'd ' : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function dialysisView() {
  const list = state.data.dialysis || [];
  const today = kcISODate();
  const todayList = list.filter((x) => x.date === today);
  const next = list
    .filter((x) => x.status === 'Scheduled' && x.date && x.start)
    .map((x) => ({ ...x, _ts: new Date(`${x.date}T${x.start}:00`).getTime() }))
    .filter((x) => Number.isFinite(x._ts) && x._ts > Date.now())
    .sort((a, b) => a._ts - b._ts)[0] || null;
  const completed = list.filter((x) => x.status === 'Completed');
  const deltas = completed
    .map((x) => {
      const pre = parseFloat(x.preWeight);
      const post = parseFloat(x.postWeight);
      return Number.isFinite(pre) && Number.isFinite(post) ? +(pre - post).toFixed(1) : null;
    })
    .filter((v) => v !== null);
  const avgDelta = deltas.length ? (deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1) : null;

  return `
    <div class="dialysisPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Dialysis Sessions', 'جلسات الغسيل'))}</h2><p class="subtle">${kcEsc(tr('Start, monitor and complete recorded treatment sessions.', 'بدء ومتابعة وإنهاء جلسات العلاج المسجلة.'))}</p></div>
        ${can('dialysis', 'create') ? `<button type="button" class="action" data-action="open-dialysis-form">＋ ${kcEsc(tr('New session', 'جلسة جديدة'))}</button>` : ''}
      </div>
      <div class="dialysisStats">
        <div class="dialysisStat"><small>${kcEsc(tr('Today', 'اليوم'))}</small><strong>${todayList.length}</strong><span>${kcEsc(tr('Sessions', 'جلسات'))}</span></div>
        <div class="dialysisStat"><small>${kcEsc(tr('In progress', 'قيد الجلسة'))}</small><strong>${list.filter((x) => x.status === 'In progress').length}</strong><span>${kcEsc(tr('Active', 'فعالة'))}</span></div>
        <div class="dialysisStat"><small>${kcEsc(tr('Completed', 'مكتملة'))}</small><strong>${completed.length}</strong><span>${kcEsc(tr('Recorded', 'مسجلة'))}</span></div>
        <div class="dialysisStat"><small>${kcEsc(tr('Avg. weight loss', 'متوسط نزول الوزن'))}</small><strong>${avgDelta !== null ? `${avgDelta} kg` : '—'}</strong><span>${kcEsc(tr('Pre → Post', 'قبل → بعد'))}</span></div>
      </div>
      <div class="smartDCard">
        <div class="smartDHead"><div><h3>⏱️ ${kcEsc(tr('Next dialysis session', 'جلسة الغسيل القادمة'))}</h3><p>${next ? `${kcEsc(next.date)} · ${kcEsc(next.start)} · ${kcEsc(next.patient)}` : kcEsc(tr('No upcoming scheduled session.', 'لا توجد جلسة مجدولة قادمة.'))}</p></div><span class="smartDBadge">● ${kcEsc(tr('Live database', 'قاعدة بيانات مباشرة'))}</span></div>
        <div class="smartDCountdown"><div class="smartDCountdownIcon">◷</div><div><b>${kcEsc(next ? tr('Countdown', 'العد التنازلي') : tr('Schedule', 'الجدول'))}</b><small>${next ? `${kcEsc(tr('Chair', 'الكرسي'))} ${kcEsc(next.chair)} · ${kcEsc(next.duration)}` : kcEsc(tr('Schedule a session to start countdown', 'أضف جلسة مجدولة لبدء العد التنازلي'))}</small></div><div class="smartDTimer" id="smartDTimer" data-next-ts="${next ? next._ts : ''}">${next ? smartCountdown(next._ts) : '—'}</div></div>
      </div>
      <div class="dialysisToolbar"><div class="dialysisTools">
        <input id="dialysisSearch" class="dialysisSearch" data-filter="dialysis" placeholder="${kcEsc(tr('Search patient / ID / chair…', 'ابحث باسم المريض / الرقم / الكرسي…'))}" />
        <select id="dialysisFilter" class="dialysisFilter" data-filter="dialysis"><option value="all">${kcEsc(tr('All statuses', 'كل الحالات'))}</option><option value="Scheduled">${kcEsc(tr('Scheduled', 'مجدولة'))}</option><option value="In progress">${kcEsc(tr('In progress', 'قيد الجلسة'))}</option><option value="Completed">${kcEsc(tr('Completed', 'مكتملة'))}</option><option value="Cancelled">${kcEsc(tr('Cancelled', 'ملغاة'))}</option></select>
        <input id="dialysisDate" class="dialysisDate" type="date" value="" data-filter="dialysis" aria-label="${kcEsc(tr('Filter by date', 'تصفية بالتاريخ'))}" />
      </div></div>
      <div id="dialysisList" class="dialysisList">${renderDialysisList(list)}</div>
    </div>`;
}

function reportsView() {
  const { today, start, range, labels, inRange, completed, activeCount, cancelledCount, fluidTotal, patientsCount, completedSeries, fluidSeries, egfrSeries } = computeReportSnapshot();

  return `
    <div class="reportsPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Reports & Analytics', 'التقارير والتحليلات'))}</h2><p class="subtle">${kcEsc(tr('Operational reports calculated directly from recorded database entries.', 'تقارير تشغيلية محسوبة مباشرة من قاعدة البيانات.'))}</p></div>
        <div class="reportActions" style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" data-action="export-csv" data-type="sessions">${kcEsc(tr('Export Sessions CSV', 'تصدير الجلسات CSV'))}</button>
          <button type="button" data-action="export-csv" data-type="labs">${kcEsc(tr('Export Labs CSV', 'تصدير التحاليل CSV'))}</button>
          <button type="button" data-action="download-report-pdf">⬇ ${kcEsc(tr('Download PDF', 'تحميل PDF'))}</button>
          <button type="button" data-action="print-page">${kcEsc(tr('Print / Preview', 'طباعة / معاينة'))}</button>
        </div>
      </div>
      <div class="reportToolbar">
        <div class="reportTools">
          <select id="reportRange" class="reportSelect" data-filter="reports">
            <option value="today" ${range === 'today' ? 'selected' : ''}>${kcEsc(tr('Today', 'اليوم'))}</option>
            <option value="week" ${range === 'week' ? 'selected' : ''}>${kcEsc(tr('Last 7 days', 'آخر 7 أيام'))}</option>
            <option value="month" ${range === 'month' ? 'selected' : ''}>${kcEsc(tr('This month', 'هذا الشهر'))}</option>
          </select>
        </div>
        <div class="reportNotice">${kcEsc(tr('Range', 'الفترة'))}: ${kcEsc(start)} → ${kcEsc(today)}</div>
      </div>
      <div class="reportStats">
        <div class="reportStat"><small>${kcEsc(tr('Patients', 'المرضى'))}</small><strong>${patientsCount}</strong><span>${kcEsc(tr('Visible', 'الظاهرون'))}</span></div>
        <div class="reportStat"><small>${kcEsc(tr('Sessions', 'الجلسات'))}</small><strong>${inRange.length}</strong><span>${kcEsc(tr('In range', 'ضمن الفترة'))}</span></div>
        <div class="reportStat"><small>${kcEsc(tr('Completed', 'مكتملة'))}</small><strong>${completed.length}</strong><span>${kcEsc(tr('Completed', 'مكتملة'))}</span></div>
        <div class="reportStat"><small>${kcEsc(tr('In progress', 'قيد الجلسة'))}</small><strong>${activeCount}</strong><span>${kcEsc(tr('Active', 'نشطة'))}</span></div>
        <div class="reportStat"><small>${kcEsc(tr('Cancelled', 'ملغاة'))}</small><strong>${cancelledCount}</strong><span>${kcEsc(tr('Cancelled', 'ملغاة'))}</span></div>
        <div class="reportStat"><small>${kcEsc(tr('Fluid removed', 'السوائل المسحوبة'))}</small><strong>${fluidTotal.toFixed(1)} L</strong><span>${kcEsc(tr('Total', 'الإجمالي'))}</span></div>
      </div>
      <section class="reportAnalytics">
        <div class="reportChartGrid">
          <article class="reportChartCard"><div class="reportChartTitle"><div><h4>${kcEsc(tr('Completed sessions trend', 'اتجاه الجلسات المكتملة'))}</h4></div><b>${completed.length}</b></div>${buildReportChartSvg(completedSeries, labels, tr('No completed sessions.', 'لا توجد جلسات مكتملة.'))}</article>
          <article class="reportChartCard"><div class="reportChartTitle"><div><h4>${kcEsc(tr('Fluid removed (L)', 'السوائل المسحوبة (لتر)'))}</h4></div><b>${fluidTotal.toFixed(1)} L</b></div>${buildReportChartSvg(fluidSeries, labels, tr('No fluid records.', 'لا توجد قياسات سوائل.'))}</article>
          <article class="reportChartCard" style="grid-column:1/-1"><div class="reportChartTitle"><div><h4>${kcEsc(tr('eGFR laboratory trend', 'اتجاه eGFR المخبري'))}</h4></div></div>${buildReportChartSvg(egfrSeries, labels, tr('No eGFR records in this period.', 'لا توجد سجلات eGFR في هذه الفترة.'))}</article>
        </div>
      </section>
    </div>`;
}

export function renderStaffGrid(list) {
  if (!list.length) return `<div class="staffEmpty">${kcEsc(tr('No staff match your search.', 'لا يوجد موظفون مطابقون لبحثك.'))}</div>`;
  return `<div class="staffGrid">${list
    .map(
      (x) => `<div class="staffCard"><div class="staffAvatar">${kcEsc(initials(x.name, 'ST'))}</div><div class="staffCardMain"><b>${kcEsc(x.name)}</b><small>${kcEsc(x.id)} · ${kcEsc(staffRoleText(x.role))} · ${kcEsc(x.department)}</small></div><div class="staffMeta"><span class="staffPill ${x.status === 'Active' ? 'active' : 'leave'}">${kcEsc(x.status === 'Active' ? tr('Active', 'نشط') : tr('On leave', 'في إجازة'))}</span>${can('staff', 'edit') ? `<button type="button" class="staffAction" data-action="open-staff-form" data-id="${kcEsc(x.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}</div></div>`
    )
    .join('')}</div>`;
}

function staffView() {
  const list = state.data.staff || [];
  return `
    <div class="staffPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Staff', 'الموظفون'))}</h2><p class="subtle">${kcEsc(tr('Center staff directory and availability.', 'دليل موظفي المركز وحالة التوفر.'))}</p></div>
        ${can('staff', 'create') ? `<button type="button" class="action" data-action="open-staff-form">＋ ${kcEsc(tr('Add staff', 'إضافة موظف'))}</button>` : ''}
      </div>
      <div class="staffStats">
        <div class="staffStat"><small>${kcEsc(tr('Total staff', 'إجمالي الموظفين'))}</small><strong>${list.length}</strong></div>
        <div class="staffStat"><small>${kcEsc(tr('Active', 'النشطون'))}</small><strong>${list.filter((x) => x.status === 'Active').length}</strong></div>
        <div class="staffStat"><small>${kcEsc(tr('Nurses', 'التمريض'))}</small><strong>${list.filter((x) => x.role === 'Nurse').length}</strong></div>
        <div class="staffStat"><small>${kcEsc(tr('Technicians', 'الفنيون'))}</small><strong>${list.filter((x) => x.role === 'Technician').length}</strong></div>
      </div>
      <section class="card panel">
        <div class="staffToolbar"><div class="staffTools">
          <input id="staffSearch" class="staffSearch" data-filter="staff" placeholder="${kcEsc(tr('Search by name, ID or department…', 'ابحث بالاسم أو الرقم أو القسم…'))}" />
          <select id="staffFilter" class="staffFilter" data-filter="staff"><option value="all">${kcEsc(tr('All staff', 'كل الموظفين'))}</option><option value="Nurse">${kcEsc(tr('Nurses', 'التمريض'))}</option><option value="Technician">${kcEsc(tr('Technicians', 'الفنيون'))}</option><option value="Administrator">${kcEsc(tr('Administrators', 'الإداريون'))}</option></select>
        </div></div>
        <div id="staffGridHost" style="margin-top:14px">${renderStaffGrid(list)}</div>
      </section>
    </div>`;
}

export function renderMachineGrid(list) {
  if (!list.length) return `<div class="machineEmpty">${kcEsc(tr('No machines match your search.', 'لا توجد أجهزة مطابقة لبحثك.'))}</div>`;
  return `<div class="machineGrid">${list
    .map(
      (x) => `<div class="machineCard"><div class="machineIcon">⚙</div><div class="machineCardMain"><b>${kcEsc(x.id)} · ${kcEsc(x.model)}</b><small>${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(x.chair)} · ${kcEsc(x.room)} · ${kcEsc(tr('Next maint.', 'الصيانة القادمة'))}: ${kcEsc(x.nextMaintenance || '—')}</small></div><div class="machineMeta"><span class="machinePill ${x.status === 'Available' ? 'available' : x.status === 'In Use' ? 'use' : x.status === 'Maintenance' ? 'maintenance' : 'offline'}">${kcEsc(machineStatusText(x.status))}</span>${can('machines', 'edit') ? `<button type="button" class="machineAction" data-action="open-machine-form" data-id="${kcEsc(x.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}</div></div>`
    )
    .join('')}</div>`;
}

function machinesView() {
  const list = state.data.machines || [];
  const today = kcISODate();
  const due = list.filter((m) => m.nextMaintenance && m.nextMaintenance <= today);
  return `
    <div class="machinesPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Machines', 'الأجهزة'))}</h2><p class="subtle">${kcEsc(tr('Dialysis machine inventory, chair assignment and maintenance tracking.', 'سجل أجهزة الغسيل وتخصيص الكراسي وحالة الصيانة.'))}</p></div>
        ${can('machines', 'create') ? `<button type="button" class="action" data-action="open-machine-form">＋ ${kcEsc(tr('Add machine', 'إضافة جهاز'))}</button>` : ''}
      </div>
      <div class="kc7OpsCard">
        <div class="kc7OpsHead"><div><h3>${kcEsc(tr('Operational & Maintenance Snapshot', 'ملخص التشغيل والصيانة'))}</h3></div></div>
        <div class="kc7Pills">
          <span class="kc7Pill good">⚙ ${list.filter((x) => x.status === 'Available').length} ${kcEsc(tr('available', 'متاحة'))}</span>
          <span class="kc7Pill">🔄 ${list.filter((x) => x.status === 'In Use').length} ${kcEsc(tr('in use', 'قيد الاستخدام'))}</span>
          <span class="kc7Pill warn">🛠 ${list.filter((x) => x.status === 'Maintenance').length} ${kcEsc(tr('maintenance', 'صيانة'))}</span>
          <span class="kc7Pill ${due.length ? 'bad' : 'good'}">${due.length} ${kcEsc(tr('maintenance due/overdue', 'صيانة مستحقة'))}</span>
        </div>
      </div>
      <section class="card panel">
        <div class="machineToolbar"><div class="machineTools">
          <input id="machineSearch" class="machineSearch" data-filter="machines" placeholder="${kcEsc(tr('Search machine / model / chair…', 'ابحث بالجهاز / الموديل / الكرسي…'))}" />
          <select id="machineFilter" class="machineFilter" data-filter="machines"><option value="all">${kcEsc(tr('All statuses', 'كل الحالات'))}</option><option value="Available">${kcEsc(machineStatusText('Available'))}</option><option value="In Use">${kcEsc(machineStatusText('In Use'))}</option><option value="Maintenance">${kcEsc(machineStatusText('Maintenance'))}</option><option value="Offline">${kcEsc(machineStatusText('Offline'))}</option></select>
        </div></div>
        <div id="machineGridHost" style="margin-top:14px">${renderMachineGrid(list)}</div>
      </section>
    </div>`;
}

function bodyLabsView() {
  const p = kcPatient();
  const l = p?.id ? kcLatestLabs(p.id) : null;
  const ds = (state.data.dialysis || []).filter((x) => x.patientId === p.id || x.patient === p.name).slice(0, 6);
  const canCreate = can('labs', 'create');
  const vals = [
    ['Creatinine', l?.creatinine, 'mg/dL'],
    ['eGFR', l?.egfr, 'mL/min/1.73m²'],
    ['Potassium', l?.potassium, 'mmol/L'],
    ['Sodium', l?.sodium, 'mmol/L'],
  ];
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('My Body & Labs', 'جسمي وفحوصاتي'))}</h2><p class="subtle">${kcEsc(tr('Only recorded laboratory values are displayed.', 'تظهر هنا القيم المخبرية المسجلة فقط.'))}</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${patientPickerHtml()}${canCreate ? `<button type="button" class="action" data-action="open-lab-form">＋ ${kcEsc(tr('Add lab result', 'إضافة فحص'))}</button>` : ''}</div>
      </div>
      <div class="kcGrid4">
        ${vals.map(([n, v, u]) => `<div class="kcCard"><div class="kcIcon">🧪</div><h3>${n}</h3><div class="kcValue">${v != null && v !== '' ? kcEsc(v) : '—'}</div><span class="kcMuted">${v != null && v !== '' ? kcEsc(u) : kcEsc(tr('Not recorded', 'غير مسجل'))}</span></div>`).join('')}
      </div>
      <div class="kcGrid3">
        <div class="kcCard" style="grid-column:span 2"><h3>${kcEsc(tr('Latest recorded measurements', 'آخر القياسات المسجلة'))}</h3>
          <div class="kcList">${l ? `<div class="kcListRow"><b>${kcEsc(tr('Date', 'التاريخ'))}</b><span>${kcEsc(l.date)}</span></div><div class="kcListRow"><b>${kcEsc(tr('Weight', 'الوزن'))}</b><span>${l.weight ? kcEsc(l.weight) + ' kg' : '—'}</span></div><div class="kcListRow"><b>${kcEsc(tr('Blood pressure', 'ضغط الدم'))}</b><span>${kcEsc(l.bp || '—')}</span></div><div class="kcListRow"><b>${kcEsc(tr('Notes', 'ملاحظات'))}</b><span>${kcEsc(l.notes || '—')}</span></div>` : `<div class="kcMuted">${kcEsc(tr('No lab record entered yet.', 'لم يتم إدخال أي فحص بعد.'))}</div>`}</div>
          ${l && can('labs', 'edit') ? `<button type="button" class="kcBtn secondary" style="margin-top:12px" data-action="open-lab-form" data-id="${kcEsc(l.id)}">${kcEsc(tr('Edit latest record', 'تعديل آخر فحص'))}</button>` : ''}
        </div>
        <div class="kcCard"><h3>${kcEsc(tr('Dialysis weight history', 'سجل أوزان الغسيل'))}</h3><div class="kcList">${ds.length ? ds.map((x) => `<div class="kcListRow"><b>${kcEsc(x.date)}</b><span>${x.preWeight ? kcEsc(x.preWeight) + ' kg' : '—'} → ${x.postWeight ? kcEsc(x.postWeight) + ' kg' : '—'}</span></div>`).join('') : `<div class="kcMuted">${kcEsc(tr('No recorded sessions', 'لا توجد جلسات مسجلة'))}</div>`}</div></div>
      </div>
      <div class="kcNotice">${kcEsc(tr('Medical disclaimer: lab trends support care organization only; all clinical decisions must be made by your care team.', 'إخلاء مسؤولية: الفحوصات للتنظيم والمتابعة فقط، وجميع القرارات العلاجية يحددها فريق الرعاية الطبية.'))}</div>
    </div>`;
}

function nutritionView() {
  const p = kcPatient();
  const l = p?.id ? kcLatestLabs(p.id) : null;
  const flags = [];
  if (l?.potassium != null && l?.potassium !== '' && parseFloat(l.potassium) >= 5.1) flags.push(tr('Potassium needs clinical review', 'البوتاسيوم يحتاج مراجعة سريرية'));
  if (l?.phosphate != null && l?.phosphate !== '' && parseFloat(l.phosphate) >= 4.5) flags.push(tr('Phosphate needs clinical review', 'الفوسفور يحتاج مراجعة سريرية'));
  if (l?.sodium != null && l?.sodium !== '' && (parseFloat(l.sodium) < 135 || parseFloat(l.sodium) > 145)) flags.push(tr('Sodium is outside usual range', 'الصوديوم خارج النطاق المعتاد'));

  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Nutrition Plan', 'الجدول الغذائي'))}</h2><p class="subtle">${kcEsc(tr('Signals derived from latest recorded labs; individualized targets require a renal dietitian.', 'مؤشرات من آخر فحص مسجل؛ الأهداف الفردية يحددها أخصائي التغذية الكلوية.'))}</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${patientPickerHtml()}<span class="kcTag warn">${kcEsc(tr('Dietitian review required', 'يحتاج مراجعة الأخصائي'))}</span></div>
      </div>
      <div class="kcGrid3">
        <div class="kcCard"><div class="kcIcon">🧪</div><h3>${kcEsc(tr('Latest lab signals', 'مؤشرات آخر فحص'))}</h3>${l ? `<div class="kcList">${[['Potassium', l.potassium, 'mmol/L'], ['Phosphate', l.phosphate, 'mg/dL'], ['Sodium', l.sodium, 'mmol/L']].map(([k, v, u]) => `<div class="kcListRow"><b>${k}</b><span>${v != null && v !== '' ? kcEsc(v) + ' ' + u : '—'}</span></div>`).join('')}</div>` : `<div class="kcMuted">${kcEsc(tr('Add a lab record first.', 'أضف فحصاً أولاً.'))}</div>`}</div>
        <div class="kcCard" style="grid-column:span 2"><div class="kcIcon">🍽️</div><h3>${kcEsc(tr('Daily meal structure', 'هيكل الوجبات اليومية'))}</h3><table class="kcMealTable"><tbody><tr><td>${kcEsc(tr('Breakfast', 'الفطور'))}</td><td>${kcEsc(tr('Renal-friendly meal approved for current lab targets.', 'وجبة مناسبة للكلى ومعتمدة لأهداف فحوصاتك الحالية.'))}</td></tr><tr><td>${kcEsc(tr('Lunch', 'الغداء'))}</td><td>${kcEsc(tr('Portion-controlled meal per care-team plan.', 'وجبة بحصص محسوبة حسب خطة فريق الرعاية.'))}</td></tr><tr><td>${kcEsc(tr('Snack', 'وجبة خفيفة'))}</td><td>${kcEsc(tr('Approved low-sodium renal snack.', 'وجبة خفيفة مناسبة ومنخفضة الصوديوم.'))}</td></tr><tr><td>${kcEsc(tr('Dinner', 'العشاء'))}</td><td>${kcEsc(tr('Follow prescribed renal diet and fluid allowance.', 'اتبع الخطة الغذائية وخطة السوائل الموصوفة.'))}</td></tr></tbody></table></div>
      </div>
      ${flags.length ? `<div class="kcNotice warnBox">${flags.map((x) => `<div>⚠️ ${kcEsc(x)}</div>`).join('')}</div>` : ''}
    </div>`;
}

function medicationsView() {
  const p = kcPatient();
  const list = p?.id ? kcPatientMeds(p.id) : [];
  const canCreate = can('medications', 'create');
  const canEdit = can('medications', 'edit');
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Medications', 'الأدوية'))}</h2><p class="subtle">${kcEsc(tr('Only verified prescription records are stored here.', 'يتم حفظ الوصفات الموثقة فقط في هذا القسم.'))}</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${patientPickerHtml()}${canCreate ? `<button type="button" class="action" data-action="open-med-form">＋ ${kcEsc(tr('Add medication', 'إضافة دواء'))}</button>` : ''}</div>
      </div>
      <div class="kcGrid3">${list.length ? list.map((m) => `<div class="kcCard"><div class="kcIcon">💊</div><h3>${kcEsc(m.name)}</h3><div class="kcList"><div class="kcListRow"><b>${kcEsc(tr('Dose', 'الجرعة'))}</b><span>${kcEsc(m.dose || '—')}</span></div><div class="kcListRow"><b>${kcEsc(tr('When', 'الموعد'))}</b><span>${kcEsc(m.time || '—')}</span></div><div class="kcListRow"><b>${kcEsc(tr('Status', 'الحالة'))}</b><span>${kcEsc(m.status === 'Active' ? tr('Active', 'نشط') : tr('Stopped', 'متوقف'))}</span></div></div><p>${kcEsc(m.note || '')}</p>${canEdit ? `<button type="button" class="kcBtn secondary" data-action="open-med-form" data-id="${kcEsc(m.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}</div>`).join('') : `<div class="kcCard" style="grid-column:1/-1"><div class="kcMuted">${kcEsc(tr('No medication records entered for this patient.', 'لا توجد أدوية مسجلة لهذا المريض.'))}</div></div>`}</div>
      <div class="kcNotice">${kcEsc(tr('Never start, stop, or alter medication doses without consulting your prescribing clinician.', 'لا تبدأ أو توقف أو تغيّر جرعة أي دواء دون استشارة الطبيب المعالج.'))}</div>
    </div>`;
}

function myKidneyCareView() {
  const p = kcPatient();
  const ds = (state.data.dialysis || []).filter((x) => x.patientId === p.id || x.patient === p.name);
  const next = ds.filter((x) => x.status !== 'Completed' && x.status !== 'Cancelled')[0];
  const l = p?.id ? kcLatestLabs(p.id) : null;
  const meds = p?.id ? kcPatientMeds(p.id) : [];
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="kcHero"><div><h2>${kcEsc(tr('My Kidney Care', 'صحتي الكلوية'))}</h2><p>${kcEsc(tr('Your personal hub for nutrition, labs, dialysis, medications and verified care resources.', 'مركزك الشخصي للغذاء والفحوصات والغسيل والأدوية ومصادر الرعاية الموثقة.'))}</p></div><span class="kcHeroBadge">${kcEsc(tr('Personal health hub', 'مركز صحي شخصي'))}</span></div>
      <div class="kcGrid4">
        <div class="kcCard"><div class="kcIcon">🥗</div><h3>${kcEsc(tr('Nutrition Plan', 'الجدول الغذائي'))}</h3><p>${l ? kcEsc(tr('Linked to your latest labs.', 'مرتبط بآخر فحوصاتك.')) : kcEsc(tr('Add labs to view signals.', 'أضف فحوصات لعرض المؤشرات.'))}</p><button type="button" class="kcBtn" data-nav="nutrition">${kcEsc(tr('View plan', 'عرض الجدول'))}</button></div>
        <div class="kcCard"><div class="kcIcon">🧍</div><h3>${kcEsc(tr('Body & Labs', 'جسمي وفحوصاتي'))}</h3><p>${l ? kcEsc(tr(`Latest: ${l.date}`, `آخر سجل: ${l.date}`)) : kcEsc(tr('No lab record yet.', 'لا يوجد فحص بعد.'))}</p><button type="button" class="kcBtn" data-nav="labs">${kcEsc(tr('View labs', 'عرض الفحوصات'))}</button></div>
        <div class="kcCard"><div class="kcIcon">💧</div><h3>${kcEsc(tr('Dialysis Schedule', 'جلسات الغسيل'))}</h3><p>${next ? `${kcEsc(next.date)} · ${kcEsc(next.start)}` : kcEsc(tr('No upcoming session.', 'لا توجد جلسة قادمة.'))}</p><button type="button" class="kcBtn" data-nav="dialysis">${kcEsc(tr('View schedule', 'عرض الجدول'))}</button></div>
        <div class="kcCard"><div class="kcIcon">💊</div><h3>${kcEsc(tr('Medications', 'الأدوية'))}</h3><p>${meds.length} ${kcEsc(tr('active records', 'أدوية نشطة'))}</p><button type="button" class="kcBtn" data-nav="medications">${kcEsc(tr('View medications', 'عرض الأدوية'))}</button></div>
      </div>
      <div class="kcGrid3">
        <div class="kcCard"><h3>${kcEsc(tr('Kidney Specialists', 'أطباء الكلى'))}</h3><p>${kcEsc(tr('Verified regional nephrologists.', 'دليل أطباء الكلى الموثق.'))}</p><button type="button" class="kcBtn secondary" data-nav="specialists">${kcEsc(tr('Find specialist', 'ابحث عن طبيب'))}</button></div>
        <div class="kcCard"><h3>${kcEsc(tr('Dialysis Centers', 'مراكز الغسيل'))}</h3><p>${kcEsc(tr('Locate nearby centers.', 'ابحث عن مركز غسيل قريب.'))}</p><button type="button" class="kcBtn secondary" data-nav="centers">${kcEsc(tr('Find center', 'ابحث عن مركز'))}</button></div>
        <div class="kcCard"><h3>${kcEsc(tr('AI Kidney Assistant', 'مساعد الكلى'))}</h3><p>${kcEsc(tr('Ask about recorded data & education.', 'اسأل عن بياناتك والتثقيف الطبي.'))}</p><button type="button" class="kcBtn" data-nav="ai">${kcEsc(tr('Open AI Assistant', 'فتح المساعد'))}</button></div>
      </div>
    </div>`;
}

function specialistsView() {
  const list = state.data.specialists || [];
  const providers = [...new Set(list.map((d) => d.sourceLabel).filter(Boolean))];
  const cities = [...new Set(list.map((d) => d.city).filter(Boolean))];
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Kidney Specialists', 'أطباء الكلى'))}</h2><p class="subtle">${kcEsc(tr('Database-backed regional & center nephrology directory.', 'دليل أطباء الكلى الموثق والمحفوظ في قاعدة البيانات.'))}</p></div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="kcTag ok">${kcEsc(tr('Verified sources', 'مصادر موثقة'))}</span>
          ${can('specialists', 'create') ? `<button type="button" class="action" data-action="open-specialist-form">＋ ${kcEsc(tr('Add Specialist', 'إضافة طبيب'))}</button>` : ''}
        </div>
      </div>
      <div class="kcToolbar">
        <input class="kcInput" id="kcDocSearch" data-filter="specialists" placeholder="${kcEsc(tr('Search doctor, specialty, city or hospital…', 'ابحث عن الطبيب أو التخصص أو المدينة…'))}" />
        <select class="kcSelect" id="kcDocCity" data-filter="specialists"><option value="">${kcEsc(tr('All cities', 'كل المدن'))}</option>${cities.map((c) => `<option value="${kcEsc(c)}">${kcEsc(c)}</option>`).join('')}</select>
        <select class="kcSelect" id="kcDocHospital" data-filter="specialists"><option value="">${kcEsc(tr('All providers', 'كل الجهات'))}</option>${providers.map((p) => `<option value="${kcEsc(p)}">${kcEsc(p)}</option>`).join('')}</select>
      </div>
      <div class="kcDoctorGrid" id="kcDoctorGrid">${list.map((d) => `<div class="kcDoctor" data-search="${kcEsc([d.name, d.nameAr, d.specialty, d.specialtyAr, d.clinic, d.clinicAr, d.city, d.country, d.sourceLabel].join(' '))}" data-city="${kcEsc(d.city || '')}" data-hospital="${kcEsc(d.sourceLabel || '')}"><div class="kcDoctorTop"><div class="kcDoctorAvatar">DR</div><div><h4>${kcEsc(state.lang === 'ar' ? (d.nameAr || d.name) : d.name)}</h4><small>${kcEsc(state.lang === 'ar' ? (d.specialtyAr || d.specialty) : d.specialty)}</small></div></div><div class="kcList"><div class="kcListRow"><b>${kcEsc(tr('Phone', 'الهاتف'))}</b><span>${kcEsc(d.phone || '—')}</span></div><div class="kcListRow"><b>${kcEsc(tr('Clinic', 'العيادة'))}</b><span>${kcEsc(state.lang === 'ar' ? (d.clinicAr || d.clinic) : d.clinic)}</span></div><div class="kcListRow"><b>${kcEsc(tr('Location', 'الموقع'))}</b><span>${kcEsc([d.city, d.country].filter(Boolean).join(', '))}</span></div></div><div class="kcVerified"><span>✓</span>${kcEsc(state.lang === 'ar' ? (d.statusAr || d.status) : d.status)}</div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">${d.source ? `<a class="kcSourceLink" href="${kcEsc(d.source)}" target="_blank" rel="noopener noreferrer">${kcEsc(tr('Official source', 'المصدر الرسمي'))} ↗</a>` : '<span></span>'}${d.tenantId && can('specialists', 'delete') ? `<button type="button" class="kcBtn secondary" style="padding:4px 10px" data-action="delete-entity" data-entity="specialists" data-id="${kcEsc(d.id)}">${kcEsc(tr('Remove', 'حذف'))}</button>` : ''}</div></div>`).join('')}</div>
    </div>`;
}

export function renderCentersHtml(list) {
  return list
    .map(
      (c, i) => `<div class="kcCenter" data-id="${kcEsc(c.id)}"><span class="kcDistance">${c._distance != null ? `${c._distance.toFixed(1)} km` : kcEsc([c.city, c.country].filter(Boolean).join(', ') || tr('Location-based', 'حسب الموقع'))}</span><div class="kcCenterTop"><div class="staffAvatar">${i + 1}</div><div><h4>${kcEsc(state.lang === 'ar' ? (c.nameAr || c.name) : c.name)}</h4><small>${kcEsc(state.lang === 'ar' ? (c.servicesAr || c.services) : c.services)}</small></div></div><div class="kcList"><div class="kcListRow"><b>${kcEsc(tr('Phone', 'الهاتف'))}</b><span>${kcEsc(c.phone || '—')}</span></div><div class="kcListRow"><b>${kcEsc(tr('Address', 'العنوان'))}</b><span>${kcEsc(state.lang === 'ar' ? (c.addressAr || c.address) : c.address)}</span></div><div class="kcListRow"><b>${kcEsc(tr('Hours', 'الدوام'))}</b><span>${kcEsc(state.lang === 'ar' ? (c.hoursAr || c.hours) : c.hours)}</span></div></div><div class="kcCenterActions">${c.lat && c.lng ? `<a class="kcBtn secondary" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}" target="_blank" rel="noopener noreferrer">🧭 ${kcEsc(tr('Directions', 'الاتجاهات'))}</a>` : ''}${c.source ? `<a class="kcSourceLink" href="${kcEsc(c.source)}" target="_blank" rel="noopener noreferrer">${kcEsc(tr('Official details', 'التفاصيل الرسمية'))} ↗</a>` : ''}${c.tenantId && can('centers', 'delete') ? `<button type="button" class="kcBtn secondary" data-action="delete-entity" data-entity="centers" data-id="${kcEsc(c.id)}">${kcEsc(tr('Remove', 'حذف'))}</button>` : ''}</div></div>`
    )
    .join('');
}

function centersView() {
  const list = state.data.centers || [];
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Dialysis Centers Near You', 'مراكز الغسيل القريبة منك'))}</h2><p class="subtle">${kcEsc(tr('Multi-city dialysis centers directory with optional geolocation sorting.', 'دليل مراكز الغسيل متعدد المدن مع الترتيب الاختياري حسب الموقع.'))}</p></div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="kcTag ok">${kcEsc(tr('Verified providers', 'جهات موثقة'))}</span>
          ${can('centers', 'create') ? `<button type="button" class="action" data-action="open-center-form">＋ ${kcEsc(tr('Add Center', 'إضافة مركز'))}</button>` : ''}
        </div>
      </div>
      <div class="kcToolbar"><input class="kcInput" id="kcCenterSearch" data-filter="centers" placeholder="${kcEsc(tr('City, country, area or center name…', 'المدينة أو الدولة أو المنطقة أو اسم المركز…'))}" /><button type="button" class="kcBtn" data-action="find-nearby-centers">📍 ${kcEsc(tr('Use my location', 'استخدم موقعي'))}</button><button type="button" class="kcBtn secondary" data-action="reset-centers">${kcEsc(tr('Show all', 'عرض الكل'))}</button></div>
      <div class="kcCenterLayout">
        <div class="kcMap"><div class="kcMapLabel">📍 ${kcEsc(tr('Dialysis centers directory', 'دليل مراكز الغسيل'))}</div>${list.slice(0, 6).map((c, i) => `<button type="button" class="kcPin p${i + 1}" title="${kcEsc(state.lang === 'ar' ? (c.nameAr || c.name) : c.name)}" data-action="focus-center" data-id="${kcEsc(c.id)}">${i + 1}</button>`).join('')}<div class="kcMapFooter">${kcEsc(tr('Distances are straight-line estimates. Confirm chair availability directly with the center.', 'المسافات تقديرية. تأكد دائماً من توفر الكرسي مباشرة مع المركز.'))}</div></div>
        <div class="kcCenterGrid" id="kcCenterGrid" style="grid-template-columns:1fr">${renderCentersHtml(list)}</div>
      </div>
    </div>`;
}

function aiAssistantView() {
  const msgs = state.aiHistory.length
    ? state.aiHistory
    : [{ role: 'ai', text: tr('Hi! Ask me about your recorded sessions, lab summaries, medications, or kidney-care education. I cannot diagnose or alter prescriptions.', 'أهلاً! اسألني عن جلساتك المسجلة وملخص الفحوصات والأدوية أو التثقيف الكلوي. لا أستطيع التشخيص أو تغيير الوصفات.') }];
  return `
    <div class="kcHubPage kc-fade-in">
      <div class="kcAi">
        <div class="kcCard kcChat">
          <div class="kcHero" style="padding:14px"><div><h3>${kcEsc(tr('AI Kidney Assistant', 'مساعد الكلى الذكي'))}</h3><p>${kcEsc(tr('Connected to your live database records for educational navigation.', 'مرتبط ببياناتك المسجلة في قاعدة البيانات للمساعدة والتثقيف.'))}</p></div><span class="kcHeroBadge">AI</span></div>
          <div class="kcMessages" id="kcMessages">${msgs.map((m) => `<div class="kcMsg ${m.role === 'user' ? 'user' : 'ai'}">${kcEsc(m.text)}</div>`).join('')}</div>
          <form id="aiChatForm" class="kcChatInput">
            <input id="kcAiInput" maxlength="600" placeholder="${kcEsc(tr('Type your question…', 'اكتب سؤالك…'))}" required />
            <button type="submit" id="aiSendBtn" class="kcBtn">➤</button>
          </form>
        </div>
        <div class="kcCard">
          <h3>${kcEsc(tr('Try asking', 'جرّب أن تسأل'))}</h3>
          <button type="button" class="kcPrompt" data-action="ask-ai" data-q="${kcEsc(tr('What can I eat with kidney disease?', 'ماذا أستطيع أن آكل مع مرض الكلى؟'))}">${kcEsc(tr('What can I eat with kidney disease?', 'ماذا أستطيع أن آكل مع مرض الكلى؟'))}</button>
          <button type="button" class="kcPrompt" data-action="ask-ai" data-q="${kcEsc(tr('Explain my latest eGFR and labs', 'اشرح لي آخر نتائج الفحوصات وeGFR'))}">${kcEsc(tr('Explain my latest eGFR and labs', 'اشرح لي آخر نتائج الفحوصات وeGFR'))}</button>
          <button type="button" class="kcPrompt" data-action="ask-ai" data-q="${kcEsc(tr('Where are my dialysis sessions?', 'أين جلسات الغسيل الخاصة بي؟'))}">${kcEsc(tr('Where are my dialysis sessions?', 'أين جلسات الغسيل الخاصة بي؟'))}</button>
          <button type="button" class="kcPrompt" data-action="ask-ai" data-q="${kcEsc(tr('Show my active medications', 'اعرض أدويتي النشطة'))}">${kcEsc(tr('Show my active medications', 'اعرض أدويتي النشطة'))}</button>
          <div class="kcNotice" style="margin-top:12px">${kcEsc(tr('Educational assistant only. Contact your nephrology team for clinical decisions.', 'للتثقيف فقط. تواصل مع فريق الكلى لأي قرار علاجي.'))}</div>
        </div>
      </div>
    </div>`;
}

function buildAppShellParts() {
  const items = NAV[state.user?.role] || [];
  const isMobile = window.innerWidth <= 760;
  let navHtml = '';
  if (isMobile || items.length <= 7) {
    navHtml = items.map((n) => `<button type="button" class="${state.activeSection === n[0] ? 'active' : ''}" data-nav="${n[0]}">${kcEsc(tr(n[1], n[2]))}</button>`).join('');
  } else {
    const primary = items.slice(0, 6);
    const rest = items.slice(6);
    const inMore = rest.find((n) => n[0] === state.activeSection);
    navHtml =
      primary.map((n) => `<button type="button" class="${state.activeSection === n[0] ? 'active' : ''}" data-nav="${n[0]}">${kcEsc(tr(n[1], n[2]))}</button>`).join('') +
      `<div class="navMoreWrap" id="navMoreWrap"><button type="button" class="navMoreBtn ${inMore ? 'active' : ''}" data-action="toggle-nav-more">${kcEsc(inMore ? tr(inMore[1], inMore[2]) : tr('More', 'المزيد'))} ▾</button><div class="navMoreMenu">${rest.map((n) => `<button type="button" class="${state.activeSection === n[0] ? 'active' : ''}" data-nav="${n[0]}">${kcEsc(tr(n[1], n[2]))}</button>`).join('')}</div></div>`;
  }

  let bodyHtml = '';
  if (state.loadingData) {
    bodyHtml = `<div class="kc-loading-box"><span class="kc-spinner"></span><span>${kcEsc(tr('Loading clinical records…', 'جارٍ تحميل السجلات…'))}</span></div>`;
  } else {
    const v = state.activeSection;
    if (v === 'dashboard') {
      bodyHtml =
        state.user.role === 'doctor'
          ? doctorDashboard()
          : state.user.role === 'nurse'
            ? nurseDashboard()
            : state.user.role === 'patient'
              ? patientDashboard()
              : adminDashboard();
    } else if (v === 'patients') bodyHtml = patientsView();
    else if (v === 'appointments') bodyHtml = appointmentsView();
    else if (v === 'doctors') bodyHtml = doctorsView();
    else if (v === 'dialysis') bodyHtml = dialysisView();
    else if (v === 'reports') bodyHtml = reportsView();
    else if (v === 'staff') bodyHtml = staffView();
    else if (v === 'machines') bodyHtml = machinesView();
    else if (v === 'myhealth') bodyHtml = myKidneyCareView();
    else if (v === 'nutrition') bodyHtml = nutritionView();
    else if (v === 'labs') bodyHtml = bodyLabsView();
    else if (v === 'medications') bodyHtml = medicationsView();
    else if (v === 'specialists') bodyHtml = specialistsView();
    else if (v === 'centers') bodyHtml = centersView();
    else if (v === 'ai') bodyHtml = aiAssistantView();
    else if (v === 'permissions') bodyHtml = permissionsView();
    else if (v === 'billing') bodyHtml = billingView();
    else if (v === 'database') bodyHtml = databaseView();
    else bodyHtml = adminDashboard();
  }

  const errorBanner = state.loadError
    ? `<div class="kc-alert-banner error" style="margin-bottom:14px">${kcEsc(state.loadError)} <button type="button" class="kcBtn secondary" style="margin-inline-start:10px" data-action="retry-load">${kcEsc(tr('Retry', 'إعادة المحاولة'))}</button></div>`
    : '';

  const iconMap = { dashboard: '⌂', patients: '♟', appointments: '▣', dialysis: '◉', myhealth: '♥', nutrition: '✚', labs: '⌁', medications: '✚', reports: '▤', doctors: '♙', staff: '♙', machines: '⚙', centers: '⌖', specialists: '♙', ai: '✦', permissions: '◆', billing: '💳', database: '▦' };
  const mobileBar = items.slice(0, 5).map((n) => `<button type="button" class="${state.activeSection === n[0] ? 'active' : ''}" data-nav="${n[0]}" aria-label="${kcEsc(tr(n[1], n[2]))}"><span class="mbnIcon">${iconMap[n[0]] || '•'}</span><span>${kcEsc(tr(n[1], n[2]))}</span></button>`).join('');
  const navItem = items.find((n) => n[0] === state.activeSection);
  const crumb = state.activeSection === 'dashboard' ? tr('Center Overview', 'نظرة عامة على المركز') : `Kidney Care · ${navItem ? tr(navItem[1], navItem[2]) : state.activeSection}`;
  const unreadCount = (state.data.notifications || []).filter((n) => n.status === 'unread').length;

  return { navHtml, bodyHtml, errorBanner, mobileBar, crumb, unreadCount };
}

export function renderAppMetaAndBody() {
  const { navHtml, bodyHtml, errorBanner, mobileBar, crumb, unreadCount } = buildAppShellParts();
  const navEl = document.getElementById('nav');
  if (navEl) navEl.innerHTML = navHtml;
  const mobileEl = document.getElementById('mobileBottomNav');
  if (mobileEl) mobileEl.innerHTML = mobileBar;
  const crumbEl = document.getElementById('crumbBar');
  if (crumbEl) {
    crumbEl.textContent = crumb;
    crumbEl.classList.toggle('hidden', state.activeSection === 'dashboard');
  }
  const errEl = document.getElementById('appErrorHost');
  if (errEl) errEl.innerHTML = errorBanner;
  const notifBtn = document.querySelector('[data-action="open-notifications"]');
  if (notifBtn) notifBtn.textContent = unreadCount ? `🔔 ${unreadCount}` : '🔔';
  const viewsEl = document.getElementById('views');
  if (viewsEl) viewsEl.innerHTML = bodyHtml;
}

export function renderAppShell() {
  const { navHtml, bodyHtml, errorBanner, mobileBar, crumb, unreadCount } = buildAppShellParts();

  return `
    <div class="app" id="app" data-user-id="${kcEsc(state.user.id || '')}" data-lang="${kcEsc(state.lang)}">
      <header class="topbar">
        <div class="brand">
          <a href="/" data-route="/" aria-label="Kidney Care Home">
            <picture>
              <source srcset="/assets/images/logo.webp" type="image/webp" />
              <img src="/assets/images/logo.png" alt="Kidney Care" width="155" height="38" decoding="async" />
            </picture>
          </a>
        </div>
        <nav class="topnav" id="nav" aria-label="${kcEsc(tr('Workspace navigation', 'تنقل مساحة العمل'))}">${navHtml}</nav>
        <div class="topright">
          <button type="button" class="lang" data-action="toggle-lang">${state.lang === 'ar' ? 'English' : 'العربية'}</button>
          <button type="button" class="lang" data-action="open-notifications" title="${kcEsc(tr('Notifications', 'التنبيهات'))}">🔔${unreadCount ? ` ${unreadCount}` : ''}</button>
          <button type="button" class="lang" data-action="open-password-modal" title="${kcEsc(tr('Account security & 2FA', 'أمان الحساب والمصادقة الثنائية'))}">🔒</button>
          <div class="profile"><div class="avatar">${kcEsc(initials(state.user.name, 'U'))}</div><div><b>${kcEsc(state.user.name)}</b><small>${kcEsc(roleName(state.user.role))}</small></div></div>
          <button type="button" class="lang" data-action="logout">${kcEsc(tr('Sign out', 'خروج'))}</button>
        </div>
      </header>
      <main class="main">
        <div id="crumbBar" class="crumb${state.activeSection === 'dashboard' ? ' hidden' : ''}">${kcEsc(crumb)}</div>
        <div id="appErrorHost">${errorBanner}</div>
        <div id="views">${bodyHtml}</div>
      </main>
      <nav class="mobileBottomNav" id="mobileBottomNav" aria-label="${kcEsc(tr('Mobile navigation', 'تنقل الهاتف'))}">${mobileBar}</nav>
    </div>`;
}
