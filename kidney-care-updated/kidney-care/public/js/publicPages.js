import { kcEsc, state, tr } from './core.js';

function pubHeader(activeRoute) {
  const isAuth = !!state.user;
  const links = [
    ['/', tr('Home', 'الرئيسية')],
    ['/about', tr('About', 'من نحن')],
    ['/contact', tr('Contact', 'تواصل معنا')],
    ['/privacy', tr('Privacy', 'الخصوصية')],
    ['/terms', tr('Terms', 'الشروط')],
  ];

  return `
    <header class="pub-header">
      <div class="pub-header-inner">
        <a href="/" class="pub-brand" data-route="/">
          <picture>
            <source srcset="/assets/images/logo.webp" type="image/webp" />
            <img src="/assets/images/logo.png" alt="Kidney Care" width="175" height="58" />
          </picture>
        </a>
        <button type="button" class="pub-mobile-toggle" data-action="toggle-pub-nav" aria-label="${kcEsc(tr('Toggle menu', 'فتح القائمة'))}" aria-expanded="false">☰</button>
        <nav class="pub-nav" id="pubNav" aria-label="${kcEsc(tr('Primary navigation', 'التنقل الرئيسي'))}">
          ${links
            .map(
              ([href, label]) =>
                `<a href="${href}" data-route="${href}" class="${activeRoute === href && !state.is404 ? 'active' : ''}">${kcEsc(label)}</a>`
            )
            .join('')}
        </nav>
        <div class="pub-header-actions">
          <button type="button" class="pub-lang-btn" data-action="toggle-lang">
            ${state.lang === 'ar' ? 'English' : 'العربية'}
          </button>
          ${
            isAuth
              ? `<a href="/app" data-route="/app" class="kc-btn-primary">${kcEsc(tr('Open Portal', 'فتح البوابة'))}</a>`
              : `<a href="/login" data-route="/login" class="kc-btn-secondary">${kcEsc(tr('Sign In', 'دخول'))}</a>
                 <a href="/register" data-route="/register" class="kc-btn-primary">${kcEsc(tr('Create Account', 'حساب جديد'))}</a>`
          }
        </div>
      </div>
    </header>
  `;
}

export function medicalDisclaimerBanner() {
  return `
    <aside class="kc-medical-disclaimer" role="note" aria-label="${kcEsc(tr('Medical Disclaimer', 'إخلاء مسؤولية طبية'))}">
      <strong>⚕️ ${kcEsc(tr('Medical Disclaimer', 'إخلاء مسؤولية طبية'))}</strong>
      ${kcEsc(
        tr(
          'Kidney Care is a clinical operations and patient record coordination platform. It does not provide medical diagnoses, prescribe medications, or replace qualified nephrologists and emergency medical services. In urgent symptoms or abnormal lab alerts, contact your dialysis unit or emergency services immediately.',
          'تطبيق Kidney Care هو منصة لتنظيم العمليات السريرية وسجلات الرعاية الصحية فقط. لا يقدم المنصة تشخيصاً طبياً ولا يصف أدوية ولا يُغني عن طبيب أمراض الكلى أو خدمات الطوارئ. عند ظهور أعراض طارئة أو نتائج مخبرية حرجة، يرجى التواصل فوراً مع وحدة غسيل الكلى أو الطوارئ.'
        )
      )}
    </aside>
  `;
}

function pubFooter() {
  return `
    <footer class="pub-footer">
      <div class="pub-footer-inner">
        <div>© ${new Date().getFullYear()} Kidney Care · ${kcEsc(tr('Dialysis Center & Patient Care Platform', 'منصة إدارة مراكز غسيل الكلى ورعاية المرضى'))}</div>
        <nav class="pub-footer-links" aria-label="${kcEsc(tr('Footer links', 'روابط التذييل'))}">
          <a href="/about" data-route="/about">${kcEsc(tr('About Us', 'من نحن'))}</a>
          <a href="/privacy" data-route="/privacy">${kcEsc(tr('Privacy Policy', 'سياسة الخصوصية'))}</a>
          <a href="/terms" data-route="/terms">${kcEsc(tr('Terms & Medical Disclaimer', 'الشروط وإخلاء المسؤولية'))}</a>
          <a href="/contact" data-route="/contact">${kcEsc(tr('Contact Us', 'تواصل معنا'))}</a>
        </nav>
      </div>
    </footer>
  `;
}

