import { kcEsc, kcISODate, kcToast, state, tr } from './core.js';

export function computeReportSnapshot() {
  const today = kcISODate();
  const range = state.reportRange || 'today';
  let start = today;
  if (range === 'week') {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() - 6);
    start = kcISODate(d);
  } else if (range === 'month') {
    start = today.slice(0, 8) + '01';
  }

  const keys = [];
  for (let d = new Date(`${start}T12:00:00`), last = new Date(`${today}T12:00:00`), guard = 0; guard < 62 && d <= last; d.setDate(d.getDate() + 1), guard += 1) {
    keys.push(kcISODate(d));
  }

  const dateFmt = new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-JO' : 'en-US', { month: 'short', day: 'numeric' });
  const labels = keys.map((k) => dateFmt.format(new Date(`${k}T12:00:00`)));
  const sessions = state.data.dialysis || [];
  const labs = state.data.labs || [];
  const inRange = sessions.filter((x) => x.date >= start && x.date <= today);
  const completed = inRange.filter((x) => x.status === 'Completed');
  const activeCount = inRange.filter((x) => x.status === 'In progress').length;
  const cancelledCount = inRange.filter((x) => x.status === 'Cancelled').length;
  const fluidTotal = completed.reduce((a, x) => a + (parseFloat(x.fluidRemoved) || 0), 0);

  // Pre-index completed sessions and eGFR readings by date to avoid O(days * N) repeated scans.
  const completedByDate = new Map();
  for (const s of completed) {
    const entry = completedByDate.get(s.date) || { count: 0, fluid: 0 };
    entry.count += 1;
    entry.fluid += parseFloat(s.fluidRemoved) || 0;
    completedByDate.set(s.date, entry);
  }
  const egfrByDate = new Map();
  for (const l of labs) {
    if (l.date && l.egfr !== '' && l.egfr != null) {
      egfrByDate.set(l.date, parseFloat(l.egfr));
    }
  }

  return {
    today,
    start,
    range,
    labels,
    sessions,
    labs,
    inRange,
    completed,
    activeCount,
    cancelledCount,
    fluidTotal,
    patientsCount: (state.data.patients || []).length,
    completedSeries: keys.map((k) => completedByDate.get(k)?.count || 0),
    fluidSeries: keys.map((k) => completedByDate.get(k)?.fluid || 0),
    egfrSeries: keys.map((k) => (egfrByDate.has(k) ? egfrByDate.get(k) : null)),
  };
}

export function buildReportChartSvg(values, labels, emptyMsg) {
  const nums = values.map((v) => (v === null || v === undefined || v === '' ? null : Number(v)));
  const valid = nums.filter((v) => Number.isFinite(v));
  if (!valid.length) return `<div class="reportChartEmpty">${kcEsc(emptyMsg)}</div>`;
  const w = 620, h = 185, pad = { l: 38, r: 14, t: 18, b: 30 };
  const min = Math.min(...valid), max = Math.max(...valid), span = max - min || 1;
  const x = (i) => pad.l + (i * Math.max(0, w - pad.l - pad.r)) / Math.max(1, nums.length - 1);
  const y = (v) => pad.t + (h - pad.t - pad.b) - ((v - min) / span) * (h - pad.t - pad.b);
  const segments = [];
  let seg = [];
  nums.forEach((v, i) => {
    if (v === null) {
      if (seg.length) { segments.push(seg); seg = []; }
    } else {
      seg.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    }
  });
  if (seg.length) segments.push(seg);
  const lines = segments.map((pts) => `<polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  const circles = nums.map((v, i) => (v === null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3.5" fill="currentColor"></circle>`)).join('');
  const grid = [0, 0.5, 1].map((t) => `<line x1="${pad.l}" y1="${pad.t + t * (h - pad.t - pad.b)}" x2="${w - pad.r}" y2="${pad.t + t * (h - pad.t - pad.b)}" stroke="#e7eef1"/>`).join('');
  const step = Math.max(1, Math.ceil(labels.length / 7));
  const xlabels = labels.map((v, i) => (i % step === 0 || i === labels.length - 1 ? `<text x="${x(i)}" y="${h - 9}" text-anchor="middle" class="chartLabel">${kcEsc(v)}</text>` : '')).join('');
  return `<svg class="realChart" viewBox="0 0 ${w} ${h}">${grid}${lines}${circles}${xlabels}</svg>`;
}

