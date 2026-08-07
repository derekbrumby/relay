# ADR 0005: Model telemetry as task, attempt, and generation spans

## Context

A single run can include several model attempts. A flat span cannot explain backoff, provider fallback, validation, or application work.

## Decision

Emit `relay.task` as the run operation, a `relay.attempt` child for each durable attempt, and `ai.generate` around the provider request. Attach stable identifiers, provider/model, tokens, cost, and failure kind.

## Alternatives considered

- One span per run hides retry timing and provider boundaries.
- Provider spans without a Relay parent lose task-level causality.
- A proprietary tracing backend conflicts with the open-source deployment model.

## Consequences

Any OpenTelemetry backend can explain the execution. High-attempt runs create more spans, and exporters must be configured with suitable sampling and retention.