function homePage() {
  return `
    <section class="pub-hero kc-fade-in">
      <div>
        <div class="pub-eyebrow"><i></i>${kcEsc(tr('PRODUCTION DIALYSIS CARE PLATFORM', 'منصة متكاملة لرعاية غسيل الكلى'))}</div>
        <h1>${kcEsc(tr('Coordinated Kidney & Dialysis Care, Built for Real Clinical Teams.', 'رعاية متكاملة للكلى وغسيل الكلى، مصممة لفرق الرعاية والمرضى.'))}</h1>
        <p>${kcEsc(
          tr(
            'Unify patient records, dialysis session tracking, chair scheduling, lab trends, medication logs, and verified regional dialysis center directories in one secure bilingual workspace.',
            'اجمع ملفات المرضى، ومتابعة جلسات الغسيل، وجدولة الكراسي، واتجاهات الفحوصات، وسجلات الأدوية، ودليل مراكز الغسيل الموثقة في منصة واحدة آمنة باللغتين العربية والإنجليزية.'
          )
        )}</p>
        <div class="pub-hero-cta">
          <a href="${state.user ? '/app' : '/login'}" data-route="${state.user ? '/app' : '/login'}" class="kc-btn-primary">
            ${kcEsc(state.user ? tr('Go to Dashboard', 'الانتقال للوحة التحكم') : tr('Sign In to Portal', 'تسجيل الدخول للبوابة'))} →
          </a>
          <a href="/register" data-route="/register" class="kc-btn-secondary">${kcEsc(tr('Patient Registration', 'تسجيل مريض جديد'))}</a>
          <a href="/onboarding" data-route="/onboarding" class="kc-btn-secondary">${kcEsc(tr('Launch Center Workspace', 'تفعيل مركز جديد'))}</a>
        </div>
        <div class="pub-trust-row">
          <div class="pub-trust-item">
            <b>${kcEsc(tr('Role-Based Security', 'صلاحيات وصول دقيقة'))}</b>
            <span>${kcEsc(tr('Admin, Doctor, Nurse & Patient portals', 'بوابات مخصصة للإدارة والطبيب والتمريض والمريض'))}</span>
          </div>
          <div class="pub-trust-item">
            <b>${kcEsc(tr('Persistent Database', 'قاعدة بيانات حقيقية'))}</b>
            <span>${kcEsc(tr('Encrypted passwords & server audit logs', 'تشفير كلمات المرور وسجل تدقيق كامل'))}</span>
          </div>
          <div class="pub-trust-item">
            <b>${kcEsc(tr('Bilingual EN / AR', 'ثنائي اللغة عربي / إنجليزي'))}</b>
            <span>${kcEsc(tr('Full RTL/LTR responsive experience', 'تجربة متجاوبة كاملة للهاتف والتابلت والكمبيوتر'))}</span>
          </div>
        </div>
      </div>
      <div class="pub-hero-visual">
        <div class="pub-float-badge top">🩺 ${kcEsc(tr('Live Session & Chair Tracking', 'متابعة الجلسات والكراسي'))}</div>
        <picture>
          <source srcset="/assets/images/kidney-hero.webp" type="image/webp" />
          <img src="/assets/images/kidney-hero.png" alt="${kcEsc(tr('Anatomical kidney care visualization', 'رسم توضيحي للكلية'))}" width="400" height="374" />
        </picture>
        <div class="pub-float-badge bottom">🧪 ${kcEsc(tr('eGFR, Labs & Fluid Balance', 'الفحوصات وتوازن السوائل'))}</div>
      </div>
    </section>

    <section class="pub-section">
      <div class="pub-section-head">
        <h2>${kcEsc(tr('Everything a Dialysis Center & Patient Needs', 'كل ما يحتاجه مركز الغسيل والمريض في مكان واحد'))}</h2>
        <p>${kcEsc(tr('Every view enforces strict record visibility, server-side validation, and documented-values-only clinical clarity.', 'تطبق كل صفحة صلاحيات رؤية صارمة وتحققاً من البيانات على الخادم وعرضاً للبيانات الموثقة فقط دون أي أرقام مختلقة.'))}</p>
      </div>
      <div class="pub-grid-3">
        <article class="pub-card">
          <div class="pub-card-icon">📅</div>
          <h3>${kcEsc(tr('Conflict-Free Scheduling', 'جدولة خالية من التعارض'))}</h3>
          <p>${kcEsc(tr('Day and week appointment views with automatic server-side detection of chair and patient double-bookings.', 'عرض يومي وأسبوعي للمواعيد مع فحص تلقائي على الخادم لمنع تعارض الكراسي أو المواعيد.'))}</p>
        </article>
        <article class="pub-card">
          <div class="pub-card-icon">💧</div>
          <h3>${kcEsc(tr('Dialysis & Fluid Logging', 'توثيق جلسات الغسيل والسوائل'))}</h3>
          <p>${kcEsc(tr('Track pre/post-treatment weights, fluid removed, machine utilization, and upcoming session countdowns.', 'تسجيل الوزن قبل وبعد الجلسة، السوائل المسحوبة، استخدام الأجهزة، والعد التنازلي للجلسة القادمة.'))}</p>
        </article>
        <article class="pub-card">
          <div class="pub-card-icon">🧪</div>
          <h3>${kcEsc(tr('Labs, Meds & Nutrition Signals', 'الفحوصات والأدوية والتغذية'))}</h3>
          <p>${kcEsc(tr('Monitor creatinine, eGFR, potassium, sodium, and blood pressure alongside verified prescription records.', 'متابعة الكرياتينين وeGFR والبوتاسيوم والصوديوم وضغط الدم مع سجل الوصفات الموثقة.'))}</p>
        </article>
      </div>
      ${medicalDisclaimerBanner()}
    </section>
  `;
}

