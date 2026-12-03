# EDP Connect — Enterprise development intelligence and funding accountability

Status: active development; not production certified.

The authenticated application is the only application entry point. Legacy mock investor and government components are not production features. Do not present sample valuations, ROI, blockchain verification or impact metrics as real outcomes.

Current modules: organisation approvals, programmes, enrolments, mentor assignments, tasks, mentoring, monthly returns, milestones, encrypted documents, optional TOTP MFA, tenant RLS, Growth Passport, intervention tracking, milestone evidence and internal financial approvals, programme impact reporting.

Run the frontend with npm ci and npm run dev. Configure VITE_API_BASE_URL for the API. See server/README.md and docs/TENANT_ISOLATION.md for migration and deployment constraints and docs/RELEASE_OPERATIONS.md for backup and release procedures.

Production gates remain: mandatory privileged MFA, malware scanning, global database privilege separation, full privacy processing, browser tests, independent security and legal review, live deployment and restoration, and customer acceptance. Commercial billing, investor and government portals and controlled cross-organisation sharing remain unfinished. No bank payments or regulated investment execution are provided.

Commercial validation: interview prospective buyers, secure design partners and paid pilots, measure administration and reporting baseline costs, verify willingness to pay and collect outcome evidence. Do not present these goals as achieved.
