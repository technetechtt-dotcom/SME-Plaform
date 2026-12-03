# Production release gate
Status: NO GO until current CI and staging evidence pass.
- Migration runner serialises concurrent applications; readiness fails if packaged migrations are missing.
- CI checks expanded route access and restoration table counts. This is disposable PostgreSQL, not a production backup drill.
- Privacy request automatic completion is blocked pending a complete subject-data inventory and documented fulfilment. Existing account-only export/erasure was incomplete.
- Production build always uses authenticated portal. Public investor demo content must still be reviewed and clearly labelled.
- Business operations RLS additionally requires the current user.
- Remaining: accurate licensed GIS geometry and economic datasets; labelled outcome dataset and out-of-time model validation; semantic model evaluation; configured AI endpoint; complete translations; encrypted offline queue/conflict handling; multi-line invoices and binding procurement workflows; full browser tests, load tests, retention automation, production restore and investor/commercial review.
- Do not treat CI as production certification. Obtain a staging tenant, approved test identities, deployment URL and authorised backup/restore target.
