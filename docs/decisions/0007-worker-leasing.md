# ADR 0007: Claim work with PostgreSQL leases and `SKIP LOCKED`

## Context

Multiple workers must claim queue rows without blocking each other. A claimed run must become recoverable if its worker crashes.

## Decision

Select an available queued or retrying row with `FOR UPDATE SKIP LOCKED`, atomically mark it running, and assign `worker_id` plus `lease_expires_at`. Renew the lease while executing. Recovery returns expired runs to queued and closes abandoned attempts as timed out.

## Alternatives considered

- Advisory locks disappear with a connection and do not preserve an inspectable lease.
- A single dispatcher becomes an availability bottleneck.
- Blocking row locks reduce useful concurrency when workers race for the queue head.

## Consequences

Workers scale horizontally without a coordinator and do not wait on already-claimed rows. Database clock and lease duration matter. Long event-loop stalls can expire a healthy worker, which is acceptable under the documented at-least-once model.
