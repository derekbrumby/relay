# Privacy, telemetry, and logging

Relay creates this span hierarchy:

```text
relay.task
  └── relay.attempt
        └── ai.generate
```

Spans contain task and run IDs, attempt number, provider, model, token counts, estimated cost, and failure kind. Raw prompts, inputs, and outputs are excluded by default.

Tasks can opt in and redact first:

```ts
telemetry: { captureInput: true, captureOutput: false },
redact: ({ input }) => ({ documentLength: input.text.length, ssn: "[REDACTED]" }),
```

Relay's database is different from telemetry: durable workers require the task input to execute after the caller exits, so the database can contain raw inputs and successful outputs. Treat it as sensitive application storage. Limit access, use encrypted disks and TLS, define retention, and avoid enabling dashboard exposure without authentication.

Structured logs receive identifiers and operational metadata, not task payloads. Keys named like password, token, secret, API key, or SSN are recursively redacted. Error messages are length-limited and common bearer/key forms are removed before persistence.

Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces` to export to the bundled Jaeger service.