function aboutPage() {
  return `
    <article class="pub-doc kc-fade-in">
      <h1>${kcEsc(tr('About Kidney Care', 'عن منصة Kidney Care'))}</h1>
      <div class="pub-doc-meta">${kcEsc(tr('Clinical Coordination & Dialysis Operations Platform', 'منصة تنسيق الرعاية السريرية وعمليات غسيل الكلى'))}</div>
      <p>${kcEsc(
        tr(
          'Kidney Care was designed to bridge the daily operational needs of dialysis centers with clear, accessible health tracking for kidney patients and their care teams.',
          'صُممت منصة Kidney Care لتلبية الاحتياجات التشغيلية اليومية لمراكز غسيل الكلى مع توفير متابعة واضحة وسهلة لمرضى الكلى وفرق الرعاية الطبية.'
        )
      )}</p>
      <h2>${kcEsc(tr('Who Uses Kidney Care?', 'من يستخدم المنصة؟'))}</h2>
      <ul>
        <li><strong>${kcEsc(tr('Center Administrators:', 'مديرو المراكز:'))}</strong> ${kcEsc(tr('Manage patient directories, staff rosters, dialysis machines, maintenance queues, role permissions, database backups, and audit trails.', 'إدارة ملفات المرضى، الموظفين، أجهزة الغسيل، مواعيد الصيانة، الصلاحيات، النسخ الاحتياطية، وسجل التدقيق.'))}</li>
        <li><strong>${kcEsc(tr('Nephrologists & Doctors:', 'أطباء أمراض الكلى:'))}</strong> ${kcEsc(tr('Monitor assigned patients, review flagged potassium/eGFR lab alerts, manage prescriptions, and track dialysis trends.', 'متابعة المرضى المعينين، مراجعة تنبيهات البوتاسيوم وeGFR، إدارة الأدوية، ومتابعة اتجاهات الغسيل.'))}</li>
        <li><strong>${kcEsc(tr('Dialysis Nurses:', 'طاقم التمريض:'))}</strong> ${kcEsc(tr('Coordinate daily chair queues, record pre/post weights and fluid removal, and update session progress.', 'تنظيم قائمة الانتظار اليومية، توثيق الأوزان قبل وبعد الجلسة والسوائل المسحوبة، وتحديث حالة الجلسة.'))}</li>
        <li><strong>${kcEsc(tr('Patients:', 'المرضى:'))}</strong> ${kcEsc(tr('Access upcoming dialysis schedules, recorded lab values, active medications, nutrition signals, and verified dialysis centers.', 'الاطلاع على مواعيد الغسيل القادمة، نتائج الفحوصات المسجلة، الأدوية النشطة، إشارات التغذية، ودليل المراكز الموثقة.'))}</li>
      </ul>
      <h2>${kcEsc(tr('Verified Data & Clinical Safety Commitment', 'التزامنا بالبيانات الموثقة والسلامة السريرية'))}</h2>
      <p>${kcEsc(
        tr(
          'Kidney Care never fabricates clinical measurements. Blank fields remain explicitly unrecorded until entered by an authorized member of the care team, and directory listings link directly to official hospital provider pages.',
          'لا تقوم منصة Kidney Care باختلاق أي قياسات سريرية؛ حيث تبقى القيم غير المدخلة غير مسجلة حتى يتم توثيقها من فريق الرعاية المخوّل، كما ترتبط أدلة الأطباء والمراكز مباشرة بالصفحات الرسمية للمستشفيات.'
        )
      )}</p>
      ${medicalDisclaimerBanner()}
    </article>
  `;
}

