# ADR 0006: Exclude payloads from telemetry by default

## Context

AI prompts routinely contain customer, health, financial, or proprietary data. Telemetry is copied, sampled, and retained differently from application storage.

## Decision

Never attach prompts, inputs, or outputs to spans by default. Require per-task capture opt-in and run the task redactor before capture. Sanitize error serialization and structured log fields. Treat PostgreSQL as the trusted durable payload boundary.

## Alternatives considered

- Capturing everything improves debugging but creates unacceptable accidental disclosure.
- Global redaction alone cannot understand each task's domain.
- Never persisting input conflicts with durable asynchronous execution unless an encrypted external payload store is added.

## Consequences

Default traces remain operationally useful without copying raw content. Deep debugging may require controlled database access. Teams must secure and retain the database according to payload sensitivity.
