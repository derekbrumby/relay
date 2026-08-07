# ADR 0002: Provide at-least-once execution

## Context

A worker can disappear after a provider accepts a request but before Relay commits its result. No database transaction can atomically include an external model provider.

## Decision

Promise durable at-least-once attempts. Recover expired leases and execute another attempt when completion was not persisted. Document that task code may run more than once.

## Alternatives considered

- Claiming exactly-once execution would be false across provider and application boundaries.
- At-most-once execution avoids duplicates but silently loses work after crashes.
- A full durable-effects system is valuable but beyond v0.1's AI-task scope.

## Consequences

Recovery is predictable and honest. Provider calls can be duplicated, so non-idempotent business side effects must remain outside tasks or use their own idempotency mechanism.
