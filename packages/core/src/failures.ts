import type { FailureKind, RelayFailureShape } from "./types.js";

export class RelayFailure extends Error implements RelayFailureShape {
  readonly kind: FailureKind;
  readonly retryable: boolean;
  readonly provider?: string;
  readonly model?: string;
  readonly code?: string;
  readonly details?: unknown;

  constructor(failure: RelayFailureShape, options?: ErrorOptions) {
    super(failure.message, options);
    this.name = "RelayFailure";
    this.kind = failure.kind;
    this.retryable = failure.retryable;
    if (failure.provider !== undefined) this.provider = failure.provider;
    if (failure.model !== undefined) this.model = failure.model;
    if (failure.code !== undefined) this.code = failure.code;
    if (failure.details !== undefined) this.details = failure.details;
  }
}

export function classifyFailure(error: unknown): RelayFailure {
  if (error instanceof RelayFailure) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new RelayFailure(
      { kind: "timeout", retryable: true, message: "The attempt timed out" },
      { cause: error },
    );
  }

  const candidate = error as { status?: number; code?: string; name?: string; message?: string };
  if (candidate?.status === 429 || candidate?.code === "rate_limit_exceeded") {
    return new RelayFailure(
      { kind: "rate_limit", retryable: true, message: sanitizeErrorMessage(candidate.message) },
      { cause: error },
    );
  }
  if (candidate?.status !== undefined && (candidate.status >= 500 || candidate.status === 408)) {
    return new RelayFailure(
      {
        kind: candidate.status === 408 ? "timeout" : "provider_error",
        retryable: true,
        message: sanitizeErrorMessage(candidate.message),
      },
      { cause: error },
    );
  }
  return new RelayFailure(
    {
      kind: "application_error",
      retryable: false,
      message: sanitizeErrorMessage(candidate?.message),
    },
    { cause: error },
  );
}

export function sanitizeErrorMessage(message: unknown): string {
  const safe = typeof message === "string" ? message : "Unknown error";
  return safe
    .replace(/(?:sk|key|token|secret|password)[-_a-z0-9]{12,}/gi, "[REDACTED]")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 2_000);
}

export function serializeFailure(failure: RelayFailureShape): RelayFailureShape {
  return {
    kind: failure.kind,
    retryable: failure.retryable,
    message: sanitizeErrorMessage(failure.message),
    ...(failure.provider === undefined ? {} : { provider: failure.provider }),
    ...(failure.model === undefined ? {} : { model: failure.model }),
    ...(failure.code === undefined ? {} : { code: failure.code }),
  };
}