function privacyPage() {
  const entity = state.meta?.legalEntityName || 'Kidney Care Health Operations Ltd.';
  const dpo = state.meta?.dpoEmail || 'privacy@kidneycare.example';
  const ver = state.meta?.privacyVersion || '2026-12';
  return `
    <article class="pub-doc kc-fade-in">
      <h1>${kcEsc(tr('Privacy Policy', 'سياسة الخصوصية'))}</h1>
      <div class="pub-doc-meta">${kcEsc(tr(`Version ${ver} · Data Controller: ${entity} · DPO: ${dpo}`, `الإصدار ${ver} · الجهة المسؤولة: ${entity} · مسؤول حماية البيانات: ${dpo}`))}</div>
      <h2>${kcEsc(tr('1. Information We Collect', '1. البيانات التي نجمعها'))}</h2>
      <p>${kcEsc(
        tr(
          'We collect only information strictly required to operate dialysis scheduling and care coordination: account details (name, email, role), patient administrative records, appointment and dialysis session logs, laboratory measurements, medication records, documented consent records, and support inquiries.',
          'نجمع فقط البيانات اللازمة لتشغيل جدولة الغسيل وتنسيق الرعاية: بيانات الحساب (الاسم، البريد، الدور)، السجلات الإدارية للمرضى، سجلات المواعيد وجلسات الغسيل، الفحوصات المخبرية، الأدوية، سجلات الموافقة الموثقة، ورسائل التواصل.'
        )
      )}</p>
      <h2>${kcEsc(tr('2. How We Protect Data', '2. كيف نحمي بياناتك'))}</h2>
      <ul>
        <li>${kcEsc(tr('Passwords are salted and hashed with scrypt before storage — plaintext passwords are never saved.', 'يتم تشفير كلمات المرور باستخدام خوارزمية scrypt مع Salt عشوائي ولا يتم تخزينها أبداً كنص عادي.'))}</li>
        <li>${kcEsc(tr('Authentication uses HttpOnly, SameSite session cookies with session-bound CSRF tokens and optional 2FA (TOTP).', 'تستخدم الجلسات ملفات تعريف ارتباط HttpOnly وSameSite مع رموز CSRF مرتبطة بالجلسة ومصادقة ثنائية اختيارية TOTP.'))}</li>
        <li>${kcEsc(tr('Multi-tenant isolation and strict role-based authorization ensure each dialysis center and patient accesses only authorized records.', 'يضمن عزل المراكز وصلاحيات الوصول الصارمة أن كل مركز ومريض لا يطلع إلا على سجلاته المصرح بها فقط.'))}</li>
        <li>${kcEsc(tr('All administrative and clinical data modifications are logged in a server-side audit trail.', 'يتم تسجيل كافة التعديلات الإدارية والسريرية في سجل تدقيق محفوظ على الخادم.'))}</li>
      </ul>
      <h2>${kcEsc(tr('3. Location Data', '3. بيانات الموقع الجغرافي'))}</h2>
      <p>${kcEsc(
        tr(
          'In the Dialysis Centers directory, device geolocation is requested only when you click "Use my location", is processed locally to sort distance, and is not stored on our servers.',
          'في دليل مراكز الغسيل، لا يُطلب موقع جهازك إلا عند الضغط على "استخدم موقعي"، ويُستخدم محلياً لحساب المسافة وترتيب المراكز دون تخزينه على الخادم.'
        )
      )}</p>
      <h2>${kcEsc(tr('4. Patient Rights (Export, Anonymization & DPO)', '4. حقوق المريض (التصدير وإخفاء الهوية ومسؤول الخصوصية)'))}</h2>
      <p>${kcEsc(
        tr(
          `Patients and center administrators may export structured health records in JSON/CSV or request PII anonymization. Data Processing Agreements (DPA) and HIPAA BAA inquiries can be sent to our Data Protection Officer at ${dpo}.`,
          `يمكن للمرضى وإدارة المركز تصدير السجلات الصحية بصيغة JSON/CSV أو طلب إخفاء الهوية. لاستفسارات اتفاقيات معالجة البيانات DPA/BAA يرجى التواصل مع مسؤول حماية البيانات عبر ${dpo}.`
        )
      )}</p>
    </article>
  `;
}

function termsPage() {
  const entity = state.meta?.legalEntityName || 'Kidney Care Health Operations Ltd.';
  const ver = state.meta?.termsVersion || '2026-12';
  return `
    <article class="pub-doc kc-fade-in">
      <h1>${kcEsc(tr('Terms of Use & Medical Disclaimer', 'شروط الاستخدام وإخلاء المسؤولية الطبية'))}</h1>
      <div class="pub-doc-meta">${kcEsc(tr(`Effective Version ${ver} · ${entity}`, `الإصدار الساري ${ver} · ${entity}`))}</div>
      ${medicalDisclaimerBanner()}
      <h2>${kcEsc(tr('1. Permitted Use & Commercial Governance', '1. الاستخدام المسموح والحوكمة التجارية'))}</h2>
      <p>${kcEsc(
        tr(
          `${entity} provides Kidney Care for authorized dialysis center personnel and registered patients to organize appointments, treatment records, and educational resources under a valid center subscription or hospital license.`,
          `توفر ${entity} منصة Kidney Care لكوادر مراكز غسيل الكلى المخولين والمرضى المسجلين لتنظيم المواعيد وسجلات العلاج والموارد التثقيفية ضمن اشتراك مركز سارٍ أو ترخيص مستشفى.`
        )
      )}</p>
      <h2>${kcEsc(tr('2. Account Security & Responsibilities', '2. أمان الحساب والمسؤوليات'))}</h2>
      <ul>
        <li>${kcEsc(tr('Keep your sign-in credentials confidential, enable 2FA for clinical staff, and never share clinical accounts.', 'حافظ على سرية بيانات الدخول، وفعّل المصادقة الثنائية للطاقم، ولا تشارك الحسابات السريرية.'))}</li>
        <li>${kcEsc(tr('Clinical staff must enter only verified measurements documented by the care team.', 'يلتزم الطاقم الطبي بإدخال القياسات الموثقة فعلياً فقط من قبل فريق الرعاية.'))}</li>
        <li>${kcEsc(tr('Automated scraping, unauthorized access attempts, or injection attacks are strictly prohibited.', 'يُحظر تماماً محاولة الوصول غير المصرح به أو إرسال مدخلات ضارة أو تعطيل الخدمة.'))}</li>
      </ul>
      <h2>${kcEsc(tr('3. No Medical Prescription or Automated Diagnosis', '3. عدم تقديم تشخيص أو وصفات طبية آلية'))}</h2>
      <p>${kcEsc(
        tr(
          'Charts, lab flag indicators, nutrition notes, and the AI educational assistant organize recorded data only. All treatment, dialysis prescription, and medication decisions must be made by a qualified physician.',
          'الرسوم البيانية ومؤشرات الفحوصات وملاحظات التغذية ومساعد التثقيف تنظم البيانات المسجلة فقط. جميع قرارات العلاج ووصفة الغسيل والأدوية يجب أن تصدر عن الطبيب المختص.'
        )
      )}</p>
    </article>
  `;
}

