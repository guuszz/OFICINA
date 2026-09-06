# Security policy

This is a student-maintained application, not a security-certified service. Current development targets the default branch; no response-time SLA is promised.

Report suspected vulnerabilities privately to **gustavosaraiva2504@gmail.com**, with affected commit, minimal reproduction, impact and sanitized evidence. Do not post live tokens, customer data or exploit details in public issues. Coordinate disclosure before publishing details.

Use the local PostgreSQL fixture and demo data for testing. Public deployments are not test targets by default. Review [threat model](docs/security/threat-model.md), [authorization matrix](docs/security/authorization-matrix.md) and [session deployment notes](docs/security/engineering-notes.md).

Do not treat successful CI or a restore drill as evidence of a production backup. Inspect executed backup/upload steps and retention separately.
