# ADR 0001: Use PostgreSQL for durability

## Context

Relay needs transactional enqueueing, deduplication, ordered attempt history, safe concurrent claims, and flexible metadata. The v1 operator should run as little infrastructure as possible.

## Decision

Use PostgreSQL as the queue and system of record. Store structured task data in relational columns and payload/typed error data in JSONB. Do not require Redis.

## Alternatives considered

- Redis offers fast queue primitives but adds a second consistency boundary and another service.
- SQLite is excellent locally but does not offer the multi-worker row-locking model Relay needs.
- A hosted queue improves scale but weakens the local-first, open-source deployment model.

## Consequences

Operators get one familiar durable dependency and transactional invariants. Polling and table growth require indexes, retention, and routine PostgreSQL care. Relay is not optimized for extreme queue throughput.