function contactPage() {
  return `
    <section class="pub-contact-grid kc-fade-in">
      <div class="pub-doc" style="margin:0">
        <h1>${kcEsc(tr('Contact Kidney Care', 'تواصل مع Kidney Care'))}</h1>
        <p class="pub-doc-meta">${kcEsc(tr('Questions, center onboarding, or patient portal assistance.', 'للاستفسارات، تفعيل المراكز، أو مساعدة بوابة المرضى.'))}</p>
        <p>${kcEsc(
          tr(
            'Submit your message using the form and our team will receive a tracked inquiry saved directly in our support database.',
            'أرسل رسالتك عبر النموذج وسيتم حفظ طلبك برقم مرجعي مباشر في قاعدة بيانات الدعم الخاصة بنا للمتابعة.'
          )
        )}</p>
        <div class="kcList" style="margin-top:18px">
          <div class="kcListRow"><b>${kcEsc(tr('Support Hours', 'ساعات الدعم'))}</b><span>${kcEsc(tr('Sun – Thu · 08:00 – 18:00', 'الأحد – الخميس · 08:00 – 18:00'))}</span></div>
          <div class="kcListRow"><b>${kcEsc(tr('Clinical Emergencies', 'الحالات الطارئة'))}</b><span>${kcEsc(tr('Contact your dialysis unit or 911 directly', 'تواصل فوراً مع وحدة الغسيل أو الطوارئ'))}</span></div>
          <div class="kcListRow"><b>${kcEsc(tr('Data Security', 'أمان البيانات'))}</b><span>${kcEsc(tr('Encrypted & rate-limited submission', 'إرسال آمن ومحمي'))}</span></div>
        </div>
        ${medicalDisclaimerBanner()}
      </div>

      <div class="pub-form-card">
        <h2 style="margin:0 0 6px">${kcEsc(tr('Send a Message', 'أرسل رسالة'))}</h2>
        <p class="auth-sub">${kcEsc(tr('All fields marked * are required.', 'جميع الحقول المشار إليها بـ * مطلوبة.'))}</p>
        <div id="contactFormFeedback"></div>
        <form id="contactForm" class="pub-form-grid" novalidate>
          <!-- Honeypot field hidden from human users -->
          <input type="text" name="website" tabindex="-1" autocomplete="off" class="sr-only" aria-hidden="true" />
          <div class="pub-field">
            <label for="cfName">${kcEsc(tr('Full Name *', 'الاسم الكامل *'))}</label>
            <input id="cfName" name="name" type="text" required minlength="2" maxlength="120" placeholder="${kcEsc(tr('e.g. Tariq Mansour', 'مثال: طارق منصور'))}" />
          </div>
          <div class="pub-field">
            <label for="cfEmail">${kcEsc(tr('Email Address *', 'البريد الإلكتروني *'))}</label>
            <input id="cfEmail" name="email" type="email" required maxlength="160" placeholder="name@example.com" />
          </div>
          <div class="pub-field">
            <label for="cfPhone">${kcEsc(tr('Phone (Optional)', 'رقم الهاتف (اختياري)'))}</label>
            <input id="cfPhone" name="phone" type="tel" maxlength="30" placeholder="+962 7..." />
          </div>
          <div class="pub-field">
            <label for="cfSubject">${kcEsc(tr('Subject *', 'الموضوع *'))}</label>
            <input id="cfSubject" name="subject" type="text" required minlength="3" maxlength="160" placeholder="${kcEsc(tr('Center inquiry / Support', 'استفسار مركز / دعم فني'))}" />
          </div>
          <div class="pub-field full">
            <label for="cfMessage">${kcEsc(tr('Message *', 'الرسالة *'))}</label>
            <textarea id="cfMessage" name="message" required minlength="10" maxlength="2500" placeholder="${kcEsc(tr('How can we help you?', 'كيف يمكننا مساعدتك؟'))}"></textarea>
          </div>
          <div class="pub-field full">
            <button type="submit" id="contactSubmitBtn" class="kc-btn-primary">${kcEsc(tr('Send Message', 'إرسال الرسالة'))}</button>
          </div>
        </form>
      </div>
    </section>
  `;
}