export function buildCleanPrintHtml(snap) {
  const dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  const lang = state.lang === 'ar' ? 'ar' : 'en';
  const rows = snap.inRange.slice(0, 25).map((s) => `
    <tr>
      <td>${kcEsc(s.date || '—')}</td>
      <td>${kcEsc(s.start || '—')}</td>
      <td>${kcEsc(s.patient || '—')}</td>
      <td>${kcEsc(s.chair || '—')}</td>
      <td>${kcEsc(s.fluidRemoved ? `${s.fluidRemoved} L` : '—')}</td>
      <td>${kcEsc(s.status || '—')}</td>
    </tr>`).join('');
  const labRows = snap.labs.slice(0, 10).map((l) => `
    <tr>
      <td>${kcEsc(l.date || '—')}</td>
      <td>${kcEsc(l.patientId || '—')}</td>
      <td>${kcEsc(l.creatinine || '—')}</td>
      <td>${kcEsc(l.egfr || '—')}</td>
      <td>${kcEsc(l.potassium || '—')}</td>
      <td>${kcEsc(l.bp || '—')}</td>
    </tr>`).join('');

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>Kidney Care Report ${kcEsc(snap.start)} - ${kcEsc(snap.today)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 18px; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f2942; background: #fff; font-size: 12px; line-height: 1.45; }
    .no-print { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px dashed #cbdcf0; }
    .no-print button { border: 0; border-radius: 8px; padding: 8px 14px; background: #1677ff; color: #fff; font-weight: 700; cursor: pointer; font-size: 12px; }
    .no-print button.sec { background: #eef5fc; color: #0f2942; }
    @media print { body { padding: 0; } .no-print { display: none !important; } }
    .hdr { border-bottom: 2px solid #1677ff; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .hdr h1 { margin: 0; font-size: 18px; color: #0f2942; }
    .hdr small { color: #5b7288; font-size: 11px; }
    .kpis { width: 100%; border-collapse: separate; border-spacing: 6px; margin: 0 -6px 14px; }
    .kpis td { width: 33.3%; border: 1px solid #d8e5f1; border-radius: 8px; padding: 8px 10px; background: #f8fbff; vertical-align: top; }
    .kpis small { display: block; color: #5b7288; font-size: 10px; }
    .kpis strong { display: block; font-size: 16px; color: #0f2942; margin-top: 2px; }
    h2 { font-size: 13px; margin: 14px 0 6px; color: #0f2942; }
    table.tbl { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    table.tbl th, table.tbl td { border: 1px solid #dce7f2; padding: 6px 8px; text-align: start; font-size: 11px; }
    table.tbl th { background: #f2f7fd; font-weight: 700; }
    .charts { margin-top: 10px; }
    .chartBox { border: 1px solid #dce7f2; border-radius: 8px; padding: 10px; margin-bottom: 10px; break-inside: avoid; page-break-inside: avoid; }
    .chartBox h3 { margin: 0 0 6px; font-size: 12px; }
    .realChart { width: 100%; height: 145px; color: #1677ff; display: block; }
    .chartLabel { font-size: 9px; fill: #6b8196; }
    .reportChartEmpty { padding: 14px; color: #6b8196; text-align: center; border: 1px dashed #d5e3ed; border-radius: 6px; }
  </style>
</head>
<body>
  <div class="no-print">
    <button type="button" onclick="window.print()">${kcEsc(tr('Print Now', 'طباعة الآن'))}</button>
    <button type="button" class="sec" onclick="window.close()">${kcEsc(tr('Close', 'إغلاق'))}</button>
  </div>
  <div class="hdr">
    <div>
      <h1>Kidney Care — ${kcEsc(tr('Operational Clinical Report', 'التقرير التشغيلي السريري'))}</h1>
      <small>${kcEsc(tr('Range', 'الفترة'))}: ${kcEsc(snap.start)} → ${kcEsc(snap.today)}</small>
    </div>
    <small>${kcEsc(tr('Prepared by', 'أعد بواسطة'))}: ${kcEsc(state.user?.name || 'Admin')}</small>
  </div>
  <table class="kpis">
    <tr>
      <td><small>${kcEsc(tr('Patients', 'المرضى'))}</small><strong>${snap.patientsCount}</strong></td>
      <td><small>${kcEsc(tr('Sessions in range', 'الجلسات ضمن الفترة'))}</small><strong>${snap.inRange.length}</strong></td>
      <td><small>${kcEsc(tr('Completed', 'مكتملة'))}</small><strong>${snap.completed.length}</strong></td>
    </tr>
    <tr>
      <td><small>${kcEsc(tr('In progress', 'قيد الجلسة'))}</small><strong>${snap.activeCount}</strong></td>
      <td><small>${kcEsc(tr('Cancelled', 'ملغاة'))}</small><strong>${snap.cancelledCount}</strong></td>
      <td><small>${kcEsc(tr('Fluid removed', 'السوائل المسحوبة'))}</small><strong>${snap.fluidTotal.toFixed(1)} L</strong></td>
    </tr>
  </table>
  <div class="charts">
    <div class="chartBox">
      <h3>${kcEsc(tr('Completed sessions trend', 'اتجاه الجلسات المكتملة'))}</h3>
      ${buildReportChartSvg(snap.completedSeries, snap.labels, tr('No completed sessions.', 'لا توجد جلسات مكتملة.'))}
    </div>
    <div class="chartBox">
      <h3>${kcEsc(tr('Fluid removed (L)', 'السوائل المسحوبة (لتر)'))}</h3>
      ${buildReportChartSvg(snap.fluidSeries, snap.labels, tr('No fluid records.', 'لا توجد قياسات سوائل.'))}
    </div>
  </div>
  <h2>${kcEsc(tr('Dialysis Sessions', 'جلسات الغسيل الكلوي'))}</h2>
  <table class="tbl">
    <thead><tr><th>${kcEsc(tr('Date', 'التاريخ'))}</th><th>${kcEsc(tr('Time', 'الوقت'))}</th><th>${kcEsc(tr('Patient', 'المريض'))}</th><th>${kcEsc(tr('Chair', 'الكرسي'))}</th><th>${kcEsc(tr('Fluid', 'السوائل'))}</th><th>${kcEsc(tr('Status', 'الحالة'))}</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="6">${kcEsc(tr('No sessions in this range.', 'لا توجد جلسات في هذه الفترة.'))}</td></tr>`}</tbody>
  </table>
  <h2>${kcEsc(tr('Recent Laboratory Panels', 'أحدث الفحوصات المخبرية'))}</h2>
  <table class="tbl">
    <thead><tr><th>${kcEsc(tr('Date', 'التاريخ'))}</th><th>${kcEsc(tr('Patient ID', 'رقم المريض'))}</th><th>${kcEsc(tr('Creatinine', 'الكرياتينين'))}</th><th>eGFR</th><th>K+</th><th>BP</th></tr></thead>
    <tbody>${labRows || `<tr><td colspan="6">${kcEsc(tr('No lab panels recorded.', 'لا توجد فحوصات مسجلة.'))}</td></tr>`}</tbody>
  </table>
</body>
</html>`;
}

export function printCleanReportViaIframe(onDone) {
  const existing = document.getElementById('kcPrintFrame');
  if (existing) existing.remove();

  const snap = computeReportSnapshot();
  const html = buildCleanPrintHtml(snap);
  const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));

  // Prefer an isolated standalone Blob print tab so Chrome Print Preview cannot freeze the main app tab.
  const popup = window.open(blobUrl, 'kcPrintReport', 'width=940,height=780');
  if (popup) {
    setTimeout(() => {
      try {
        popup.focus();
        popup.print();
      } catch {}
    }, 200);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    if (typeof onDone === 'function') onDone();
    return;
  }

  // Fallback to a persistent hidden iframe if popups are blocked (never remove mid-preview).
  const iframe = document.createElement('iframe');
  iframe.id = 'kcPrintFrame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) throw new Error('Print frame unavailable');
      win.addEventListener(
        'afterprint',
        () => {
          URL.revokeObjectURL(blobUrl);
          if (typeof onDone === 'function') onDone();
        },
        { once: true }
      );
      win.focus();
      win.print();
    } catch {
      window.print();
    }
    if (typeof onDone === 'function') onDone();
  };

  iframe.src = blobUrl;
  document.body.appendChild(iframe);
}

function buildSinglePagePdfBytes(jpegBytes, imgWidth, imgHeight) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushText = (txt) => {
    const b = enc.encode(txt);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    offset += b.length;
  };

  const offsets = [0];
  pushText('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets[1] = offset;
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = offset;
  pushText('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets[3] = offset;
  pushText('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n');

  offsets[4] = offset;
  pushText(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  pushBytes(jpegBytes);
  pushText('\nendstream\nendobj\n');

  const content = 'q 595 0 0 842 0 0 cm /Im0 Do Q\n';
  offsets[5] = offset;
  pushText(`5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

  const xrefStart = offset;
  pushText('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i += 1) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function downloadDirectReportPdf() {
  const snap = computeReportSnapshot();
  const isAr = state.lang === 'ar';
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    kcToast(tr('Canvas PDF export unavailable.', 'تصدير PDF غير متاح.'), 'error');
    return;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1677ff';
  ctx.fillRect(0, 0, W, 14);

  const margin = 64;
  const alignStart = isAr ? 'right' : 'left';
  const xStart = isAr ? W - margin : margin;
  const xEnd = isAr ? margin : W - margin;

  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.textAlign = alignStart;
  ctx.fillStyle = '#0f2942';
  ctx.font = 'bold 34px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(isAr ? 'Kidney Care — التقرير التشغيلي والسريري' : 'Kidney Care — Operational Clinical Report', xStart, 82);

  ctx.fillStyle = '#5b7288';
  ctx.font = '20px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(`${tr('Range', 'الفترة')}: ${snap.start} → ${snap.today}   |   ${tr('Prepared by', 'المعد')}: ${state.user?.name || 'Admin'}`, xStart, 120);

  ctx.strokeStyle = '#dce7f2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, 144);
  ctx.lineTo(W - margin, 144);
  ctx.stroke();

  const kpis = [
    [tr('Patients', 'المرضى'), String(snap.patientsCount)],
    [tr('Sessions in range', 'الجلسات ضمن الفترة'), String(snap.inRange.length)],
    [tr('Completed', 'مكتملة'), String(snap.completed.length)],
    [tr('In progress', 'قيد الجلسة'), String(snap.activeCount)],
    [tr('Cancelled', 'ملغاة'), String(snap.cancelledCount)],
    [tr('Fluid removed', 'السوائل المسحوبة'), `${snap.fluidTotal.toFixed(1)} L`],
  ];

  const colW = (W - margin * 2 - 40) / 3;
  const boxH = 104;
  kpis.forEach(([label, val], idx) => {
    const row = Math.floor(idx / 3);
    const col = isAr ? 2 - (idx % 3) : idx % 3;
    const bx = margin + col * (colW + 20);
    const by = 172 + row * (boxH + 18);
    ctx.fillStyle = '#f8fbff';
    ctx.strokeStyle = '#d5e4f2';
    ctx.lineWidth = 2;
    ctx.fillRect(bx, by, colW, boxH);
    ctx.strokeRect(bx, by, colW, boxH);

    ctx.textAlign = alignStart;
    ctx.fillStyle = '#667d94';
    ctx.font = '18px "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(label, isAr ? bx + colW - 20 : bx + 20, by + 36);
    ctx.fillStyle = '#0f2942';
    ctx.font = 'bold 32px "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(val, isAr ? bx + colW - 20 : bx + 20, by + 82);
  });

  // Mini Trend Chart Card
  const chartTop = 432;
  const chartH = 260;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d5e4f2';
  ctx.fillRect(margin, chartTop, W - margin * 2, chartH);
  ctx.strokeRect(margin, chartTop, W - margin * 2, chartH);

  ctx.textAlign = alignStart;
  ctx.fillStyle = '#0f2942';
  ctx.font = 'bold 22px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(tr('Completed dialysis sessions trend', 'اتجاه جلسات الغسيل المكتملة'), isAr ? W - margin - 24 : margin + 24, chartTop + 38);

  const vals = snap.completedSeries;
  const maxVal = Math.max(1, ...vals);
  const cLeft = margin + 42;
  const cRight = W - margin - 42;
  const cBottom = chartTop + chartH - 46;
  const cTop = chartTop + 68;
  ctx.strokeStyle = '#e7eef4';
  ctx.beginPath();
  ctx.moveTo(cLeft, cBottom);
  ctx.lineTo(cRight, cBottom);
  ctx.stroke();

  if (vals.length) {
    ctx.strokeStyle = '#1677ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    vals.forEach((v, i) => {
      const px = cLeft + (i * (cRight - cLeft)) / Math.max(1, vals.length - 1);
      const py = cBottom - (v / maxVal) * (cBottom - cTop);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.fillStyle = '#1677ff';
    vals.forEach((v, i) => {
      const px = cLeft + (i * (cRight - cLeft)) / Math.max(1, vals.length - 1);
      const py = cBottom - (v / maxVal) * (cBottom - cTop);
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Sessions Table
  let yCur = 738;
  ctx.textAlign = alignStart;
  ctx.fillStyle = '#0f2942';
  ctx.font = 'bold 23px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(tr('Recorded Dialysis Sessions', 'جلسات الغسيل المسجلة'), xStart, yCur);
  yCur += 18;

  const drawRow = (cols, header = false) => {
    ctx.fillStyle = header ? '#edf5fd' : '#ffffff';
    ctx.strokeStyle = '#dce7f2';
    ctx.lineWidth = 1.5;
    ctx.fillRect(margin, yCur, W - margin * 2, 42);
    ctx.strokeRect(margin, yCur, W - margin * 2, 42);
    ctx.fillStyle = '#0f2942';
    ctx.font = `${header ? 'bold ' : ''}18px "Segoe UI", Tahoma, Arial, sans-serif`;
    const widths = [0.16, 0.12, 0.32, 0.12, 0.14, 0.14];
    let cx = margin;
    const ordered = isAr ? [...cols].reverse() : cols;
    const orderedW = isAr ? [...widths].reverse() : widths;
    ordered.forEach((txt, i) => {
      const cw = (W - margin * 2) * orderedW[i];
      ctx.textAlign = isAr ? 'right' : 'left';
      ctx.fillText(String(txt).slice(0, 26), isAr ? cx + cw - 12 : cx + 12, yCur + 27);
      cx += cw;
    });
    yCur += 42;
  };

  drawRow([tr('Date', 'التاريخ'), tr('Time', 'الوقت'), tr('Patient', 'المريض'), tr('Chair', 'الكرسي'), tr('Fluid', 'السوائل'), tr('Status', 'الحالة')], true);
  const sesRows = snap.inRange.slice(0, 12);
  if (!sesRows.length) {
    drawRow([tr('No records', 'لا توجد سجلات'), '', '', '', '', '']);
  } else {
    sesRows.forEach((s) => drawRow([s.date || '—', s.start || '—', s.patient || '—', s.chair || '—', s.fluidRemoved ? `${s.fluidRemoved} L` : '—', s.status || '—']));
  }

  // Labs Table
  yCur += 42;
  if (yCur < H - 220) {
    ctx.textAlign = alignStart;
    ctx.fillStyle = '#0f2942';
    ctx.font = 'bold 23px "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(tr('Recent Laboratory Panels', 'أحدث الفحوصات المخبرية'), xStart, yCur);
    yCur += 18;
    drawRow([tr('Date', 'التاريخ'), tr('Patient ID', 'رقم المريض'), 'Creatinine', 'eGFR', 'K+', 'BP'], true);
    snap.labs.slice(0, 6).forEach((l) => drawRow([l.date || '—', l.patientId || '—', l.creatinine || '—', l.egfr || '—', l.potassium || '—', l.bp || '—']));
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8a9ca4';
  ctx.font = '16px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(`Kidney Care Platform · ${new Date().toISOString().slice(0, 10)}`, W / 2, H - 32);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const b64 = dataUrl.split(',')[1];
  const rawBin = atob(b64);
  const jpgBytes = new Uint8Array(rawBin.length);
  for (let i = 0; i < rawBin.length; i += 1) {
    jpgBytes[i] = rawBin.charCodeAt(i);
  }

  const pdfBytes = buildSinglePagePdfBytes(jpgBytes, W, H);
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kidney-care-report-${snap.today}.pdf`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  kcToast(tr('PDF report downloaded successfully.', 'تم تحميل ملف التقرير PDF بنجاح.'), 'success');
}

export function exportStandaloneCsv(type) {
  const safeCell = (v) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return /^[=+\-@\t\r]/.test(s) ? `"'${s}"` : `"${s}"`;
  };
  let header = [];
  let rows = [];
  if (type === 'labs') {
    header = ['id', 'patientId', 'date', 'creatinine', 'egfr', 'potassium', 'sodium', 'phosphate', 'weight', 'bp', 'notes'];
    rows = state.data.labs || [];
  } else {
    header = ['id', 'date', 'start', 'duration', 'patient', 'patientId', 'doctor', 'chair', 'status', 'preWeight', 'postWeight', 'fluidRemoved', 'notes'];
    rows = state.data.dialysis || [];
  }
  const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => header.map((h) => safeCell(r[h])).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kidney-care-${type || 'sessions'}-${kcISODate()}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
