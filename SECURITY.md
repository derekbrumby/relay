# Security policy

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use the repository's **Security → Report a vulnerability** flow with a description, affected version, reproduction, and expected impact. Maintainers should acknowledge a report within three business days.

## Supported versions

Until 1.0, only the latest minor release receives security fixes.

## Security model

- The PostgreSQL database is a trusted execution boundary and can contain task payloads. Restrict database access, use TLS outside localhost, and apply retention appropriate to the data.
- Raw prompts, task inputs, and outputs are excluded from OpenTelemetry attributes by default.
- Provider keys are read only by the worker process and are never sent to dashboard browser code.
- Provider and application errors are sanitized before persistence and logging.
- All SQL values are parameterized; persisted content is never evaluated as code.
- The v0.1 dashboard is local-only and has no RBAC or authentication. Put it behind an authenticated reverse proxy before any remote exposure.
- Review mutations perform same-origin checks, validate input size and shape, and use state-checked database transitions.

Run dependency auditing and secret scanning before each release. Never include real provider credentials in issues, traces, demo recordings, fixtures, or logs.