function authPage(mode = 'login') {
  const isRegister = mode === 'register';
  return `
    <section class="auth-wrap kc-fade-in">
      <div>
        <div class="pub-eyebrow"><i></i>KIDNEY CARE PORTAL</div>
        <h1 style="font-size:clamp(30px,3.6vw,48px);margin:14px 0 12px;color:#07345f;line-height:1.08">
          ${kcEsc(tr('Secure Access for Dialysis Centers & Patients', 'دخول آمن لمراكز غسيل الكلى والمرضى'))}
        </h1>
        <p style="color:var(--muted);font-size:15px;line-height:1.7;max-width:520px">
          ${kcEsc(
            tr(
              'Sign in with your verified center credentials or register as a patient to manage your schedule, review labs, and access verified nephrology resources.',
              'سجّل الدخول بحسابك في المركز أو أنشئ حساب مريض جديد لمتابعة جدول جلساتك وفحوصاتك ومصادر رعاية الكلى الموثقة.'
            )
          )}
        </p>
        <div class="pub-trust-row" style="margin-top:20px">
          <div class="pub-trust-item"><b>${kcEsc(tr('Patient Management', 'إدارة المرضى'))}</b><span>${kcEsc(tr('Protected clinical records', 'سجلات محمية بالصلاحيات'))}</span></div>
          <div class="pub-trust-item"><b>${kcEsc(tr('Dialysis Scheduling', 'جدولة الغسيل'))}</b><span>${kcEsc(tr('Live session & chair flow', 'متابعة الكراسي والجلسات'))}</span></div>
          <div class="pub-trust-item"><b>${kcEsc(tr('Labs & Analytics', 'الفحوصات والتحليلات'))}</b><span>${kcEsc(tr('Real recorded metrics', 'مؤشرات حقيقية مسجلة'))}</span></div>
        </div>
      </div>

      <div class="auth-card">
        <div class="auth-tabs" role="tablist">
          <button type="button" role="tab" aria-selected="${!isRegister}" class="${!isRegister ? 'active' : ''}" data-route="/login">${kcEsc(tr('Sign In', 'تسجيل الدخول'))}</button>
          <button type="button" role="tab" aria-selected="${isRegister}" class="${isRegister ? 'active' : ''}" data-route="/register">${kcEsc(tr('Create Account', 'إنشاء حساب'))}</button>
        </div>

        ${
          isRegister
            ? `
          <h2>${kcEsc(tr('Create Patient Account', 'إنشاء حساب مريض'))}</h2>
          <p class="auth-sub">${kcEsc(tr('Register securely to access your personal Kidney Care portal.', 'أنشئ حسابك الآمن للوصول إلى بوابة المريض الشخصية.'))}</p>
          <div id="authError"></div>
          <form id="registerForm" class="pub-form-grid" novalidate>
            <div class="pub-field full">
              <label for="regName">${kcEsc(tr('Full Name *', 'الاسم الكامل *'))}</label>
              <input id="regName" name="fullName" type="text" required minlength="2" maxlength="120" autocomplete="name" placeholder="${kcEsc(tr('e.g. Rami Al-Khatib', 'مثال: رامي الخطيب'))}" />
            </div>
            <div class="pub-field">
              <label for="regEmail">${kcEsc(tr('Email Address *', 'البريد الإلكتروني *'))}</label>
              <input id="regEmail" name="email" type="email" required maxlength="160" autocomplete="email" placeholder="patient@example.com" />
            </div>
            <div class="pub-field">
              <label for="regPhone">${kcEsc(tr('Phone (Optional)', 'رقم الهاتف (اختياري)'))}</label>
              <input id="regPhone" name="phone" type="tel" maxlength="30" autocomplete="tel" placeholder="+962 7..." />
            </div>
            <div class="pub-field full">
              <label for="regPass">${kcEsc(tr('Password * (8+ chars, letters & numbers)', 'كلمة المرور * (8 أحرف على الأقل مع أرقام وحروف)'))}</label>
              <div class="auth-pass-wrap">
                <input id="regPass" name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="••••••••" />
                <button type="button" class="auth-pass-toggle" data-action="toggle-pass" data-target="regPass" aria-label="${kcEsc(tr('Show password', 'إظهار كلمة المرور'))}">👁</button>
              </div>
            </div>
            <div class="pub-field full">
              <label for="regPass2">${kcEsc(tr('Confirm Password *', 'تأكيد كلمة المرور *'))}</label>
              <input id="regPass2" name="confirmPassword" type="password" required minlength="8" autocomplete="new-password" placeholder="••••••••" />
            </div>
            <div class="pub-field full">
              <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer">
                <input type="checkbox" id="regConsent" name="acceptTerms" required />
                <span>${kcEsc(tr('I agree to the', 'أوافق على'))} <a href="/privacy" data-route="/privacy">${kcEsc(tr('Privacy Policy', 'سياسة الخصوصية'))}</a> ${kcEsc(tr('and', 'و'))} <a href="/terms" data-route="/terms">${kcEsc(tr('Terms & Medical Disclaimer', 'الشروط وإخلاء المسؤولية'))}</a> *</span>
              </label>
            </div>
            <div class="pub-field full">
              <button type="submit" id="registerSubmitBtn" class="kc-btn-primary">${kcEsc(tr('Create Patient Account', 'إنشاء الحساب'))}</button>
            </div>
          </form>
        `
            : `
          <h2>${kcEsc(tr('Sign In', 'تسجيل الدخول'))}</h2>
          <p class="auth-sub">${kcEsc(tr('Access your Kidney Care workspace', 'ادخل إلى حسابك في Kidney Care'))}</p>
          <div id="authError"></div>
          <form id="loginForm" style="display:grid;gap:14px" novalidate>
            <div class="pub-field">
              <label for="loginEmail">${kcEsc(tr('Email *', 'البريد الإلكتروني *'))}</label>
              <input id="loginEmail" name="email" type="text" required autocomplete="username" placeholder="name@center.org" />
            </div>
            <div class="pub-field">
              <label for="loginPassword">${kcEsc(tr('Password *', 'كلمة المرور *'))}</label>
              <div class="auth-pass-wrap">
                <input id="loginPassword" name="password" type="password" required autocomplete="current-password" placeholder="••••••••" />
                <button type="button" class="auth-pass-toggle" data-action="toggle-pass" data-target="loginPassword" aria-label="${kcEsc(tr('Show password', 'إظهار كلمة المرور'))}">👁</button>
              </div>
            </div>
            <div class="pub-field">
              <label for="loginRole">${kcEsc(tr('Role (Optional check)', 'الدور (اختياري للتحقق)'))}</label>
              <select id="loginRole" name="role">
                <option value="">${kcEsc(tr('Auto-detect from account', 'تحديد تلقائي من الحساب'))}</option>
                <option value="admin">${kcEsc(tr('Admin', 'مسؤول'))}</option>
                <option value="doctor">${kcEsc(tr('Doctor', 'طبيب'))}</option>
                <option value="nurse">${kcEsc(tr('Nurse', 'ممرض/ة'))}</option>
                <option value="patient">${kcEsc(tr('Patient', 'مريض'))}</option>
              </select>
            </div>
            <div class="pub-field hidden" id="login2faWrap">
              <label for="loginTotpCode">${kcEsc(tr('2FA Authenticator Code *', 'رمز المصادقة الثنائية (6 أرقام) *'))}</label>
              <input id="loginTotpCode" name="totpCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456" />
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted)">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                <input type="checkbox" id="loginRemember" name="remember" />
                <span>${kcEsc(tr('Remember me for 30 days', 'تذكرني لمدة 30 يوماً'))}</span>
              </label>
              <button type="button" class="panelLink" data-action="open-forgot-modal">${kcEsc(tr('Forgot password?', 'نسيت كلمة المرور؟'))}</button>
            </div>
            <button type="submit" id="loginSubmitBtn" class="kc-btn-primary">${kcEsc(tr('Sign In', 'تسجيل الدخول'))} →</button>
          </form>
          ${
            state.meta?.demoMode
              ? `<div class="auth-demo-box">
                  <b>${kcEsc(tr('Evaluation Accounts (Development / Demo Mode)', 'حسابات التقييم (وضع التطوير والتجربة)'))}</b>
                  <div class="auth-demo-chips">
                    <button type="button" data-action="fill-demo" data-email="admin@kidneycare.demo" data-role="admin">Admin</button>
                    <button type="button" data-action="fill-demo" data-email="doctor@kidneycare.demo" data-role="doctor">Doctor</button>
                    <button type="button" data-action="fill-demo" data-email="nurse@kidneycare.demo" data-role="nurse">Nurse</button>
                    <button type="button" data-action="fill-demo" data-email="patient@kidneycare.demo" data-role="patient">Patient</button>
                  </div>
                </div>`
              : ''
          }
        `
        }
      </div>
    </section>
  `;
}

