# EDP Connect (SME Platform) — Enterprise Development SaaS

**Status: feature-complete development build. Not yet production certified — see "Before production" below.**

The repository contains:
- A public marketing website (`/`, `/features`, `/pricing`, `/security`) and an isolated, synthetic investor demonstration (`/investor-demo`).
- An authenticated, role-based API portal backed by a PostgreSQL/Fastify API: programmes, enrolments, milestones, tasks, mentoring, returns, sign-offs, audit, encrypted documents with malware quarantine, investor due diligence, Growth Passports and sharing, investment profiles, billing, support and onboarding.
- A legacy seeded frontend demo, available only with `VITE_DEMO_MODE=true`. It must never be used for real accounts, payments or personal information.

Operational detail lives in [server/README.md](server/README.md), [docs/RELEASE_OPERATIONS.md](docs/RELEASE_OPERATIONS.md) and [docs/TENANT_ISOLATION.md](docs/TENANT_ISOLATION.md).

## Run locally

```bash
cp .env.example .env          # frontend config
npm ci
npm run dev                   # http://localhost:5173
```

Full container stack:

```bash
docker compose up --build     # web http://localhost:8080, api :4000, postgres
node scripts/verify-deployment.mjs
```

Isolated investor demo stack (separate database, synthetic seed only):

```bash
docker compose -f docker-compose.demo.yml up --build
docker compose -f docker-compose.demo.yml exec -e DEMO_SEED=true demo-api node src/seed-investor-demo.js
```

## Implemented and verified

**P0 — production security & assurance**
- MFA for privileged accounts (currently switched off): TOTP enrolment, AES-256-GCM-sealed secrets and single-use recovery codes are implemented for platform admins and organisation owners/admins, but MFA is disabled by default — no enrolment is required and no code is checked at sign-in. Set `MFA_ENABLED=true` (with `MFA_ENCRYPTION_KEY` configured) to enforce enrolment before tenant/admin access again.
- Document malware scanning and quarantine: uploads are scanned (local heuristics + optional ClamAV, fail-closed mode) before encrypted storage; infected/executable files are quarantined, only clean files can be downloaded or approved as evidence, SHA-256 fingerprints are recorded, and deletes wipe ciphertext.
- Database privilege separation: restricted `edp_tenant` role with row-level security inside tenant transactions, plus `sme_runtime` / `sme_readonly` / `sme_platform_operator` separation for runtime, reporting and platform operations with three connection strings.
- Privacy request administration (POPIA): access/export/correction/erasure/objection/restriction requests, an admin queue with statutory due dates, and audited completion; erasure anonymises the account and destroys credentials, MFA secrets and sessions.
- Browser end-to-end tests (Playwright, 9 scenarios: marketing, pricing, security, investor-demo isolation, shared passport scopes, sign-in without an MFA gate, enterprise modules) running in CI.
- Deployment infrastructure: Dockerfiles, nginx SPA + `/api` proxy, compose stacks for production and demo, `/health` + `/ready` endpoints, and `scripts/verify-deployment.mjs`.

**P1 — investor-facing product**
- Redesigned authenticated interface: branded sidebar shell, role-grouped navigation, per-organisation branding applied live, role-based landing (investors → investment workspace, government → institutional summary, staff → operations).
- Secure investor due-diligence workspaces with per-investor access grants and checklists that can only approve scanned-clean documents; consent-controlled investment profiles with investor interest workflows; institutional analytics with PDF/Excel reporting.
- Granular Growth Passport sharing: per-section scopes, expiry, revocation, view counts and public scope-filtered share pages, alongside enrolment-based growth observations and evidence review.
- Isolated investor demonstration environment with synthetic seed data and a public demo page that makes no API calls.

**P1 — commercial operations**
- Subscription plans (Starter/Growth/Institution, ZAR), subscribe/change/cancel-at-period-end, VAT invoices with PDF download, manual payment recording and signed, idempotent billing webhooks (HMAC-SHA256).
- Commercial performance dashboard for platform admins: MRR, collections, outstanding invoices, plan mix, open support/privacy/document queues.
- Organisation branding, public marketing website and pricing, customer support ticketing, and a tracked onboarding checklist per organisation.

**Verification performed**
- `npx tsc --noEmit`, production build and ESLint clean (warnings only, pre-existing).
- Server unit tests (13) including TOTP replay protection, MFA sealing and scanner signatures.
- Full-stack integration against real PostgreSQL: all 13 migrations, MFA-disabled sign-in, tenant isolation, enrolments, document quarantine, passport sharing, investor PDF, billing and privacy (`server/integration/api-check.js`), plus restricted-role RLS isolation (`server/integration/rls-check.js`) — also enforced in CI with backup/restore checks.
- Signed billing webhook tested live (401 on bad signature, idempotent duplicates, invoice marked paid).
- Playwright browser suite: 9/9 passing. Deployment verification script: 9/9 passing against the live stack.

## Before production (external dependencies & assurance)

- Run ClamAV (`--profile security`) with `CLAMAV_REQUIRED=true`; connect a real payment gateway to the billing webhook contract; configure production SMTP.
- Create the separated database logins and set `DATABASE_RUNTIME_URL` / `DATABASE_ADMIN_URL` / `DATABASE_READONLY_URL`; grant `edp_tenant` membership to the runtime login; set unique `MFA_ENCRYPTION_KEY` and `DOCUMENT_ENCRYPTION_KEY`; terminate HTTPS; rotate the sample compose secrets.
- Independent penetration test, POPIA legal review, backups/restore drill, and load testing are still required. Legacy demo dashboards remain UI-only and are not part of the production surface.

No feature should be described as production-ready solely because an API endpoint or screen exists.
