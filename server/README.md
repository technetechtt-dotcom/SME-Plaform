# EDP Connect API

Fastify + PostgreSQL API for the authenticated portal. All routes are mounted under `/api`; browser writes require an `Origin` header matching `WEB_ORIGIN` and `credentials: 'include'`.

## Local setup

Requires Node.js 22+ and PostgreSQL 16+.

1. Copy `.env.example` to `.env` and configure the database URLs, `WEB_ORIGIN`, `PUBLIC_APP_URL`, `MFA_ENCRYPTION_KEY`, `DOCUMENT_ENCRYPTION_KEY` and SMTP.
2. `npm install`
3. `node --env-file=.env src/migrate.js` — applies `migrations/001…012` in order.
4. `node --env-file=.env src/server.js`
5. `npm test` — unit tests; `node integration/api-check.js` and `node integration/rls-check.js` — full-stack checks against a running API + database.

Or run everything with Docker: `docker compose up --build` from the repository root (the API image migrates on boot).

## Security model

- **Authentication:** Argon2id passwords, email verification/reset tokens, revocable opaque HTTP-only cookie sessions, account lockout, session rotation.
- **MFA (currently disabled):** TOTP MFA (RFC 6238) for platform admins and organisation owners/admins is implemented — secrets are AES-256-GCM sealed with `MFA_ENCRYPTION_KEY`, recovery codes are hashed and single-use — but it is switched off by default: `MFA_ENABLED` must be set to `true` before enrolment is enforced by `403 MFA_SETUP_REQUIRED` on tenant/admin routes or a code is checked at sign-in. While disabled, `/auth/mfa/setup|enable` return 404 and `/auth/me` reports `mfa.required: false`.
- **Tenancy:** membership-checked tenant context on every `/organisations/:orgId/*` route; the server-side tenant id (never the URL parameter) scopes all queries. Tenant transactions switch to the restricted `edp_tenant` role with row-level policies keyed to `edp.tenant_id`; the production-platform modules additionally set `app.organisation_id` for their policies (migrations 004/012).
- **Database privilege separation:** roles `edp_tenant` (in-transaction tenant access), `sme_runtime` (API runtime login), `sme_readonly` (reporting, column-restricted on users/documents), `sme_platform_operator` (platform admin/privacy). Point `DATABASE_RUNTIME_URL`, `DATABASE_READONLY_URL`, `DATABASE_ADMIN_URL` at logins inheriting these roles in deployed environments; unset values fall back to `DATABASE_URL` locally. Creating the logins — and granting `edp_tenant` membership to the runtime login — is a DBA task at deploy time.
- **Documents:** uploads (≤10 MB, allowlist with magic-byte checks for PDF/PNG/JPEG) are malware-scanned before AES-256-GCM encrypted storage — EICAR/executable heuristics plus optional ClamAV INSTREAM (`CLAMAV_HOST`, fail-closed with `CLAMAV_REQUIRED=true`). Non-clean files are quarantined: not downloadable (423), not approvable as milestone evidence or in due diligence. Deletes wipe ciphertext.
- **Privacy (POPIA):** `POST /privacy/requests` (access/export/correction/erasure/objection/restriction); platform-admin queue with due dates; completion generates export metadata or irreversibly anonymises the account, destroys password/MFA credentials and revokes sessions. Every step is audit-logged.
- **Billing webhooks:** `POST /billing/webhook` requires an HMAC-SHA256 hex signature (`x-billing-signature`, `BILLING_WEBHOOK_SECRET`) over the raw JSON body; events are idempotent on `(provider, external_event_id)`.

## Route map (all under `/api`)

- Auth: `/auth/login|logout|refresh|me|register-organisation|register-invited|consume-token|forgot-password|resend-verification|export|request-deletion`
- MFA (only active with `MFA_ENABLED=true`): `/auth/mfa/status|setup|enable`
- Tenant: `/organisations/:orgId/programmes|applications|enrolments|milestones|tasks|sessions|returns|signoffs|audit|users|overview|invitations`
- Documents: `POST/GET /organisations/:orgId/documents`, `GET …/documents/:id/download`, `POST …/documents/:id/release`, `DELETE …/documents/:id`
- Evidence & growth: `/organisations/:orgId/growth-passport|growth-observations|interventions|milestone-evidence|impact-report`
- Investor: `/organisations/:orgId/investment-profiles|investment-interests|institutional-summary`, due-diligence `…/investor/analytics|reports/pdf|xlsx|workspaces`, Growth Passports `…/passports` + shares, public `GET /public/passport/:shareToken`
- Commercial: `GET /subscription-plans`, `GET/POST/PATCH /organisations/:orgId/subscription`, invoices (+ `/:id.pdf`, `/:id/record-payment`), `POST /billing/webhook`, branding `GET/PATCH`, support tickets/messages, onboarding tasks
- Platform admin: organisations approval, `GET/PATCH /platform-admin/privacy-requests` (+ `/complete`), `GET /platform-admin/commercial` (MRR, plan mix, queues)
- Ops: `GET /health`, `GET /ready` (database + migration status)

## Establish a platform administrator

There is intentionally **no public self-service super-admin registration**.

1. Run migrations, register a real account and verify its email.
2. In an authorised server terminal: `PLATFORM_ADMIN_EMAIL=admin@example.com node --env-file=.env src/bootstrap-admin.js`
3. Sign in; the **Platform administration** console is available immediately (if MFA is re-enabled with `MFA_ENABLED=true`, the account must complete MFA enrolment first).

Protect server terminal/database access: anyone able to run the bootstrap script with a writable database could grant platform-admin privileges.

## Known limitations

- A real payment gateway, production SMTP delivery and a production ClamAV deployment are external integrations; the webhook/scan contracts are implemented and tested, the providers are environment configuration.
- Sign-off ledger entries are internal approvals, not bank payments; multi-level approval and bank reconciliation remain future work.
- Legacy demo dashboards are not API-backed and must stay behind `VITE_DEMO_MODE`.
