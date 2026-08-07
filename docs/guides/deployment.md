# Deployment

Relay v0.1 deploys as three processes sharing PostgreSQL:

- your application enqueues runs through `RelayClient`;
- one or more `relay worker` processes execute registered task versions;
- `relay dashboard` provides the operator UI.

Run `relay migrate` once during deployment. Deploy the worker with the same task registry as the application and retain old task versions until no queued or retrying run references them.

## Production checklist

- PostgreSQL 15+ with TLS, backups, restricted credentials, and adequate connection limits.
- Provider keys only in worker secrets; never `NEXT_PUBLIC_*` variables.
- Authenticated reverse proxy in front of the dashboard, or keep it private.
- At least two workers when availability matters; lease renewal and `SKIP LOCKED` coordinate them.
- OTLP collector endpoint and trace retention appropriate to metadata sensitivity.
- Alerts on failed, repeatedly retrying, expired-lease, and review-required counts.
- Payload retention and deletion procedures appropriate to your data classification.

Graceful shutdown sends an abort signal to the worker loop. Active providers receive an abort signal, but remote completion remains possible, so at-least-once semantics still apply.
