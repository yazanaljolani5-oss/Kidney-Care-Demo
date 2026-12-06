import { config } from '../config.js';
import { generateId } from '../utils/security.js';

export async function getTenantEntitlements(db, tenantId) {
  const sub = await db.get(
    `SELECT ts.*, sp.name AS plan_name, sp.name_ar AS plan_name_ar, sp.price_monthly_usd,
            sp.max_patients, sp.max_machines, sp.max_staff, sp.ai_enabled, sp.features_json
     FROM tenant_subscriptions ts
     JOIN subscription_plans sp ON sp.id = ts.plan_id
     WHERE ts.tenant_id = ?
     ORDER BY ts.updated_at DESC
     LIMIT 1`,
    tenantId
  );

  if (!sub) {
    return {
      planId: 'starter',
      planName: 'Starter Clinic',
      planNameAr: 'الباقة الأساسية',
      status: 'trialing',
      maxPatients: 50,
      maxMachines: 15,
      maxStaff: 25,
      aiEnabled: true,
      priceMonthlyUsd: 0,
    };
  }

  return {
    id: sub.id,
    planId: sub.plan_id,
    planName: sub.plan_name,
    planNameAr: sub.plan_name_ar,
    status: sub.status,
    maxPatients: Number(sub.max_patients),
    maxMachines: Number(sub.max_machines),
    maxStaff: Number(sub.max_staff),
    aiEnabled: Boolean(sub.ai_enabled),
    priceMonthlyUsd: Number(sub.price_monthly_usd),
    trialEndsAt: sub.trial_ends_at || null,
    currentPeriodEnd: sub.current_period_end || null,
    licenseKey: sub.license_key || null,
    provider: sub.provider || 'manual',
  };
}

export async function checkQuota(db, tenantId, resource) {
  const ent = await getTenantEntitlements(db, tenantId);
  if (ent.status === 'cancelled' || ent.status === 'past_due') {
    return {
      allowed: false,
      status: 402,
      error: 'Subscription is inactive or past due. Please renew your plan in Billing.',
    };
  }
  const tableMap = {
    patients: { table: 'patients', max: ent.maxPatients, label: 'patients' },
    machines: { table: 'machines', max: ent.maxMachines, label: 'machines' },
    staff: { table: 'staff', max: ent.maxStaff, label: 'staff members' },
  };
  const target = tableMap[resource];
  if (!target) return { allowed: true };

  const countRow = await db.get(`SELECT COUNT(*) AS c FROM ${target.table} WHERE tenant_id = ?`, tenantId);
  const current = Number(countRow?.c || 0);
  if (current >= target.max) {
    return {
      allowed: false,
      status: 402,
      error: `Plan limit reached (${current}/${target.max} ${target.label}). Upgrade your subscription to add more.`,
    };
  }
  return { allowed: true, current, max: target.max };
}

export async function createCheckoutOrSwitchPlan(db, { tenantId, planId, licenseKey = '' }) {
  const plan = await db.get('SELECT * FROM subscription_plans WHERE id = ?', planId);
  if (!plan) {
    throw new Error('Selected subscription plan does not exist.');
  }

  // If Stripe is configured and no license key is supplied, create a real Stripe Checkout Session
  if (config.stripeSecretKey && !licenseKey && Number(plan.price_monthly_usd) > 0) {
    const params = new URLSearchParams();
    params.set('mode', 'subscription');
    params.set('success_url', `${config.appUrl}/app?billing=success`);
    params.set('cancel_url', `${config.appUrl}/app?billing=cancel`);
    params.set('line_items[0][price_data][currency]', 'usd');
    params.set('line_items[0][price_data][product_data][name]', `Kidney Care — ${plan.name}`);
    params.set('line_items[0][price_data][unit_amount]', String(Math.round(Number(plan.price_monthly_usd) * 100)));
    params.set('line_items[0][price_data][recurring][interval]', 'month');
    params.set('line_items[0][quantity]', '1');
    params.set('metadata[tenant_id]', tenantId);
    params.set('metadata[plan_id]', plan.id);

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const session = await res.json();
    if (!res.ok) {
      throw new Error(session?.error?.message || 'Stripe checkout session creation failed.');
    }
    return { checkoutUrl: session.url, sessionId: session.id, provider: 'stripe' };
  }

  const now = new Date().toISOString();
  const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const existing = await db.get('SELECT id FROM tenant_subscriptions WHERE tenant_id = ?', tenantId);
  if (existing) {
    await db.run(
      `UPDATE tenant_subscriptions
       SET plan_id = ?, status = 'active', license_key = ?, current_period_end = ?, provider = ?, updated_at = ?
       WHERE tenant_id = ?`,
      plan.id,
      licenseKey || null,
      nextMonth,
      licenseKey ? 'license' : 'manual',
      now,
      tenantId
    );
  } else {
    await db.run(
      `INSERT INTO tenant_subscriptions (id, tenant_id, plan_id, status, license_key, current_period_end, provider, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      generateId('SUB'),
      tenantId,
      plan.id,
      licenseKey || null,
      nextMonth,
      licenseKey ? 'license' : 'manual',
      now,
      now
    );
  }
  return { activated: true, planId: plan.id, provider: licenseKey ? 'license' : 'manual' };
}
