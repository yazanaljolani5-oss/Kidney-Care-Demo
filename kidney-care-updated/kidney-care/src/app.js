import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config, ROOT_DIR } from './config.js';
import { attachAuthMiddleware, csrfGuard } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createClinicalRouter } from './routes/clinical.js';
import { createAdminRouter } from './routes/admin.js';
import { createPublicRouter } from './routes/public.js';
import { logger, reportErrorToSentry } from './utils/logger.js';
import { createRateLimitStore } from './utils/rateLimitStore.js';

const PAGE_META = {
  '/': {
    title: 'Kidney Care — Dialysis Center & Patient Care Platform',
    description: 'Integrated dialysis center management and patient care portal with session scheduling, laboratory tracking, medications, and verified regional directories.',
  },
  '/about': {
    title: 'About Kidney Care — Dialysis Care & Clinical Operations',
    description: 'Learn how Kidney Care supports dialysis centers, nephrologists, nursing teams, and patients with structured treatment coordination.',
  },
  '/contact': {
    title: 'Contact Us — Kidney Care Support & Center Inquiries',
    description: 'Reach out to the Kidney Care team for center onboarding, patient portal assistance, or technical support.',
  },
  '/privacy': {
    title: 'Privacy Policy — Kidney Care',
    description: 'How Kidney Care collects, secures, and protects patient, clinician, and operational healthcare records.',
  },
  '/terms': {
    title: 'Terms of Use & Medical Disclaimer — Kidney Care',
    description: 'Terms of service, acceptable clinical usage, and medical disclaimer for the Kidney Care platform.',
  },
  '/login': {
    title: 'Sign In — Kidney Care Portal',
    description: 'Sign in securely to your Kidney Care portal as an administrator, doctor, nurse, or patient.',
  },
  '/register': {
    title: 'Create Patient Account — Kidney Care',
    description: 'Create a secure Kidney Care patient account to view dialysis schedules, lab records, and medications.',
  },
  '/onboarding': {
    title: 'Center Onboarding — Kidney Care SaaS',
    description: 'Launch an isolated dialysis center workspace on Kidney Care with subscription management and multi-tenant isolation.',
  },
  '/app': {
    title: 'Workspace — Kidney Care Portal',
    description: 'Kidney Care clinical dashboard, dialysis sessions, appointments, labs, and analytics.',
  },
};

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Kidney Care Platform API',
    version: '2.0.0',
    description: 'Multi-tenant dialysis center management & patient portal REST API (available under /api/v1 and /api).',
  },
  servers: [{ url: '/api/v1', description: 'Version 1 API' }],
  paths: {
    '/health': { get: { summary: 'Database & service health check', responses: { 200: { description: 'Healthy' } } } },
    '/auth/me': { get: { summary: 'Current session & platform metadata', responses: { 200: { description: 'Session state' } } } },
    '/auth/login': { post: { summary: 'Authenticate user with optional 2FA TOTP', responses: { 200: { description: 'Authenticated' }, 401: { description: 'Invalid credentials' }, 423: { description: 'Account locked' } } } },
    '/auth/register': { post: { summary: 'Register patient with documented consent', responses: { 201: { description: 'Created' } } } },
    '/auth/onboarding': { post: { summary: 'Create new isolated dialysis center tenant', responses: { 201: { description: 'Tenant created' } } } },
    '/auth/forgot-password': { post: { summary: 'Request password reset token via email', responses: { 200: { description: 'Request accepted' } } } },
    '/auth/reset-password': { post: { summary: 'Complete password reset and revoke sessions', responses: { 200: { description: 'Reset complete' } } } },
    '/patients': { get: { summary: 'List tenant-scoped visible patients (paginated)' }, post: { summary: 'Create patient (quota checked)' } },
    '/patients/{id}/export': { get: { summary: 'Export full patient record (GDPR/HIPAA)' } },
    '/patients/{id}/anonymize': { post: { summary: 'Anonymize patient PII (right to erasure)' } },
    '/appointments': { get: { summary: 'List appointments' }, post: { summary: 'Create appointment with interval overlap check' } },
    '/dialysis': { get: { summary: 'List dialysis sessions' }, post: { summary: 'Create session with interval overlap check' } },
    '/labs': { get: { summary: 'List lab records' }, post: { summary: 'Create lab record' } },
    '/medications': { get: { summary: 'List medications' }, post: { summary: 'Create medication' } },
    '/reports/export': { get: { summary: 'Export clinical CSV reports' } },
    '/specialists': { get: { summary: 'List verified & center nephrologists' }, post: { summary: 'Add specialist' } },
    '/centers': { get: { summary: 'List dialysis centers' }, post: { summary: 'Add dialysis center' } },
    '/users': { get: { summary: 'List tenant users' }, post: { summary: 'Create user' } },
    '/users/{id}': { patch: { summary: 'Update/disable/reset user and revoke sessions' }, delete: { summary: 'Delete user' } },
    '/permissions/{role}': { put: { summary: 'Update role permissions matrix' } },
    '/billing/plans': { get: { summary: 'List SaaS subscription plans' } },
    '/billing/subscription': { get: { summary: 'Current tenant subscription & quota usage' } },
    '/billing/checkout': { post: { summary: 'Upgrade plan or activate license key' } },
    '/database/export': { get: { summary: 'Export full tenant JSON backup' } },
    '/database/import': { post: { summary: 'Validated transactional JSON upsert import' } },
  },
};

