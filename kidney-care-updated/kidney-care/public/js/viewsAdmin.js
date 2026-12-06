import { can, kcEsc, roleName, state, tr } from './core.js';

const PERM_MATRIX_RESOURCES = [
  ['patients', ['view', 'create', 'edit', 'delete']],
  ['appointments', ['view', 'create', 'edit', 'cancel']],
  ['doctors', ['view', 'create', 'edit', 'delete']],
  ['dialysis', ['view', 'create', 'edit', 'delete']],
  ['reports', ['view']],
  ['staff', ['view', 'create', 'edit', 'delete']],
  ['machines', ['view', 'create', 'edit', 'delete']],
  ['labs', ['view', 'create', 'edit', 'delete']],
  ['medications', ['view', 'create', 'edit', 'delete']],
  ['specialists', ['view', 'create', 'delete']],
  ['centers', ['view', 'create', 'delete']],
  ['ai', ['view']],
];

export function permissionsView() {
  if (!can('permissions', 'view')) return `<div class="card panel"><h2>${kcEsc(tr('Access denied', 'الوصول مرفوض'))}</h2></div>`;
  const perms = state.data.allPermissions || {};
  const users = state.data.users || [];
  const editableRoles = ['doctor', 'nurse', 'patient'];
  const canEditPerms = can('permissions', 'edit');

  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Role Permissions & Team Access', 'صلاحيات الأدوار وإدارة المستخدمين'))}</h2><p class="subtle">${kcEsc(tr('Manage staff/patient accounts, disable access immediately, and customize role permissions.', 'إدارة حسابات الفريق والمرضى، تعطيل الوصول فوراً، وتخصيص صلاحيات كل دور.'))}</p></div>
        ${canEditPerms ? `<button type="button" class="action" data-action="open-user-form">＋ ${kcEsc(tr('Add User Account', 'إضافة حساب مستخدم'))}</button>` : ''}
      </div>

      <div class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Authorized Center Accounts', 'حسابات المركز المصرح لها'))} (${users.length})</h3></div>
        <div class="kcList">
          ${users.map((u) => `
            <div class="kcListRow" style="flex-wrap:wrap;gap:10px">
              <div>
                <b>${kcEsc(u.name)}</b>
                <span class="staffPill ${u.isActive ? 'active' : 'leave'}" style="margin-inline-start:6px">${kcEsc(u.isActive ? tr('Active', 'نشط') : tr('Disabled', 'معطل'))}</span>
                ${u.totpEnabled ? `<span class="staffPill active" style="margin-inline-start:4px">2FA</span>` : ''}
                <div class="subtle">${kcEsc(u.email)}${u.patientId ? ` · Patient: ${kcEsc(u.patientId)}` : ''}${u.doctorId ? ` · Doctor: ${kcEsc(u.doctorId)}` : ''}</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center">
                <span class="staffPill active">${kcEsc(roleName(u.role))}</span>
                ${canEditPerms ? `<button type="button" class="kcBtn secondary" style="padding:6px 12px" data-action="open-edit-user" data-id="${kcEsc(u.id)}">${kcEsc(tr('Edit', 'تعديل'))}</button>` : ''}
              </div>
            </div>`).join('') || `<div class="subtle">${kcEsc(tr('No accounts loaded.', 'لا توجد حسابات.'))}</div>`}
        </div>
      </div>

      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
        ${editableRoles
          .map(
            (r) => `
          <form class="info permMatrixForm" data-role="${kcEsc(r)}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h4 style="margin:0">${kcEsc(roleName(r))}</h4>
              ${canEditPerms ? `<button type="submit" class="kcBtn" style="padding:6px 12px">${kcEsc(tr('Save', 'حفظ'))}</button>` : ''}
            </div>
            <div style="display:grid;gap:8px">
              ${PERM_MATRIX_RESOURCES.map(([res, actions]) => {
                const current = perms[r]?.[res] || [];
                return `
                  <div style="border:1px solid var(--line);border-radius:10px;padding:8px">
                    <b style="font-size:13px">${kcEsc(res)}</b>
                    <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:10px">
                      ${actions.map((act) => `
                        <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer">
                          <input type="checkbox" name="${kcEsc(res)}:${kcEsc(act)}" ${current.includes(act) ? 'checked' : ''} ${canEditPerms ? '' : 'disabled'} />
                          <span>${kcEsc(act)}</span>
                        </label>
                      `).join('')}
                    </div>
                  </div>`;
              }).join('')}
            </div>
          </form>`
          )
          .join('')}
      </div>
    </div>`;
}

export function billingView() {
  if (!can('billing', 'view')) return `<div class="card panel"><h2>${kcEsc(tr('Access denied', 'الوصول مرفوض'))}</h2></div>`;
  const plans = state.data.billing?.plans || [];
  const sub = state.data.billing?.subscription || {};
  const usage = state.data.billing?.usage || { patients: 0, machines: 0, staff: 0 };
  const canEdit = can('billing', 'edit');

  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle">
        <div><h2>${kcEsc(tr('Subscription, Plans & Quota Entitlements', 'الاشتراك والباقات وحدود الاستخدام'))}</h2><p class="subtle">${kcEsc(tr('Manage your dialysis center SaaS plan, usage limits, or hospital license key.', 'إدارة باقة المركز السحابية، حدود الاستخدام، أو مفتاح الترخيص المؤسسي.'))}</p></div>
        <span class="kcTag ok">${kcEsc(sub.status || 'active')}</span>
      </div>

      <div class="cards">
        <div class="info"><h4>${kcEsc(tr('Current Plan', 'الباقة الحالية'))}</h4><strong style="font-size:22px">${kcEsc(state.lang === 'ar' ? (sub.planNameAr || sub.planName) : (sub.planName || 'Pro'))}</strong><p>${kcEsc(sub.provider === 'stripe' ? 'Stripe Billing' : sub.provider === 'license' ? tr('License Key', 'مفتاح ترخيص') : tr('Standard Plan', 'باقة قياسية'))}</p></div>
        <div class="info"><h4>${kcEsc(tr('Patients Quota', 'حد المرضى'))}</h4><strong style="font-size:22px">${usage.patients} / ${sub.maxPatients || '—'}</strong><p>${kcEsc(tr('Active center patients', 'مرضى المركز المسجلون'))}</p></div>
        <div class="info"><h4>${kcEsc(tr('Machines Quota', 'حد الأجهزة'))}</h4><strong style="font-size:22px">${usage.machines} / ${sub.maxMachines || '—'}</strong><p>${kcEsc(tr('Dialysis units', 'أجهزة الغسيل'))}</p></div>
        <div class="info"><h4>${kcEsc(tr('Staff Quota', 'حد الموظفين'))}</h4><strong style="font-size:22px">${usage.staff} / ${sub.maxStaff || '—'}</strong><p>${kcEsc(tr('Clinical & admin staff', 'الكوادر المسجلة'))}</p></div>
      </div>

      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
        ${plans.map((p) => {
          const isCurrent = sub.planId === p.id;
          return `
            <div class="card panel" style="display:grid;gap:10px;border:${isCurrent ? '2px solid var(--blue)' : '1px solid var(--line)'}">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h3 style="margin:0">${kcEsc(state.lang === 'ar' ? p.nameAr : p.name)}</h3>
                <strong>$${p.priceMonthlyUsd}/mo</strong>
              </div>
              <div class="subtle">${p.maxPatients} ${kcEsc(tr('patients', 'مريض'))} · ${p.maxMachines} ${kcEsc(tr('machines', 'جهاز'))} · ${p.maxStaff} ${kcEsc(tr('staff', 'موظف'))}</div>
              <ul style="margin:0;padding-inline-start:18px;font-size:13px">${(p.features || []).map((f) => `<li>${kcEsc(f)}</li>`).join('')}</ul>
              ${canEdit ? `<button type="button" class="${isCurrent ? 'secondary' : 'action'}" data-action="checkout-plan" data-plan="${kcEsc(p.id)}" ${isCurrent ? 'disabled' : ''}>${isCurrent ? kcEsc(tr('Active Plan', 'الباقة الحالية')) : kcEsc(tr('Select Plan', 'اختيار الباقة'))}</button>` : ''}
            </div>`;
        }).join('')}
      </div>

      ${canEdit ? `
      <div class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Activate Enterprise License Key', 'تفعيل مفتاح ترخيص مستشفيات'))}</h3></div>
        <form id="licenseKeyForm" style="display:flex;gap:10px;flex-wrap:wrap">
          <input id="licenseKeyInput" class="kcInput" style="flex:1;min-width:220px" placeholder="KC-ENT-XXXX-XXXX" required />
          <button type="submit" class="action">${kcEsc(tr('Activate License', 'تفعيل الترخيص'))}</button>
        </form>
      </div>` : ''}
    </div>`;
}

