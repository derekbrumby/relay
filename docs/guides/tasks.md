# Tasks, structured outputs, retries, fallback, and review

A task is a versioned contract. Zod infers application types and validates both edges of execution.

```ts
const classification = task({
  id: "classification",
  version: "1",
  input: Input,
  output: Output,
  model: "openai/gpt-5.6-terra",
  retry: {
    attempts: 3,
    backoff: { type: "exponential", initialMs: 500, maxMs: 30_000 },
    retryOn: ["rate_limit", "timeout", "provider_error", "schema_validation"],
  },
  fallback: { models: ["anthropic/claude-sonnet-4-5"] },
  run: ({ input, ai }) =>
    ai.generateObject({ model: "openai/gpt-5.6-terra", prompt: render(input), schema: Output }),
});
```

`attempts` is the primary model's attempt budget. After it is exhausted, each fallback receives one attempt in order. Retry occurs only when the failure is marked retryable and its kind is in `retryOn`.

Backoff supports fixed, linear, and exponential delay. Custom policies accept `initialMs`, `maxMs`, and optional jitter.

## Evaluation and review

Return `{ passed: false, reason }` to produce an `evaluation_failure`. Include that failure kind in `retryOn` only if a fresh sample can reasonably improve the result.

Return `review("low_confidence")` to stop automation. The run becomes `review_required`; a reviewer can approve the proposed or corrected output or reject it. Both actions become immutable review events.

Human-corrected output is trusted at the storage API boundary in v0.1. Applications exposing a remote review API should validate corrected output against the task schema before calling `approve`.
