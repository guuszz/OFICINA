# Authorization matrix

Source of truth: `server/_lib/authorization.ts` and each route's permission argument. Every mutating authenticated operation additionally requires the JWT-bound CSRF token; every authenticated operation checks server-side session generation. Role is read from current organization membership, not trusted from the browser.

| Operation / endpoint family | OWNER | MANAGER | MECHANIC | Organization/object boundary |
|---|---|---|---|---|
| OPERATION_READ: clients, vehicles, orders | yes | yes | yes | Current organization, including parent relation filters |
| CLIENT_WRITE: clients | yes | yes | no | Client belongs to current organization |
| VEHICLE_WRITE: vehicles / upload authorization | yes | yes | no | Parent client belongs to current organization |
| ORDER_WRITE: orders / status | yes | yes | yes | Vehicle -> client -> current organization |
| TEAM_READ: members and invitations | yes | yes | no | Current organization |
| TEAM_INVITE: create invitation | yes | mechanics only | no | Current organization; token stored hashed |
| TEAM_MANAGE: PATCH/DELETE member | yes | no | no | Target and actor in current organization; last owner retained |
| ORGANIZATION_MANAGE | yes | no | no | Permission definition; see actual route usage before assuming an endpoint exists |
| Switch organization | member only | member only | member only | Explicit membership in requested organization required |
| Accept invitation | matching authenticated email | matching authenticated email | matching authenticated email | Single-use, expiration, organization bound to invitation |
| Logout | self | self | self | All sessions for the user generation, across organizations/devices |
| Health | public | public | public | No customer records returned |

Existing integration tests exercise CRUD isolation and mechanic restrictions. New security regressions exercise membership BOLA, manager BFLA, cookie replay, concurrent invitation acceptance and last-owner invariants. This matrix is an inventory to extend, not a claim of exhaustive negative testing of every HTTP method.