function escapeHtmlAttr(str) {
  return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

export function createApp(db, options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isTest = options.isTest ?? config.isTest;

  app.use((req, res, next) => {
    const reqId = req.get('x-request-id') || crypto.randomUUID();
    req.id = reqId;
    res.setHeader('X-Request-Id', reqId);
    const startMs = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api')) {
        logger.info('api_request', {
          reqId,
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          ms: Date.now() - startMs,
        });
      }
    });
    next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 500 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRateLimitStore(config.redisUrl, 'kc:rl:auth:'),
    message: { error: 'Too many authentication attempts. Please try again shortly.' },
  });

  const contactLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 500 : 12,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRateLimitStore(config.redisUrl, 'kc:rl:contact:'),
    message: { error: 'Too many messages sent. Please try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 2000 : 400,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRateLimitStore(config.redisUrl, 'kc:rl:api:'),
    message: { error: 'Too many API requests. Please slow down.' },
  });

  const authRouter = createAuthRouter(db, authLimiter, { isTest });
  const publicRouter = createPublicRouter(db, contactLimiter);
  const clinicalRouter = createClinicalRouter(db);
  const adminRouter = createAdminRouter(db);

  const apiRouter = express.Router();
  apiRouter.get('/openapi.json', (_req, res) => res.json(OPENAPI_SPEC));
  apiRouter.use(apiLimiter);
  apiRouter.use(attachAuthMiddleware(db));
  apiRouter.use(csrfGuard);
  apiRouter.use('/auth', authRouter);
  apiRouter.use('/', publicRouter);
  apiRouter.use('/', clinicalRouter);
  apiRouter.use('/', adminRouter);
  apiRouter.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Mount both versioned (/api/v1) and standard (/api) endpoints
  app.use('/api/v1', apiRouter);
  app.use('/api', apiRouter);

  const publicDir = path.join(ROOT_DIR, 'public');

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /app\nSitemap: ${config.appUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (_req, res) => {
    const urls = ['/', '/about', '/contact', '/privacy', '/terms', '/login', '/register', '/onboarding'];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${escapeHtmlAttr(config.appUrl + u)}</loc></url>`)
      .join('\n')}\n</urlset>`;
    res.type('application/xml').send(xml);
  });

  app.use(
    express.static(publicDir, {
      index: false,
      maxAge: config.isProd ? '7d' : 0,
    })
  );

  // Cache index.html shell in memory at startup and use minified bundle in production when built
  const indexHtmlPath = path.join(publicDir, 'index.html');
  const distJsExists = fs.existsSync(path.join(publicDir, 'dist', 'app.min.js'));
  const distCssExists = fs.existsSync(path.join(publicDir, 'dist', 'app.min.css'));
  let cachedIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  if (distJsExists && distCssExists && !process.env.KC_UNMINIFIED) {
    cachedIndexHtml = cachedIndexHtml
      .replace(/<link rel="stylesheet" href="\/css\/tokens\.css" \/>\s*<link rel="stylesheet" href="\/css\/public\.css" \/>\s*<link rel="stylesheet" href="\/css\/app\.css" \/>/, '<link rel="stylesheet" href="/dist/app.min.css" />')
      .replace('<script type="module" src="/js/main.js"></script>', '<script defer src="/dist/app.min.js"></script>');
  }

  function renderShell(routePath, statusCode = 200) {
    const baseHtml = cachedIndexHtml;
    const meta = PAGE_META[routePath] || {
      title: 'Page Not Found (404) — Kidney Care',
      description: 'The requested page could not be found on Kidney Care.',
    };
    const html = baseHtml
      .replace(/<title>.*?<\/title>/, `<title>${escapeHtmlAttr(meta.title)}</title>`)
      .replace(
        /<meta name="description" content=".*?"\s*\/>/,
        `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`
      );
    return { statusCode, html };
  }

  for (const routePath of Object.keys(PAGE_META)) {
    app.get(routePath, (_req, res) => {
      const { statusCode, html } = renderShell(routePath, 200);
      res.status(statusCode).type('html').send(html);
    });
  }

  app.use((req, res) => {
    const { html } = renderShell(req.path, 404);
    res.status(404).type('html').send(html);
  });

  app.use((err, req, res, _next) => {
    logger.error('unhandled_server_error', { reqId: req?.id, error: err?.message || String(err) });
    reportErrorToSentry(err, { reqId: req?.id, path: req?.originalUrl });
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Uploaded payload exceeds the 5 MB limit.' });
    }
    return res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return app;
}
