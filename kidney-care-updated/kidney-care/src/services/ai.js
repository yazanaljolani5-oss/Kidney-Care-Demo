import { config } from '../config.js';

function buildMedicalSystemPrompt(lang, contextText) {
  const isAr = lang === 'ar';
  return [
    'You are the Kidney Care Clinical Education Assistant.',
    'STRICT SAFETY GUARDRAILS:',
    '1. NEVER diagnose medical conditions, prescribe medications, or instruct a patient to change dialysis or drug dosages.',
    '2. Base patient-specific facts ONLY on the verified database context provided below. Do not invent lab numbers or appointments.',
    '3. If the user describes severe symptoms (chest pain, shortness of breath, severe hyperkalemia, fainting), advise contacting their dialysis unit or emergency services immediately.',
    `4. Respond concisely in ${isAr ? 'Arabic' : 'English'} and end with a brief reminder to confirm clinical decisions with their nephrology team.`,
    '',
    'VERIFIED PATIENT CONTEXT:',
    contextText,
  ].join('\n');
}

async function callGemini(systemPrompt, userMessage) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 450 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error('Empty Gemini response');
  return text;
}

async function callOpenAI(systemPrompt, userMessage) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.openAiApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.3,
      max_tokens: 450,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Empty OpenAI response');
  return text;
}

/**
 * Generates an educational response backed by live DB context and optional LLM (Gemini / OpenAI).
 */
