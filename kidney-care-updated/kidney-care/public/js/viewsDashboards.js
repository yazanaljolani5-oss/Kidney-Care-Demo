import { can, kcEsc, kcISODate, state, tr } from './core.js';
import { dialysisStatusText, kcLatestLabs, kcPatient, patientStatusText } from './clinicalData.js';

export function initials(name, fallback = 'KC') {
  return (
    String(name || '')
      .replace(/^Dr\.\s*/i, '')
      .split(/\s+/)
      .filter(Boolean)
      .map((x) => x[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || fallback
  );
}

function dashboardWeek() {
  const now = new Date();
  const day = (now.getDay() + 6) % 7;
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(now.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return {
      iso: kcISODate(d),
      dow: d.toLocaleDateString(state.lang === 'ar' ? 'ar-JO' : 'en-US', { weekday: 'short' }),
      num: d.getDate(),
    };
  });
}

export function adminDashboard() {
  const today = kcISODate();
  const patients = state.data.patients || [];
  const sessions = state.data.dialysis || [];
  const machines = state.data.machines || [];
  const labs = state.data.labs || [];
  const todaySessions = sessions.filter((x) => x.date === today).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const inProgress = todaySessions.filter((x) => x.status === 'In progress').length;
  const pendingReview = patients.filter((x) => x.status === 'Review').length;
  const machineAvailable = machines.filter((x) => x.status === 'Available').length;
  const week = dashboardWeek();
  const counts = week.map((d) => sessions.filter((x) => x.date === d.iso).length);
  const max = Math.max(1, ...counts);

  // Center-wide clinical aggregates (fixes misleading single-patient KC-1001 metrics)
  const completedSessions = sessions.filter((x) => x.status === 'Completed');
  const completedFluids = completedSessions
    .map((x) => parseFloat(x.fluidRemoved))
    .filter(Number.isFinite);
  const avgFluid = completedFluids.length
    ? (completedFluids.reduce((a, b) => a + b, 0) / completedFluids.length).toFixed(1)
    : null;

  const latestLabsPerPatient = patients.map((p) => kcLatestLabs(p.id)).filter(Boolean);
  const egfrValues = latestLabsPerPatient.map((l) => Number(l.egfr)).filter(Number.isFinite);
  const avgEgfr = egfrValues.length ? (egfrValues.reduce((a, b) => a + b, 0) / egfrValues.length).toFixed(1) : null;
  const flaggedLabsCount = latestLabsPerPatient.filter(
    (l) => (l.potassium != null && Number(l.potassium) >= 5.1) || (l.egfr != null && Number(l.egfr) < 15)
  ).length;
  const completionRate = sessions.length ? Math.round((completedSessions.length / sessions.length) * 100) : 0;

  const nextSession =
    sessions
      .filter((x) => x.date > today || (x.date === today && String(x.start || '') >= new Date().toTimeString().slice(0, 5)))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0] || null;

  return `
    <section class="hero kc-fade-in">
      <div class="heroLeft">
        <div class="welcome">
          <div class="welcomeEyebrow"><i></i>${kcEsc(state.user.tenantName || tr('Dialysis Operations', 'عمليات غسيل الكلى'))}</div>
          <h1><span class="welcomeGreet">${kcEsc(tr('Welcome back,', 'مرحباً بعودتك،'))}</span> ${kcEsc(state.user.name)}</h1>
          <p>${kcEsc(tr("Today's center-wide dialysis overview, patient flow, and live database activity.", 'نظرة شاملة على عمليات المركز وتدفق المرضى ونشاط قاعدة البيانات اليوم.'))}</p>
        </div>
        <div class="kidneyCard">
          <div class="kidneyStage" id="kidneyStage">
            <div class="kidneyOrbit"></div>
            <div class="kidneyOrbit outer"></div>
            <button type="button" class="kidneyPill" data-action="clinical-panel" data-panel="overview"><i></i>${kcEsc(tr('Center Health', 'صحة المركز'))}</button>
            <button type="button" class="kidneyBtn" data-action="clinical-panel" data-panel="overview" aria-label="${kcEsc(tr('Inspect center kidney overview', 'استعراض نظرة عامة على المركز'))}">
              <picture>
                <source srcset="/assets/images/kidney-hero.webp" type="image/webp" />
                <img class="kidneyImg" src="/assets/images/kidney-hero.png" alt="${kcEsc(tr('Anatomical kidney', 'رسم توضيحي للكلية'))}" width="295" height="295" />
              </picture>
            </button>
            <button type="button" class="kspot hilum" data-kzone="vascular" data-action="clinical-panel" data-panel="vascular" aria-label="${kcEsc(tr('Vascular access', 'الوصول الوعائي'))}"></button>
            <button type="button" class="kspot cortex" data-kzone="function" data-action="clinical-panel" data-panel="function" aria-label="${kcEsc(tr('Kidney function', 'وظائف الكلى'))}"></button>
            <button type="button" class="kspot ureter" data-kzone="fluid" data-action="clinical-panel" data-panel="fluid" aria-label="${kcEsc(tr('Fluid balance', 'توازن السوائل'))}"></button>
            <button type="button" class="kspot pole" data-kzone="plan" data-action="clinical-panel" data-panel="plan" aria-label="${kcEsc(tr('Dialysis plan', 'خطة الغسيل'))}"></button>
            <button type="button" class="kfloat tagDark" data-kzone="vascular" data-action="clinical-panel" data-panel="vascular"><i></i>${kcEsc(tr('Active Patients', 'المرضى النشطون'))}: ${patients.filter((p) => p.status === 'Active').length}</button>
            <button type="button" class="kfloat planPill" data-kzone="plan" data-action="clinical-panel" data-panel="plan">
              <b>${kcEsc(tr('Next Center Session', 'الجلسة القادمة بالمركز'))}</b>
              <span>${nextSession ? `${kcEsc(nextSession.date)} · ${kcEsc(nextSession.start || '—')}` : kcEsc(tr('No upcoming session', 'لا توجد جلسة قادمة'))}</span>
            </button>
            <button type="button" class="kfloat glass" data-kzone="function" data-action="clinical-panel" data-panel="function">
              <b>${kcEsc(tr('Center Avg eGFR', 'متوسط eGFR بالمركز'))}</b>
              <svg viewBox="0 0 90 22" width="84" height="20" style="margin-top:4px;display:block"><polyline points="2,16 20,12 38,14 56,7 74,10 88,4" fill="none" stroke="${avgEgfr ? '#1677ff' : '#8db7f5'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <strong class="${avgEgfr ? 'hasVal' : ''}">${avgEgfr ? kcEsc(avgEgfr) + ' mL/min' : kcEsc(tr('Not recorded', 'غير مسجل'))}</strong>
              <span>${latestLabsPerPatient.length} ${kcEsc(tr('patients with labs', 'مرضى بفحوصات'))}</span>
            </button>
            <button type="button" class="kfloat plain" data-kzone="fluid" data-action="clinical-panel" data-panel="fluid">
              <b>${kcEsc(tr('Avg. fluid loss', 'متوسط سحب السوائل'))}</b>
              <strong>${avgFluid !== null ? `${avgFluid} L` : '—'}</strong>
            </button>
            <div class="kidneyHint" id="kidneyHint">${kcEsc(tr('Click any indicator to inspect center metrics', 'اضغط على أي مؤشر لاستعراض تفاصيل المركز'))}</div>
          </div>
        </div>
        <div class="kcallGrid">
          <button type="button" class="kcallCard" data-nav="patients"><span class="callIcon">♟</span><span><b>${kcEsc(tr('Patient Roster', 'سجل المرضى'))}</b><span>${patients.length} ${kcEsc(tr('total patients', 'إجمالي المرضى'))}</span></span></button>
          <button type="button" class="kcallCard" data-nav="labs"><span class="callIcon">◔</span><span><b>${kcEsc(tr('Lab Signals', 'مؤشرات الفحوصات'))}</b><span>${flaggedLabsCount} ${kcEsc(tr('patients flagged', 'مرضى للمراجعة'))}</span></span></button>
          <button type="button" class="kcallCard" data-nav="dialysis"><span class="callIcon">◷</span><span><b>${kcEsc(tr('Completion Rate', 'نسبة الإنجاز'))}</b><span>${completionRate}% (${completedSessions.length}/${sessions.length})</span></span></button>
          <button type="button" class="kcallCard" data-nav="machines"><span class="callIcon">⚙</span><span><b>${kcEsc(tr('Machine Fleet', 'حالة الأجهزة'))}</b><span>${machineAvailable}/${machines.length} ${kcEsc(tr('available', 'متاح'))}</span></span></button>
        </div>
      </div>

      <div class="right">
        <div class="dashTopBar">
          <div class="dashQuickSearch">
            <span>🔍</span>
            <input id="dashQuickSearch" placeholder="${kcEsc(tr('Search patient & press Enter…', 'ابحث عن مريض واضغط Enter…'))}" aria-label="${kcEsc(tr('Quick search', 'بحث سريع'))}" />
          </div>
          <div class="dashTopActions">
            <span class="dashDatePill">📅 ${kcEsc(today)}</span>
            ${
              can('dialysis', 'create')
                ? `<button type="button" class="dashPrimaryBtn" data-action="open-dialysis-form">＋ ${kcEsc(tr('Log a Session', 'تسجيل جلسة'))}</button>`
                : `<button type="button" class="dashPrimaryBtn" data-nav="dialysis">${kcEsc(tr('Dialysis', 'الغسيل الكلوي'))}</button>`
            }
          </div>
        </div>

        <div class="card overview">
          <div class="panelTitle"><h3>${kcEsc(tr('Key Center Overview', 'نظرة سريعة على المركز'))}</h3><span class="kidneyLabel">${kcEsc(tr('Today', 'اليوم'))}</span></div>
          <div class="stats">
            <div class="stat" data-nav="dialysis"><div class="statHead"><div class="icon">◷</div><small>${kcEsc(tr("Today's dialysis", 'جلسات اليوم'))}</small></div><strong>${todaySessions.length}</strong><span>${kcEsc(tr('Recorded today', 'المسجلة اليوم'))}</span></div>
            <div class="stat" data-nav="dialysis"><div class="statHead"><div class="icon">◉</div><small>${kcEsc(tr('In progress', 'قيد التنفيذ'))}</small></div><strong>${String(inProgress).padStart(2, '0')}</strong><span>${kcEsc(tr('Live treatment', 'علاج حالي'))}</span></div>
            <div class="stat" data-nav="patients"><div class="statHead"><div class="icon">◌</div><small>${kcEsc(tr('Pending review', 'بانتظار المراجعة'))}</small></div><strong>${String(pendingReview).padStart(2, '0')}</strong><span>${kcEsc(tr('Clinical review', 'مراجعة سريرية'))}</span></div>
            <div class="stat" data-nav="machines"><div class="statHead"><div class="icon">▣</div><small>${kcEsc(tr('Machines', 'الأجهزة'))}</small></div><strong>${String(machines.length).padStart(2, '0')}</strong><span>${machineAvailable} ${kcEsc(tr('available', 'متاحة'))}</span></div>
          </div>
        </div>

        <div class="lowerGrid">
          <div class="lowerLeftStack">
            <div class="card panel">
              <div class="panelTitle"><div><h3>${kcEsc(tr('Weekly session activity', 'نشاط الجلسات الأسبوعي'))}</h3><strong style="font-size:20px;display:block;margin-top:2px">${patients.length} ${kcEsc(tr('patients', 'مرضى'))}</strong></div><button type="button" class="panelLink" data-nav="reports">${kcEsc(tr('View more', 'المزيد'))}</button></div>
              <div class="chart">
                <svg viewBox="0 0 620 140" preserveAspectRatio="none" aria-label="Weekly session chart">
                  <line x1="0" y1="120" x2="620" y2="120" stroke="#e8eff6"/>
                  <line x1="0" y1="78" x2="620" y2="78" stroke="#f0f5fa"/>
                  <line x1="0" y1="36" x2="620" y2="36" stroke="#f0f5fa"/>
                  <g fill="#dfe8f2">
                    ${counts.map((n, i) => {
                      const h = Math.max(8, Math.round((n / max) * 76));
                      const x = 28 + i * 86;
                      const y = 120 - h;
                      return `<rect x="${x}" y="${y}" width="22" height="${h}" rx="6"/>`;
                    }).join('')}
                  </g>
                  ${counts.map((n, i) => {
                    if (week[i].iso !== today) return '';
                    const h = Math.max(8, Math.round((n / max) * 76));
                    const x = 28 + i * 86;
                    const y = 120 - h;
                    return `<rect x="${x}" y="${y}" width="22" height="${h}" rx="6" fill="#1677ff"/><rect x="${x - 8}" y="${Math.max(2, y - 24)}" width="38" height="19" rx="6" fill="#0f2942"/><text x="${x + 11}" y="${Math.max(14, y - 11)}" text-anchor="middle" fill="#fff" font-size="10" font-weight="700">${n}</text>`;
                  }).join('')}
                </svg>
              </div>
              <div class="chartLegend">${week.map((d) => `<span>${kcEsc(d.dow)} ${d.num}</span>`).join('')}</div>
            </div>

            <div class="card panel">
              <div class="panelTitle"><h3>${kcEsc(tr('Center Clinical Summary', 'ملخص المؤشرات السريرية بالمركز'))}</h3><button type="button" class="panelLink" data-nav="labs">${kcEsc(tr('Open Labs', 'فتح الفحوصات'))}</button></div>
              <div style="display:flex;align-items:baseline;gap:10px">
                <strong style="font-size:20px">${avgEgfr ? `Avg eGFR ${kcEsc(avgEgfr)}` : `${labs.length} ${kcEsc(tr('labs', 'فحص'))}`}</strong>
                <span class="subtle">${flaggedLabsCount} ${kcEsc(tr('patients need electrolyte/eGFR review', 'مرضى بحاجة لمراجعة مخبرية'))}</span>
              </div>
              <div class="kbiTicks">${Array.from({ length: 24 }, (_, i) => `<span class="kbiTick ${i < Math.round((completionRate / 100) * 24) ? 'on' : ''}"></span>`).join('')}</div>
              <div class="kbiFoot"><span>${kcEsc(tr('Session Completion', 'نسبة إتمام الجلسات'))}</span><span>${completionRate}%</span></div>
            </div>
          </div>

          <div class="card panel scheduleCard">
            <div class="panelTitle"><h3>${kcEsc(tr('Schedule', 'الجدول'))}</h3><button type="button" class="panelLink" data-nav="appointments">${kcEsc(tr('View all', 'عرض الكل'))}</button></div>
            <div class="days">${week.map((d) => `<div class="day ${d.iso === today ? 'active' : ''}"><span>${kcEsc(d.dow)}</span><b>${String(d.num).padStart(2, '0')}</b></div>`).join('')}</div>
            <div class="schedule" style="margin-top:10px">
              ${
                todaySessions.slice(0, 5).map((s) => `
                  <div class="appt" data-action="open-dialysis-form" data-id="${kcEsc(s.id)}">
                    <div class="face">${kcEsc(initials(s.patient, 'P'))}</div>
                    <div><b>${kcEsc(s.patient)}</b><small>${kcEsc(tr('Dialysis', 'غسيل'))} · ${kcEsc(s.start || '—')} · ${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(s.chair || '—')}</small></div>
                    <span class="status">${kcEsc(dialysisStatusText(s.status))}</span>
                  </div>`).join('') || `<div class="appointmentEmpty">${kcEsc(tr('No dialysis sessions recorded for today.', 'لا توجد جلسات غسيل مسجلة لهذا اليوم.'))}</div>`
              }
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="clinical">
      <div class="card metric"><div class="panelTitle"><h3>${kcEsc(tr('Center Lab Coverage', 'تغطية الفحوصات المخبرية'))}</h3><span class="subtle">${kcEsc(tr('Latest records across patients', 'أحدث النتائج لكل مريض'))}</span></div><div class="big">${latestLabsPerPatient.length} / ${patients.length} <span class="unit">${kcEsc(tr('patients', 'مرضى'))}</span></div><div class="empty">${flaggedLabsCount ? kcEsc(tr(`${flaggedLabsCount} patient(s) flagged on latest lab`, `${flaggedLabsCount} مريض لديهم تنبيه في آخر فحص`)) : kcEsc(tr('All latest recorded labs within normal center thresholds.', 'آخر الفحوصات المسجلة مستقرة.'))}</div></div>
      <div class="card metric"><div class="panelTitle"><h3>${kcEsc(tr('Next scheduled session', 'الجلسة القادمة'))}</h3><span class="subtle">${kcEsc(tr('Live from database', 'من قاعدة البيانات'))}</span></div>${nextSession ? `<div class="big">${kcEsc(nextSession.date)}</div><p class="subtle">${kcEsc(nextSession.patient)} · ${kcEsc(nextSession.start)} · ${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(nextSession.chair)}</p><button type="button" class="kcBtn secondary" style="margin-top:10px" data-nav="dialysis">${kcEsc(tr('Open Dialysis', 'فتح الغسيل'))}</button>` : `<div class="empty">${kcEsc(tr('No upcoming dialysis session scheduled.', 'لا توجد جلسة غسيل قادمة مجدولة.'))}</div>`}</div>
    </section>
  `;
}

