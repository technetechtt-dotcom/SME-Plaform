# Showcase demo — DEDaT / DCVH / Techne Tech

Synthetic demonstration data for investor showcases. Seeded by
`server/src/seed-showcase-demo.js` (requires `DEMO_SEED=true`, demo database
only — never run against production data).

## Accounts (password for all: `DemoOnly!2345`)

| Account | Who | Portal role | Lands on |
|---|---|---|---|
| `dedat@demo.invalid` | DEDaT — Department of Economic Development and Tourism (programme sponsor) | `government` | Institutional / programme oversight |
| `dcvh@demo.invalid` | DCVH — Diamond Creative Vision Hub (incubation service provider) | `mentor` | Mentor workspace: sessions, tasks, reviews |
| `technetech@demo.invalid` | Techne Tech (Pty) Ltd — entrepreneur incubatee | `beneficiary` | SME workspace: enrolment, milestones, passport |
| `investor@demo.invalid` | Existing investor demo account | `investor` | Due-diligence workspace for Techne Tech |

MFA is currently disabled, so all accounts sign in with the password only.

## What is populated

Organisation **“DEDaT Enterprise Development Programme (Demo)”** with DEDaT
branding, containing:

- Programme **“DEDaT Digital & Creative Enterprise Incubation 2026”**
  (published, R6.5m budget) sponsored by DEDaT and delivered by DCVH.
- Techne Tech application (enrolled) and enrolment mentored by DCVH.
- 6 development milestones (4 completed, 2 open), 5 tasks, 5 mentor sessions
  (4 completed, 1 planned), 6 months of monthly returns (revenue R184k →
  R338k/month, jobs 6 → 11), 4 mentor-reviewed growth observations and
  3 costed interventions, plus an approved R350k milestone sign-off.
- 4 scan-clean encrypted documents: investor pitch, FY2026 management
  accounts, 2027 business plan, CIPC/tax compliance summary.
- A **published investment profile** (seeking R2.5m) and a **published Growth
  Passport** for Techne Tech, shared publicly (all scopes, 90 days) — the seed
  prints the `/shared-passport/<token>` path for investor sharing.
- An **investor due-diligence workspace** with 5 checklist items (3 approved
  against clean documents, 1 under review, 1 requested) and a lead grant for
  `investor@demo.invalid`.

## Re-run

```sh
cd server
DEMO_SEED=true node src/seed-showcase-demo.js   # (env-file / DB env as configured)
```

The script deletes and recreates the showcase organisation on each run, so it
is safe to re-run on a demo database. All figures and documents are fictional
and marked as synthetic demo data.
