# Architecture and reliability invariants

Relay has four boundaries:

1. `@relay-ai/core` defines tasks and pure reliability rules.
2. `@relay-ai/runtime` enqueues runs and executes one claimed attempt at a time.
3. `@relay-ai/postgres` owns durable records, atomic claims, leases, and recovery.
4. Provider and telemetry packages translate external APIs without changing the domain model.

The dashboard is a read-oriented view over the store plus narrowly validated review mutations. It never loads provider credentials into browser code.

## Run sequence

```text
client.run
  → validate input
  → register task version
  → enqueue/idempotency lookup
  → worker claim (row lock + lease)
  → attempt + AI span
  → output validation
  → evaluation
  → succeed | retry | review | fail
```

## Invariants

1. **One active lease:** a row can name one worker and lease expiry; `SKIP LOCKED` prevents concurrent claims.
2. **Terminal means terminal:** `succeeded`, `failed`, and `cancelled` have no outbound state transitions.
3. **Monotonic attempts:** `(run_id, attempt_number)` is unique and workers append the next number.
4. **Logical deduplication:** `(task_id, idempotency_key)` is unique when a key is supplied.
5. **Private traces by default:** task payloads are omitted unless capture is explicitly enabled; a task redactor runs before capture.
6. **No persisted-code execution:** the worker resolves a task only from its in-process registry; it never evaluates database content.
7. **One model generation per attempt:** this keeps retry and attribution semantics understandable in v0.1.

Unit and integration tests exercise these invariants. PostgreSQL constraints provide a second line of defense for attempt ordering and idempotency.

## Guarantees

Relay guarantees durable queue state, atomic work claims, state-checked transitions, recorded attempts, and recovery of expired leases. It does not guarantee exactly-once model requests or external side effects. A response can be lost between the provider and the database, so a retry can issue another provider request.