export function nurseDashboard() {
  const today = kcISODate();
  const sessions = (state.data.dialysis || []).filter((x) => x.date === today);
  const todayPatients = [...new Map(sessions.map((x) => [x.patientId || x.patient, x])).values()];
  const inProgress = sessions.filter((x) => x.status === 'In progress').length;
  const scheduled = sessions.filter((x) => x.status === 'Scheduled').length;
  const completed = sessions.filter((x) => x.status === 'Completed').length;
  const activeChairs = new Set(sessions.filter((x) => ['Scheduled', 'In progress'].includes(x.status)).map((x) => x.chair).filter(Boolean)).size;
  const rows = sessions.slice().sort((a, b) => (a.start || '').localeCompare(b.start || '')).slice(0, 7);
  const queue = sessions.filter((x) => ['Scheduled', 'In progress'].includes(x.status)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const statusClass = (s) => (s === 'In progress' ? 'progress' : s === 'Scheduled' ? 'scheduled' : 'completed');

  return `
    <div class="nurseDash kc-fade-in">
      <section class="nurseDashHero">
        <div><h2>${kcEsc(tr('Nurse Dashboard', 'لوحة تحكم الممرض/ة'))}</h2><p>${kcEsc(tr("Today's nursing view for dialysis sessions, patient flow and recorded measurements.", 'نظرة التمريض لليوم لجلسات الغسيل وحركة المرضى والقياسات المسجلة.'))}</p></div>
        <span class="nurseDashBadge">${kcEsc(tr('Recorded care data', 'بيانات الرعاية المسجلة'))}</span>
      </section>
      <section class="nurseDashStats">
        <div class="nurseDashStat"><small>${kcEsc(tr("Today's patients", 'مرضى اليوم'))}</small><strong>${todayPatients.length}</strong><span>${kcEsc(tr('With sessions today', 'لديهم جلسات اليوم'))}</span></div>
        <div class="nurseDashStat"><small>${kcEsc(tr('In progress', 'قيد الجلسة'))}</small><strong>${inProgress}</strong><span>${kcEsc(tr('Active sessions', 'جلسات فعالة'))}</span></div>
        <div class="nurseDashStat"><small>${kcEsc(tr('Scheduled', 'مجدولة'))}</small><strong>${scheduled}</strong><span>${kcEsc(tr('Waiting to start', 'بانتظار البدء'))}</span></div>
        <div class="nurseDashStat"><small>${kcEsc(tr('Chairs in use', 'الكراسي المستخدمة'))}</small><strong>${activeChairs}</strong><span>${completed} ${kcEsc(tr('completed today', 'مكتملة اليوم'))}</span></div>
      </section>
      <section class="nurseDashGrid">
        <div class="nurseDashCard">
          <div class="nurseDashTitle"><h3>${kcEsc(tr("Today's dialysis sessions", 'جلسات الغسيل اليوم'))}</h3><span>${kcEsc(today)}</span></div>
          ${rows.length ? `<table class="nurseDashTable"><thead><tr><th>${kcEsc(tr('Patient', 'المريض'))}</th><th>${kcEsc(tr('Time', 'الوقت'))}</th><th>${kcEsc(tr('Chair', 'الكرسي'))}</th><th>${kcEsc(tr('Status', 'الحالة'))}</th></tr></thead><tbody>${rows.map((x) => `<tr data-action="open-dialysis-form" data-id="${kcEsc(x.id)}"><td>${kcEsc(x.patient || '—')}</td><td>${kcEsc(x.start || '—')}</td><td>${kcEsc(x.chair || '—')}</td><td>${kcEsc(dialysisStatusText(x.status))}</td></tr>`).join('')}</tbody></table>` : `<div class="nurseDashEmpty">${kcEsc(tr('No dialysis sessions recorded for today.', 'لا توجد جلسات غسيل مسجلة لهذا اليوم.'))}</div>`}
        </div>
        <div class="nurseDashCard">
          <div class="nurseDashTitle"><h3>${kcEsc(tr('Nursing queue', 'قائمة التمريض'))}</h3><span>${kcEsc(tr('Click to open', 'اضغط للفتح'))}</span></div>
          <div class="nurseDashPatientList">${queue.length ? queue.slice(0, 6).map((x) => `<div class="nurseDashPatient" data-action="open-dialysis-form" data-id="${kcEsc(x.id)}"><div class="nurseDashAvatar">${kcEsc(initials(x.patient, 'P'))}</div><div><b>${kcEsc(x.patient || '—')}</b><small>${kcEsc(x.start || '—')} · ${kcEsc(tr('Chair', 'كرسي'))} ${kcEsc(x.chair || '—')}</small></div><span class="nurseDashPatientStatus ${statusClass(x.status)}">${kcEsc(dialysisStatusText(x.status))}</span></div>`).join('') : `<div class="nurseDashEmpty">${kcEsc(tr('The nursing queue is clear.', 'قائمة التمريض خالية حالياً.'))}</div>`}</div>
        </div>
      </section>
      <section class="nurseDashCard">
        <div class="nurseDashTitle"><h3>${kcEsc(tr('Quick actions', 'إجراءات سريعة'))}</h3></div>
        <div class="nurseDashActions">
          <button type="button" class="nurseDashAction primary" data-nav="dialysis"><b>${kcEsc(tr('Dialysis Sessions', 'جلسات الغسيل'))}</b><span>${kcEsc(tr('Start or update a session', 'بدء أو تحديث جلسة'))}</span></button>
          <button type="button" class="nurseDashAction" data-nav="patients"><b>${kcEsc(tr('Patients', 'المرضى'))}</b><span>${kcEsc(tr('Open patient records', 'فتح ملفات المرضى'))}</span></button>
          <button type="button" class="nurseDashAction" data-nav="appointments"><b>${kcEsc(tr('Appointments', 'المواعيد'))}</b><span>${kcEsc(tr("Check today's schedule", 'مراجعة جدول اليوم'))}</span></button>
          <button type="button" class="nurseDashAction" data-nav="labs"><b>${kcEsc(tr('Labs', 'الفحوصات'))}</b><span>${kcEsc(tr('Review recorded results', 'مراجعة النتائج المسجلة'))}</span></button>
        </div>
      </section>
    </div>
  `;
}

export function doctorDashboard() {
  const today = kcISODate();
  const patients = state.data.patients || [];
  const sessions = state.data.dialysis || [];
  const appointments = state.data.appointments || [];
  const todaySessions = sessions.filter((x) => x.date === today).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const upcoming = appointments.filter((x) => x.date >= today && x.status !== 'Cancelled').slice(0, 5);
  const reviewPatients = patients.filter((p) => p.status === 'Review');

  // Evaluate ONLY the latest lab record per assigned patient (fixes historical lab noise)
  const labAlerts = [];
  patients.forEach((p) => {
    const l = kcLatestLabs(p.id);
    if (!l) return;
    if (l.potassium !== null && l.potassium !== '' && parseFloat(l.potassium) >= 5.1) {
      labAlerts.push({ type: parseFloat(l.potassium) >= 6 ? 'danger' : 'warn', title: tr('Potassium review', 'مراجعة البوتاسيوم'), text: `${p.name} · K⁺ ${l.potassium} (${l.date})` });
    }
    if (l.egfr !== null && l.egfr !== '' && parseFloat(l.egfr) < 15) {
      labAlerts.push({ type: 'danger', title: tr('eGFR review', 'مراجعة eGFR'), text: `${p.name} · eGFR ${l.egfr} (${l.date})` });
    }
  });

  return `
    <div class="doctorDash kc-fade-in">
      <section class="doctorDashHero">
        <div><h2>${kcEsc(tr('Doctor Dashboard', 'لوحة تحكم الطبيب'))}</h2><p>${kcEsc(tr("Clinical view for your assigned patients, today's dialysis activity and latest recorded labs.", 'نظرة سريرية على مرضاك المعينين ونشاط الغسيل اليوم وآخر الفحوصات المسجلة.'))}</p></div>
        <span class="doctorDashBadge">${kcEsc(tr('Latest lab flags only', 'أحدث الفحوصات فقط'))}</span>
      </section>
      <section class="doctorDashStats">
        <div class="doctorDashStat"><small>${kcEsc(tr('My patients', 'مرضاي'))}</small><strong>${patients.length}</strong><span>${patients.filter((p) => p.status === 'Active').length} ${kcEsc(tr('active', 'نشط'))}</span></div>
        <div class="doctorDashStat"><small>${kcEsc(tr("Today's sessions", 'جلسات اليوم'))}</small><strong>${todaySessions.length}</strong><span>${todaySessions.filter((x) => x.status === 'In progress').length} ${kcEsc(tr('in progress', 'قيد التنفيذ'))}</span></div>
        <div class="doctorDashStat"><small>${kcEsc(tr('Needs review', 'بحاجة للمراجعة'))}</small><strong>${reviewPatients.length + labAlerts.length}</strong><span>${kcEsc(tr('Patient / latest lab flags', 'تنبيهات المرضى وآخر فحص'))}</span></div>
        <div class="doctorDashStat"><small>${kcEsc(tr('Upcoming appointments', 'المواعيد القادمة'))}</small><strong>${upcoming.length}</strong><span>${kcEsc(tr('Recorded schedule', 'الجدول المسجل'))}</span></div>
      </section>
      <section class="doctorDashGrid">
        <div class="doctorDashCard">
          <div class="doctorDashTitle"><h3>${kcEsc(tr("Today's dialysis sessions", 'جلسات الغسيل اليوم'))}</h3><span>${kcEsc(today)}</span></div>
          ${todaySessions.length ? `<table class="doctorDashTable"><thead><tr><th>${kcEsc(tr('Patient', 'المريض'))}</th><th>${kcEsc(tr('Time', 'الوقت'))}</th><th>${kcEsc(tr('Chair', 'الكرسي'))}</th><th>${kcEsc(tr('Status', 'الحالة'))}</th></tr></thead><tbody>${todaySessions.slice(0, 6).map((x) => `<tr data-action="open-dialysis-form" data-id="${kcEsc(x.id)}"><td>${kcEsc(x.patient || '—')}</td><td>${kcEsc(x.start || '—')}</td><td>${kcEsc(x.chair || '—')}</td><td>${kcEsc(dialysisStatusText(x.status))}</td></tr>`).join('')}</tbody></table>` : `<div class="doctorDashEmpty">${kcEsc(tr('No dialysis sessions recorded for today.', 'لا توجد جلسات غسيل مسجلة لهذا اليوم.'))}</div>`}
        </div>
        <div class="doctorDashCard">
          <div class="doctorDashTitle"><h3>${kcEsc(tr('My patient list', 'قائمة مرضاي'))}</h3></div>
          <div class="doctorDashPatientList">${patients.length ? patients.slice(0, 5).map((p) => `<div class="doctorDashPatient" data-action="open-patient" data-id="${kcEsc(p.id)}"><div class="doctorDashAvatar">${kcEsc(initials(p.name, 'P'))}</div><div><b>${kcEsc(p.name)}</b><small>${kcEsc(p.id)} · ${kcEsc(p.schedule)}</small></div><span class="doctorDashPatientStatus ${p.status === 'Review' ? 'review' : p.status === 'Paused' ? 'paused' : ''}">${kcEsc(patientStatusText(p.status))}</span></div>`).join('') : `<div class="doctorDashEmpty">${kcEsc(tr('No patients are assigned to you.', 'لا يوجد مرضى معينون لك.'))}</div>`}</div>
        </div>
      </section>
      <section class="doctorDashCard">
        <div class="doctorDashTitle"><h3>${kcEsc(tr('Clinical review queue', 'قائمة المراجعة السريرية'))}</h3></div>
        <div class="doctorDashAlerts">
          ${reviewPatients.map((p) => `<div class="doctorDashAlert"><b>${kcEsc(tr('Patient requires review', 'المريض بحاجة للمراجعة'))}</b><span>${kcEsc(p.name)} · ${kcEsc(tr('status is Review', 'الحالة قيد المراجعة'))}</span></div>`).join('')}
          ${labAlerts.map((a) => `<div class="doctorDashAlert ${a.type === 'danger' ? 'danger' : ''}"><b>${kcEsc(a.title)}</b><span>${kcEsc(a.text)}</span></div>`).join('')}
          ${!reviewPatients.length && !labAlerts.length ? `<div class="doctorDashEmpty">${kcEsc(tr('No review flags recorded.', 'لا توجد تنبيهات مراجعة مسجلة.'))}</div>` : ''}
        </div>
      </section>
    </div>
  `;
}

export function patientDashboard() {
  const p = kcPatient() || {};
  const today = kcISODate();
  const sessions = (state.data.dialysis || []).slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const next = sessions.find((x) => x.status !== 'Cancelled' && x.status !== 'Completed' && x.date >= today) || sessions[0] || null;
  const latest = p.id ? kcLatestLabs(p.id) : null;
  const completed = sessions.filter((x) => x.status === 'Completed').length;
  const active = sessions.filter((x) => x.status === 'In progress').length;
  const labSummary = latest
    ? [latest.egfr ? `eGFR ${latest.egfr}` : '', latest.creatinine ? `Cr ${latest.creatinine}` : '', latest.potassium ? `K⁺ ${latest.potassium}` : '', latest.bp ? `BP ${latest.bp}` : ''].filter(Boolean).join(' · ') || '—'
    : '—';

  return `
    <div class="patientDash kc-fade-in">
      <section class="patientDashHero">
        <div><span class="patientDashEyebrow">Kidney Care · ${kcEsc(tr('Patient Portal', 'بوابة المريض'))}</span><h2>${kcEsc(tr('Welcome back', 'أهلاً بعودتك'))}, ${kcEsc(p.name || state.user.name)}</h2><p>${kcEsc(tr('Your dialysis schedule, health records and care information in one place.', 'جدول الغسيل والسجلات الصحية ومعلومات الرعاية في مكان واحد.'))}</p></div>
        <div class="patientDashId"><small>${kcEsc(tr('Patient ID', 'رقم المريض'))}</small><b>${kcEsc(p.id || '—')}</b><span>${kcEsc(p.schedule || tr('Not scheduled', 'غير مجدول'))}</span></div>
      </section>
      <section class="patientDashStats">
        <div><small>${kcEsc(tr('Next session', 'الجلسة القادمة'))}</small><strong>${kcEsc(next?.date || '—')}</strong><span>${kcEsc(next?.start || '—')} · ${kcEsc(next?.status ? dialysisStatusText(next.status) : tr('No session', 'لا توجد جلسة'))}</span></div>
        <div><small>${kcEsc(tr('Completed sessions', 'الجلسات المكتملة'))}</small><strong>${completed}</strong><span>${kcEsc(tr('Recorded sessions', 'جلسات مسجلة'))}</span></div>
        <div><small>${kcEsc(tr('Current status', 'الحالة الحالية'))}</small><strong>${kcEsc(active ? tr('In progress', 'قيد الجلسة') : tr('Stable', 'مستقرة'))}</strong><span>${kcEsc(tr('From recorded care data', 'حسب بيانات الرعاية المسجلة'))}</span></div>
        <div><small>${kcEsc(tr('Latest lab', 'آخر فحص'))}</small><strong>${kcEsc(latest?.date || '—')}</strong><span>${kcEsc(latest ? tr('Latest recorded result', 'آخر نتيجة مسجلة') : tr('No result recorded', 'لا توجد نتيجة مسجلة'))}</span></div>
      </section>
      <section class="patientDashGrid">
        <div class="patientDashCard"><div class="patientDashTitle"><h3>${kcEsc(tr('Next dialysis session', 'جلسة الغسيل القادمة'))}</h3></div>
          ${next ? `<div class="patientDashSession"><div class="patientDashDate"><b>${kcEsc(next.date)}</b><span>${kcEsc(next.start)}</span></div><div><strong>${kcEsc(tr('Dialysis session', 'جلسة غسيل'))}</strong><p>${kcEsc(tr('Chair', 'الكرسي'))}: ${kcEsc(next.chair || '—')} · ${kcEsc(tr('Doctor', 'الطبيب'))}: ${kcEsc(next.doctor || p.doctor || '—')}</p></div><span class="patientDashPill">${kcEsc(dialysisStatusText(next.status))}</span></div>` : `<div class="patientDashEmpty">${kcEsc(tr('No upcoming dialysis session is recorded.', 'لا توجد جلسة غسيل قادمة مسجلة.'))}</div>`}
        </div>
        <div class="patientDashCard"><div class="patientDashTitle"><h3>${kcEsc(tr('Latest health record', 'آخر سجل صحي'))}</h3></div>
          ${latest ? `<div class="patientDashLab"><div><small>${kcEsc(tr('Date', 'التاريخ'))}</small><b>${kcEsc(latest.date)}</b></div><div><small>${kcEsc(tr('Result', 'النتيجة'))}</small><b>${kcEsc(labSummary)}</b></div></div>` : `<div class="patientDashEmpty">${kcEsc(tr('No recent lab result is available.', 'لا توجد نتيجة فحص حديثة متاحة.'))}</div>`}
        </div>
      </section>
      <section class="patientDashGrid">
        <div class="patientDashCard"><div class="patientDashTitle"><h3>${kcEsc(tr('Quick actions', 'إجراءات سريعة'))}</h3></div><div class="patientDashActions">
          <button type="button" data-nav="dialysis"><b>${kcEsc(tr('My Sessions', 'جلساتي'))}</b><span>${kcEsc(tr('View dialysis records', 'عرض سجلات الغسيل'))}</span></button>
          <button type="button" data-nav="appointments"><b>${kcEsc(tr('Appointments', 'المواعيد'))}</b><span>${kcEsc(tr('Review your appointments', 'مراجعة مواعيدك'))}</span></button>
          <button type="button" data-nav="labs"><b>${kcEsc(tr('Body & Labs', 'جسمي وفحوصاتي'))}</b><span>${kcEsc(tr('Review recorded results', 'مراجعة نتائج الفحوصات'))}</span></button>
          <button type="button" data-nav="medications"><b>${kcEsc(tr('Medications', 'الأدوية'))}</b><span>${kcEsc(tr('View your medication record', 'عرض سجل الأدوية'))}</span></button>
        </div></div>
        <div class="patientDashCard"><div class="patientDashTitle"><h3>${kcEsc(tr('Care information', 'معلومات الرعاية'))}</h3></div><div class="patientDashInfo"><div><span>${kcEsc(tr('Doctor', 'الطبيب'))}</span><b>${kcEsc(p.doctor || '—')}</b></div><div><span>${kcEsc(tr('Schedule', 'الجدول'))}</span><b>${kcEsc(p.schedule || '—')}</b></div><div><span>${kcEsc(tr('Vascular access', 'الوصول الوعائي'))}</span><b>${kcEsc(p.vascularAccess || '—')}</b></div><div><span>${kcEsc(tr('Email', 'البريد'))}</span><b>${kcEsc(p.email || state.user.email)}</b></div></div></div>
      </section>
    </div>
  `;
}
