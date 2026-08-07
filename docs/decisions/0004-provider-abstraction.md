# ADR 0004: Use a thin provider abstraction

## Context

Retry, tracing, tokens, and failure classification are common across providers, while request capabilities and model identifiers differ.

## Decision

Normalize `generateText`, `generateObject`, result usage, and typed errors. Route explicit `provider/model` references through a registry. Keep provider-specific options at the adapter boundary rather than inventing one universal model API.

## Alternatives considered

- Depending on a broad AI framework adds concepts and couples Relay's runtime to its release cycle.
- A lowest-common-denominator request object would hide useful provider capabilities.
- Direct provider calls in tasks prevent common retry and observability behavior.

## Consequences

The runtime can apply one reliability model and add providers independently. Advanced provider capabilities require adapter extensions or custom providers rather than leaking into core.
