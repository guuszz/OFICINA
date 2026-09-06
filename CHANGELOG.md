# Changelog

## Unreleased — session and authorization hardening

- User session generation persisted in PostgreSQL; all-device logout and one-hour new sessions.
- Conditional invitation claim and serialized owner changes, with PostgreSQL regressions.
- Security policy, threat model, authorization matrix and explicit rollout/rollback limitations.
- Backup configuration missing now fails visibly; preserve distinction from restore drill.
- Full-source diagnostic coverage alongside the unchanged selected-unit gate.
- Remove automatic data-loss acceptance from deploy script; generate Prisma client before integration tests.
- Known production dependency audit failure remains visible pending reviewed upstream remediation.
