# Focused threat model

## Assets and trust boundaries
Customer contact data, vehicles/orders, organization memberships, invitation tokens, session cookies, PostgreSQL backups and deployment secrets. Boundaries: browser -> Vercel API -> PostgreSQL; API -> Redis rate limiter/Blob storage; CI -> encrypted backup artifact store. The browser's organization and role inputs are untrusted.

| Threat | Existing/new control | Verification / residual risk |
|---|---|---|
| Reuse of logged-out JWT | PostgreSQL user sessionVersion checked on authentication; logout increments the matching generation | Integration replays two cookies after logout; in-flight requests authenticated before logout may finish |
| CSRF/session theft | HttpOnly session, __Host/Secure in production, SameSite=Lax and JWT-bound CSRF token | Unit/integration rejection tests; XSS can still make same-origin requests |
| BOLA across organizations | Resource queries scope organization directly or through parent relations | Existing client/vehicle and new membership isolation tests; not exhaustive endpoint coverage |
| BFLA/demotion race | Current membership role read from database; owner management rechecks actor after organization row lock | Concurrent owner-demotion and manager escalation tests; other authorized in-flight operations are not atomically revoked |
| Invitation replay | Conditional claim of unconsumed/unexpired invitation inside membership transaction | Concurrent acceptance regression; invitation validity is not a proof of recipient identity beyond authenticated email |
| Last-owner removal | Organization row lock wraps current-owner count and mutation | Two owners demoting concurrently leave one owner |
| Dependency compromise | Lockfile, production audit gate | Current upstream advisory in Prisma configuration dependency remains open; never bypass gate |
| Backup loss or misleading green | Missing required backup configuration fails the job | Restore drill concerns test data only; production execution/retention must be verified operationally |

## Explicit limitations
No independent penetration test, MFA, refresh-token rotation, per-device session UI, complete authorization proof or production recovery SLA. Inventory/log retention and incident operations need an operator. Do not infer security from coverage percentages alone.
