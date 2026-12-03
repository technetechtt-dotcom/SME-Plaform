# Release operations runbook

Status: implementation guidance, not evidence of a completed production exercise.

## Backup and restore
Use a PostgreSQL client compatible with the deployed server. Store backups encrypted in access-controlled storage separate from the database. Store the document and MFA keys in a separate recoverable secret manager. Do not write secrets into logs.

1. Establish an approved backup schedule and retention period with the data owner.
2. Run pg_dump --format=custom --file=backup.dump against the intended database using a securely configured connection.
3. Record backup time, checksum, database version and application commit; verify the upload.
4. Restore using pg_restore --exit-on-error into a NEW isolated database, never over the live database.
5. Compare table counts and test login, document decryption, enrolments, tasks and ledger totals.
6. Record actual recovery point and elapsed recovery time. Obtain operational approval before treating the test as passed.

## Deployment
Apply migrations in staging using a backup; run the CI gates and smoke tests. Configure exact HTTPS frontend origin, SMTP and both encryption keys. Monitor /health and /ready externally. Verify actual verification/invitation/reset email delivery. Test a synthetic organisation with separate data and keys.
Rollback application deployments to the previous compatible commit. Database rollback requires a separately reviewed migration or restoration plan; do not blindly reverse schema changes.

## Release evidence
Record dated evidence of independent penetration testing, accessibility, browser tests, production restoration, disaster recovery, email delivery, monitoring, legal approval and user acceptance. CI restoration of a disposable database is not proof of live backup operations.
