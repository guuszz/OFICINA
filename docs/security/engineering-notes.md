# Session and authorization engineering notes

## Reproduced problems
Baseline: 60 unit tests and 12 PostgreSQL integration tests pass. New integration regressions reproduce: logged-out cookie still returns HTTP 200; the same invitation concurrently returns two HTTP 200s; two owners can concurrently demote themselves leaving no owner. Existing cross-organization/role restrictions were preserved rather than rewritten.

## Decisions / alternatives
Persist an additive integer session generation on User. Authentication checks it in PostgreSQL (503 on lookup failure, no permissive fallback). Logout increments only the presented generation, invalidating all existing sessions for the account; a delayed old logout cannot invalidate a newer generation. Login includes the current generation; organization switching and invitation acceptance preserve it. JWT signatures are restricted to HS256; new JWT/cookies expire after one hour.

Per-device session rows provide finer revocation but add lifecycle/cleanup/UI responsibilities. Redis denylisting introduces another mandatory availability dependency. A user generation reuses the existing authoritative database with one indexed user lookup per request. The tradeoff is explicit all-device logout and no refresh flow. Legacy tokens without a generation are version zero, accepted until their original expiry or a revocation; they do not magically acquire the new one-hour lifetime.

Invitation acceptance conditionally claims the unconsumed, unexpired record inside the transaction that creates membership. Organization row locks serialize owner count and role/removal updates; the actor role is reread under lock. This does not cancel operations already authenticated before logout or guarantee atomic authorization for every endpoint.

## Deployment order (not executed against production)
1. Review a recent encrypted backup and restore procedure.
2. Apply `docs/security/session-version.sql` to the intended database. It adds a non-null default-zero column without removing existing data.
3. Generate Prisma client and deploy reviewed code. The deploy script no longer accepts automatic data loss.
4. Verify login -> mutation with CSRF -> logout -> replay rejected -> fresh login. Expect all-device logout.

The repository has no established Prisma migration history. This PR does not invent one or run `migrate deploy` against a baselined production database. Review the additive SQL with the deployment owner.

## Rollback / restore caveat
Source rollback is a reverse patch, tested on an isolated archive. Do not drop the additive column or reset sessionVersion values. Old application code ignores revocation: before rolling it back or restoring an older database, rotate JWT_SECRET and invalidate old cookies, with an explicit operational plan. That operational rotation was not executed here. Restoring backups can restore old generations and otherwise resurrect revoked credentials.

## Evidence boundaries and remaining issues
The selected-unit coverage gate remains unchanged; full-source coverage is a separate diagnostic. CI audits remain enabled. Production npm audit currently fails on a high-severity deepmerge-ts advisory through Prisma configuration; automatic forced downgrade is not a reviewed fix. This PR should remain draft until the dependency gate and rollout are reviewed.

Invitation issuance can still race to create multiple distinct outstanding invitations for the same email; acceptance of each individual token is now atomic. A future issuance transaction/uniqueness policy must address replacement semantics. Full CRUD authorization concurrency, refresh sessions, exhaustive endpoint negative tests and independent security review remain work items.

Missing backup configuration now exits 1; its shell step was exercised with empty and dummy inputs (no database access). A local restore drill is not proof of any production backup.

Codex-assisted implementation and regression tests. Review the actual failing/passing cases rather than treating this patch as evidence that the owner has already mastered every implementation detail.


## Measured locally after changes
63 unit tests, 17 PostgreSQL integration tests, and 6 Chromium E2E tests passed. The encrypted local backup/restore drill passed. Unit execution reports 96.15% lines on the nine selected units, but only **15.10% lines across all included production source**. These are different denominators; the broader report does not incorporate integration/E2E coverage and is not a claim that those routes have no tests. Do not advertise 96% application-wide coverage.

Follow-ups: dependency remediation in issue #6; invitation issuance/replacement in issue #7. The additive SQL was executed twice against a temporary legacy-shaped users table in the isolated PostgreSQL test.
