# ADR 0003: Scope idempotency to a task version

## Context

Applications frequently enqueue the same logical AI work after client retries or duplicate events. Inputs may be large or nondeterministic to hash, and “equivalent” is application-specific.

## Decision

Accept an explicit key and enforce uniqueness for `(task version, idempotency key)`. Return the existing run, including terminal runs. Do not infer keys from payloads.

## Alternatives considered

- Content hashing is surprising when irrelevant input changes and risky for sensitive data.
- Active-run-only uniqueness permits accidental recomputation after completion.
- Global keys collide between unrelated task contracts.

## Consequences

The application owns logical identity and can reason about replay. A caller that intends a fresh run must use a fresh key. This deduplicates Relay runs, not effects in other systems.
