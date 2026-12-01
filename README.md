# SME-Plaform — Enterprise Development SaaS

**Status: active development, NOT production-ready.**

The repository contains:
- An authenticated API portal (default frontend mode) that talks to a new PostgreSQL/Fastify API foundation.
- A legacy rich, seeded frontend demo, available only by setting `VITE_DEMO_MODE=true`. It must not be used for real accounts, payments or personal information.
- Initial relational data model, authentication, tenant-scoped APIs, audit records, tests and CI.
- Many remaining gaps documented below and in [server/README.md](server/README.md).

## Run the frontend

```bash
cp .env.example .env
npm ci
npm run dev
```

By default, the secure account portal requires a running API configured through `VITE_API_BASE_URL`. To inspect the **non-production** example dashboards, set `VITE_DEMO_MODE=true` locally.

## Start the API

See [server/README.md](server/README.md) for PostgreSQL, SMTP and migration setup. **Do not deploy** with default sample credentials or without HTTPS and tenant security testing.

## Implemented in this development pass

- Argon2id-backed credential verification, email verification/reset flows, revocable sessions and account lockout foundation.
- Organisation registration (pending review), invitations and invited account signup.
- Authenticated organisation selector and linked pages for programmes, applications, tasks, sessions, monthly returns, signoffs, audit history and member administration.
- SQL tables and tenant-filtered endpoints for programmes, applications, tasks, mentor sessions and monthly returns.
- Transactional milestone approvals with unique ledger record and budget limit.
- Initial API input validation, rate-limiting, security headers, audit records and PostgreSQL-backed integration checks in GitHub Actions.

## Outstanding before commercial launch

- Full migration of the rich organisation, mentor and SME dashboards to persistent APIs.
- MFA, extended super-admin features, production verification of organisation approval and full tenant-level database isolation testing.
- Complete documents, learning, evaluations, government, investments, subscriptions, payments, notifications, messaging, AI and analytics functionality.
- Finalise data protection, POPIA policies, financial governance and user-data export/erasure workflows.
- Full automated tests, penetration testing, infrastructure, backups, CI build/TypeScript remediation and deployment.

**Important:** The repository includes hundreds of historical TypeScript issues from the legacy demo screens. CI currently reports these failures. They must be fixed rather than waived before launch.

No feature should be described as production-ready solely because an API endpoint or screen exists.

## Changes from the latest navigation and security repair pass

- Fixed backend email dependency declaration and expanded environment configuration.
- Added a controlled platform administrator bootstrap, approval/suspension API and basic admin screen.
- Added user-invitation forms, programme applications, member controls, status review buttons and dedicated API-backed operational screens.
- Added `/app/*` deep-link navigation, browser history handling, 404 fallback and error boundary; mobile record layouts and navigation improved in code.
- Restricted programme visibility and tenant-scoped reporting access. Added application transition constraints and financial signoff maker-checker checks.
- Added PostgreSQL migration, server startup and targeted integration-test scenarios to CI.
- Cleaned numerous unused imports and missing icon declarations in legacy pages; **legacy TypeScript issues remain**.

## Dashboard navigation readiness pass

- Replaced dead investor/government mock destinations under the organisation portal with honest **Coming soon** pages and links back to live workflows.
- Wired organisation profile to real org scope data (removed investor ProfilePage misuse).
- Replaced mentor training / development / progress mock hubs with PlatformContext-backed live pages; evaluations remain gated until APIs exist.
- Replaced SME learning hub with catalogue + assignment data; compliance/funding/growth mock workspaces are gated with navigation to working pages.
- Home widgets (funding marketplace, compliance checklist, AI scorecard, growth tracker, quick actions) now navigate to real destinations.
- Removed false “2FA enabled” claims from beneficiary profile; sign-out hooks work across portals.
- `npx tsc --noEmit` is clean after this pass.

### Important

Demo dashboards (`VITE_DEMO_MODE=true`) are for programme UX demos only. Production traffic must use `VITE_DEMO_MODE=false` with the API portal, HTTPS, SMTP, backups and security review. Payment gateways, MFA, POPIA erasure, and full API migration of remaining modules are still release blockers.