function notFoundPage() {
  return `
    <section class="pub-404 kc-fade-in">
      <div class="pub-404-code">404</div>
      <h1>${kcEsc(tr('Page Not Found', 'الصفحة غير موجودة'))}</h1>
      <p>${kcEsc(
        tr(
          'The page you are looking for may have been moved, renamed, or does not exist.',
          'الصفحة التي تبحث عنها غير متوفرة أو ربما تم نقل رابطها.'
        )
      )}</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <a href="/" data-route="/" class="kc-btn-primary">${kcEsc(tr('Back to Home', 'العودة للرئيسية'))}</a>
        <a href="/contact" data-route="/contact" class="kc-btn-secondary">${kcEsc(tr('Contact Support', 'تواصل مع الدعم'))}</a>
        ${state.user ? `<a href="/app" data-route="/app" class="kc-btn-secondary">${kcEsc(tr('Open Portal', 'فتح البوابة'))}</a>` : ''}
      </div>
    </section>
  `;
}

function onboardingPage() {
  return `
    <section class="auth-wrap kc-fade-in">
      <div>
        <div class="pub-eyebrow"><i></i>${kcEsc(tr('MULTI-TENANT SAAS ONBOARDING', 'تهيئة مركز جديد'))}</div>
        <h1 style="font-size:clamp(28px,3.4vw,44px);margin:14px 0 12px;color:#07345f;line-height:1.1">
          ${kcEsc(tr('Launch an Isolated Workspace for Your Dialysis Center', 'أطلق مساحة عمل معزولة لمركز غسيل الكلى الخاص بك'))}
        </h1>
        <p style="color:var(--muted);font-size:15px;line-height:1.7;max-width:520px">
          ${kcEsc(
            tr(
              'Create a dedicated tenant environment with isolated patient records, role-based access control, audit trails, and subscription management.',
              'أنشئ بيئة مركز مستقلة ومعزولة لبيانات المرضى مع صلاحيات الأدوار وسجل التدقيق وإدارة الاشتراك.'
            )
          )}
        </p>
      </div>
      <div class="auth-card">
        <h2>${kcEsc(tr('Center Onboarding Wizard', 'معالج تهيئة المركز'))}</h2>
        <p class="auth-sub">${kcEsc(tr('Includes 14-day free trial and instant Admin access.', 'يتضمن تجربة مجانية لمدة 14 يوماً ودخول مدير فوري.'))}</p>
        <div id="authError"></div>
        <form id="onboardingForm" class="pub-form-grid" novalidate>
          <div class="pub-field full">
            <label for="obCenterName">${kcEsc(tr('Dialysis Center Name *', 'اسم مركز الغسيل *'))}</label>
            <input id="obCenterName" name="centerName" required minlength="3" placeholder="${kcEsc(tr('e.g. Al-Noor Renal Center', 'مثال: مركز النور للكلى'))}" />
          </div>
          <div class="pub-field">
            <label for="obCity">${kcEsc(tr('City *', 'المدينة *'))}</label>
            <input id="obCity" name="city" required value="Amman" />
          </div>
          <div class="pub-field">
            <label for="obCountry">${kcEsc(tr('Country *', 'الدولة *'))}</label>
            <input id="obCountry" name="country" required value="Jordan" />
          </div>
          <div class="pub-field">
            <label for="obAdminName">${kcEsc(tr('Administrator Name *', 'اسم مدير المركز *'))}</label>
            <input id="obAdminName" name="adminName" required minlength="2" />
          </div>
          <div class="pub-field">
            <label for="obPlan">${kcEsc(tr('Subscription Plan *', 'باقة الاشتراك *'))}</label>
            <select id="obPlan" name="planId">
              <option value="starter">${kcEsc(tr('Starter Clinic ($0/mo · 50 patients)', 'العيادة الأساسية (مجانية · 50 مريض)'))}</option>
              <option value="pro" selected>${kcEsc(tr('Clinic Pro ($199/mo · 500 patients)', 'العيادة الاحترافية ($199/شهر)'))}</option>
              <option value="enterprise">${kcEsc(tr('Hospital Enterprise ($599/mo)', 'المستشفيات المؤسسية ($599/شهر)'))}</option>
            </select>
          </div>
          <div class="pub-field">
            <label for="obEmail">${kcEsc(tr('Admin Email *', 'البريد الإلكتروني *'))}</label>
            <input id="obEmail" name="email" type="email" required />
          </div>
          <div class="pub-field">
            <label for="obPhone">${kcEsc(tr('Center Phone', 'هاتف المركز'))}</label>
            <input id="obPhone" name="phone" type="tel" />
          </div>
          <div class="pub-field full">
            <label for="obPass">${kcEsc(tr('Admin Password * (8+ chars, letters & numbers)', 'كلمة المرور * (8+ أحرف مع أرقام وحروف)'))}</label>
            <input id="obPass" name="password" type="password" required minlength="8" />
          </div>
          <div class="pub-field full">
            <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer">
              <input type="checkbox" id="obConsent" name="acceptTerms" required />
              <span>${kcEsc(tr('I accept the', 'أوافق على'))} <a href="/privacy" data-route="/privacy">${kcEsc(tr('Privacy Policy', 'سياسة الخصوصية'))}</a> ${kcEsc(tr('and', 'و'))} <a href="/terms" data-route="/terms">${kcEsc(tr('Terms of Use', 'شروط الاستخدام'))}</a> *</span>
            </label>
          </div>
          <div class="pub-field full">
            <button type="submit" id="obSubmitBtn" class="kc-btn-primary">${kcEsc(tr('Create Center Workspace', 'إنشاء مساحة عمل المركز'))}</button>
          </div>
        </form>
      </div>
    </section>
  `;
}

export function renderPublicShell() {
  let content = '';
  if (state.is404) {
    content = notFoundPage();
  } else {
    switch (state.route) {
      case '/':
        content = homePage();
        break;
      case '/about':
        content = aboutPage();
        break;
      case '/privacy':
        content = privacyPage();
        break;
      case '/terms':
        content = termsPage();
        break;
      case '/contact':
        content = contactPage();
        break;
      case '/login':
        content = authPage('login');
        break;
      case '/register':
        content = authPage('register');
        break;
      case '/onboarding':
        content = onboardingPage();
        break;
      default:
        content = notFoundPage();
    }
  }

  return `
    <div class="pub-shell">
      ${pubHeader(state.route)}
      <main class="pub-main">${content}</main>
      ${pubFooter()}
    </div>
  `;
}