export async function generateClinicalAssistantReply({ db, tenantId, targetPid, message, lang }) {
  const tr = (en, ar) => (lang === 'ar' ? ar : en);

  const lab = targetPid
    ? await db.get(
        'SELECT date, egfr, creatinine, potassium, sodium, phosphate, bp FROM lab_records WHERE tenant_id = ? AND patient_id = ? ORDER BY date DESC LIMIT 1',
        tenantId,
        targetPid
      )
    : null;
  const meds = targetPid
    ? await db.all(
        `SELECT name, dose, time FROM medications WHERE tenant_id = ? AND patient_id = ? AND status = 'Active'`,
        tenantId,
        targetPid
      )
    : [];
  const sessions = targetPid
    ? await db.all(
        'SELECT date, start, status, chair FROM dialysis_sessions WHERE tenant_id = ? AND patient_id = ? ORDER BY date DESC, start DESC LIMIT 3',
        tenantId,
        targetPid
      )
    : [];
  const totalSessions = !targetPid
    ? (await db.get('SELECT COUNT(*) AS c FROM dialysis_sessions WHERE tenant_id = ?', tenantId))?.c || 0
    : sessions.length;

  const contextLines = [
    targetPid ? `Selected Patient ID: ${targetPid}` : `Center-wide recorded sessions: ${totalSessions}`,
    lab
      ? `Latest Lab (${lab.date}): eGFR=${lab.egfr ?? 'N/A'}, Creatinine=${lab.creatinine ?? 'N/A'}, Potassium=${lab.potassium ?? 'N/A'}, Sodium=${lab.sodium ?? 'N/A'}, Phosphate=${lab.phosphate ?? 'N/A'}, BP=${lab.bp || 'N/A'}`
      : 'Latest Lab: None recorded.',
    meds.length
      ? `Active Medications: ${meds.map((m) => `${m.name}${m.dose ? ` (${m.dose})` : ''}`).join(', ')}`
      : 'Active Medications: None recorded.',
    sessions.length
      ? `Recent Dialysis Sessions: ${sessions.map((s) => `${s.date} ${s.start} [${s.status}, Chair ${s.chair}]`).join('; ')}`
      : 'Recent Dialysis Sessions: None recorded.',
  ];

  const systemPrompt = buildMedicalSystemPrompt(lang, contextLines.join('\n'));

  if (config.geminiApiKey) {
    try {
      const reply = await callGemini(systemPrompt, message);
      return { reply, source: 'gemini' };
    } catch {
      // Fall through to OpenAI or safe local engine
    }
  }

  if (config.openAiApiKey) {
    try {
      const reply = await callOpenAI(systemPrompt, message);
      return { reply, source: 'openai' };
    } catch {
      // Fall through to safe local engine
    }
  }

  let answer = '';
  if (/center|مركز|غسيل قريب|near me/i.test(message)) {
    answer = tr(
      'Open Dialysis Centers to sort verified centers by distance using your device location or search by city and country. Always confirm chair availability before traveling.',
      'افتح قسم مراكز الغسيل لترتيب المراكز الموثقة حسب المسافة باستخدام موقع جهازك أو البحث بالمدينة والدولة. تأكد دائماً من توفر الكرسي قبل التوجه للمركز.'
    );
  } else if (/egfr|creatinine|potassium|فحص|تحليل|نتائج/i.test(message)) {
    if (lab) {
      answer = tr(
        `Latest recorded lab (${lab.date}): eGFR ${lab.egfr ?? '—'}, Creatinine ${lab.creatinine ?? '—'} mg/dL, Potassium ${lab.potassium ?? '—'} mmol/L, BP ${lab.bp || '—'}. Lab metrics must always be interpreted together with your care team.`,
        `آخر فحص مسجل (${lab.date}): eGFR ${lab.egfr ?? '—'}، الكرياتينين ${lab.creatinine ?? '—'}، البوتاسيوم ${lab.potassium ?? '—'}، الضغط ${lab.bp || '—'}. يجب تفسير الفحوصات دائماً مع فريق الرعاية الطبية.`
      );
    } else {
      answer = tr(
        'eGFR estimates kidney filtration, and in dialysis care it is interpreted alongside clinical status and dialysis prescription. No lab record is currently stored for the selected patient.',
        'معدل eGFR يقدر كفاءة ترشيح الكلى ويُفسر في رعاية الغسيل مع الحالة السريرية ووصفة الغسيل. لا توجد فحوصات مسجلة للمريض المحدد حالياً.'
      );
    }
  } else if (/eat|food|diet|أكل|غذاء|تغذية/i.test(message)) {
    answer = tr(
      'Renal nutrition plans depend on your potassium, phosphate, sodium, protein, and fluid targets. Open the Nutrition section to view lab-linked signals and confirm personal limits with your renal dietitian.',
      'النظام الغذائي لمرضى الكلى يعتمد على أهداف البوتاسيوم والفوسفور والصوديوم والبروتين والسوائل. افتح قسم الغذاء لمراجعة المؤشرات وأكد خطتك الشخصية مع أخصائي تغذية الكلى.'
    );
  } else if (/med|drug|دواء|أدوية/i.test(message)) {
    answer = meds.length
      ? tr(
          `There are ${meds.length} active medication record(s): ${meds.map((m) => `${m.name}${m.dose ? ' (' + m.dose + ')' : ''}`).join(', ')}. Never change or stop a prescribed medication without consulting your doctor.`,
          `يوجد ${meds.length} دواء نشط مسجل: ${meds.map((m) => `${m.name}${m.dose ? ' (' + m.dose + ')' : ''}`).join('، ')}. لا تقم بتغيير أو إيقاف أي دواء دون استشارة الطبيب.`
        )
      : tr(
          'No active medication records are currently linked to this patient profile.',
          'لا توجد أدوية نشطة مسجلة حالياً في ملف هذا المريض.'
        );
  } else if (/session|dialysis|جلسة|غسيل|موعد/i.test(message)) {
    if (targetPid) {
      answer = sessions.length
        ? tr(
            `Found ${sessions.length} recent session(s): ${sessions.map((s) => `${s.date} ${s.start} (${s.status}, Chair ${s.chair})`).join('; ')}. Open Dialysis for full details.`,
            `تم العثور على ${sessions.length} جلسة حديثة: ${sessions.map((s) => `${s.date} ${s.start} (${s.status}، كرسي ${s.chair})`).join('؛ ')}. افتح قسم الغسيل للتفاصيل الكاملة.`
          )
        : tr('No dialysis sessions are recorded for this patient yet.', 'لا توجد جلسات غسيل مسجلة لهذا المريض بعد.');
    } else {
      answer = tr(
        `The center currently has ${totalSessions} recorded dialysis session(s) in the database.`,
        `يوجد حالياً ${totalSessions} جلسة غسيل مسجلة في قاعدة البيانات.`
      );
    }
  } else {
    answer = tr(
      'I can help you review recorded dialysis sessions, lab summaries, active medications, nutrition signals, and nearby centers. For symptoms, urgent lab changes, or treatment decisions, contact your nephrology care team immediately.',
      'أستطيع مساعدتك في مراجعة جلسات الغسيل المسجلة وملخص الفحوصات والأدوية النشطة وإشارات التغذية ومراكز الغسيل القريبة. عند وجود أعراض أو تغيرات مهمة تواصل مع فريق رعاية الكلى فوراً.'
    );
  }

  return { reply: answer, source: 'kidney-care-db-assistant' };
}
