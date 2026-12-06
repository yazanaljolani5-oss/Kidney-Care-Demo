# Kidney Care — Multi-Tenant Dialysis Center & Patient Care Platform

Kidney Care is a full-stack, bilingual (English / Arabic with full RTL/LTR support) SaaS dialysis center operations and patient care platform built with **Node.js 22+**, **Express**, and dual database support for **PostgreSQL / Supabase** (`pg` with RLS) and **SQLite** (`node:sqlite`).

## Key Capabilities

- **Multi-Tenant SaaS Architecture & Onboarding (`/onboarding`):**
  - Isolated center workspaces (`tenant_id`), self-service center onboarding wizard, and PostgreSQL Row-Level Security (`supabase/schema.sql`).
  - SaaS subscription plans, usage quotas (`patients`, `machines`, `staff`), Stripe Checkout & Webhook handling, and Hospital License Key activation.
- **Public Website & Legal Compliance:**
  - Home (`/`), About Us (`/about`), Contact Us (`/contact`), Privacy Policy (`/privacy` with legal entity & DPO), Terms of Use & Medical Disclaimer (`/terms`), Sign In (`/login`), Patient Registration (`/register` with versioned consent logging), and HTTP 404 page.
- **Role-Based Clinical Workspace (`/app`):**
  - **Admin:** Center-wide operational & clinical KPIs, Patients (with GDPR export & anonymization), Appointments & Dialysis Sessions (unified interval-overlap conflict detection), Doctors (`doctor_id` relational linkage), Staff, Machines, Labs, Medications, DB-backed Regional Specialists & Centers directories, Interactive Role Permissions Matrix, Complete User Management (edit/disable/link/reset), Billing & Subscriptions, Encrypted Backups, Contact Inbox, and Audit Log.
  - **Doctor:** Scoped patient list (`doctor_id`), latest-lab clinical review alerts, appointments, dialysis sessions, labs, and medications.
  - **Nurse:** Today's patient queue, dialysis session logging (pre/post weights, fluid removal), and scheduling.
  - **Patient:** Personal portal showing next dialysis session, countdown, latest labs, medications, nutrition signals, notifications, and nearby centers.
- **Security & Enterprise Hardening:**
  - Salted `scrypt` password hashing (`crypto.timingSafeEqual`).
  - `HttpOnly`, `SameSite=Lax` session cookies + session-bound `X-CSRF-Token` & `X-Requested-With: KidneyCare` guards.
  - Optional TOTP Two-Factor Authentication (2FA), account lockout after repeated failed attempts, password reset flow, email verification, and session revocation on password change or user deactivation.
  - Structured JSON logging (`X-Request-Id`), optional Sentry error envelope reporting, optional Redis rate-limiter store (`REDIS_URL`), and AES-256-GCM encrypted S3/R2 automated backups.
  - Versioned REST API (`/api/v1`) with OpenAPI 3.0.3 spec at `/api/v1/openapi.json`.

## Quick Start

1. Copy `.env.example` to `.env` and configure `SESSION_SECRET`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Build minified production assets (optional for dev, used automatically when `NODE_ENV=production`):
   ```bash
   npm run build
   ```
4. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:4000` in your browser.

## Scripts & Automated Verification

- **Syntax & security policy lint:** `npm run lint`
- **Production CSS/JS bundling & minification (`esbuild`):** `npm run build`
- **Standalone offline Demo HTML (`Kidney-Care-Demo.html`):** `npm run build:demo`
- **API, Security, Multi-Tenancy & Billing test suite:** `npm test`
- **Concurrency Load Test (300 requests @ 50 concurrency):** `npm run test:load`
- **Real Browser End-to-End tests (Chrome & Edge across Desktop/Tablet/Mobile):** `npm run test:e2e`