export function databaseView() {
  if (!can('database', 'view')) return `<div class="card panel"><h2>${kcEsc(tr('Access denied', 'الوصول مرفوض'))}</h2></div>`;
  const counts = state.data.dbSummary?.counts || {};
  const engine = state.data.dbSummary?.engine || 'sqlite';
  const logs = state.data.audit || [];
  const msgs = state.data.contactMessages || [];
  const hasLegacyLocal = ['kcPatients_v1', 'kcAppointments_v1', 'kcDialysisSessions_v1'].some((k) => {
    try { return !!localStorage.getItem(k); } catch { return false; }
  });

  return `
    <div class="kcHubPage kc-fade-in">
      <div class="contentTitle"><div><h2>${kcEsc(tr('Database, Backups & Support Inbox', 'قاعدة البيانات والنسخ الاحتياطي وصندوق الرسائل'))}</h2><p class="subtle">${kcEsc(tr('Backed by transactional persistence with full audit logging.', 'مربوط بقاعدة بيانات حقيقية مع سجل تدقيق كامل.'))}</p></div><span class="kcTag ok">${kcEsc(engine === 'postgres' ? 'PostgreSQL Active' : 'SQLite Active')}</span></div>
      <div class="cards">${Object.entries(counts).map(([k, n]) => `<div class="info"><h4>${kcEsc(k.replace('kc', '').replace('_v1', ''))}</h4><strong style="font-size:24px">${n}</strong><p>${kcEsc(tr('records in DB', 'سجل في القاعدة'))}</p></div>`).join('')}</div>

      <div class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Backup, Import & Notifications', 'النسخ الاحتياطي والاستيراد والتنبيهات'))}</h3></div>
        <div style="display:flex;flex-wrap:wrap;gap:10px">
          <button type="button" class="action" data-action="export-db">${kcEsc(tr('Export Full JSON backup', 'تصدير نسخة JSON كاملة'))}</button>
          <button type="button" class="action" data-action="backup-now">${kcEsc(tr('Run Encrypted Backup', 'نسخ احتياطي مشفر الآن'))}</button>
          <button type="button" class="action" data-action="trigger-import-db">${kcEsc(tr('Import JSON backup', 'استيراد نسخة JSON'))}</button>
          <button type="button" class="action" data-action="send-reminders">${kcEsc(tr('Send Appointment Reminders', 'إرسال تذكير المواعيد'))}</button>
          ${hasLegacyLocal ? `<button type="button" class="action" data-action="migrate-local-db">${kcEsc(tr('Migrate legacy browser data to DB', 'ترحيل بيانات المتصفح القديمة إلى القاعدة'))}</button>` : ''}
          <button type="button" class="kc-btn-danger" data-action="reset-db">${kcEsc(tr('Reset starter dataset', 'إعادة البيانات المبدئية'))}</button>
          <input id="dbImportFile" type="file" accept="application/json,.json" class="hidden" />
        </div>
      </div>

      <div class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Contact Us Inbox', 'رسائل تواصل معنا'))} (${msgs.length})</h3></div>
        ${msgs.length ? `<div class="kcList">${msgs.slice(0, 20).map((m) => `<div class="kcListRow" style="align-items:flex-start"><div><b>${kcEsc(m.subject)} — ${kcEsc(m.name)} (${kcEsc(m.email)})</b><div class="subtle" style="margin-top:4px">${kcEsc(m.message)}</div><small class="subtle">${kcEsc(new Date(m.createdAt).toLocaleString())}</small></div><select class="kcSelect" style="height:34px" data-change="contact-status" data-id="${kcEsc(m.id)}"><option value="new" ${m.status === 'new' ? 'selected' : ''}>${kcEsc(tr('New', 'جديد'))}</option><option value="reviewed" ${m.status === 'reviewed' ? 'selected' : ''}>${kcEsc(tr('Reviewed', 'تمت المراجعة'))}</option><option value="resolved" ${m.status === 'resolved' ? 'selected' : ''}>${kcEsc(tr('Resolved', 'تم الحل'))}</option></select></div>`).join('')}</div>` : `<div class="subtle">${kcEsc(tr('No contact messages yet.', 'لا توجد رسائل تواصل بعد.'))}</div>`}
      </div>

      <div class="card panel">
        <div class="panelTitle"><h3>${kcEsc(tr('Recent Audit Log', 'سجل النشاطات الأخيرة'))}</h3><span class="subtle">${kcEsc(tr('Server-recorded events', 'مسجل على الخادم'))}</span></div>
        ${logs.length ? `<div class="kcList">${logs.slice(0, 25).map((x) => `<div class="kcListRow"><div><b>${kcEsc(x.action)} · ${kcEsc(x.resource)}</b><div class="subtle">${kcEsc(x.actor)} — ${kcEsc(x.details || '—')}</div></div><small class="subtle">${kcEsc(new Date(x.time).toLocaleString())}</small></div>`).join('')}</div>` : `<div class="subtle">${kcEsc(tr('No activity recorded.', 'لا توجد نشاطات مسجلة.'))}</div>`}
      </div>
    </div>`;
}
