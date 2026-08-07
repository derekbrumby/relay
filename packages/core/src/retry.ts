import type { BackoffOptions, BackoffType, FailureKind, RetryOptions } from "./types.js";

const DEFAULT_RETRY_ON: FailureKind[] = [
  "provider_error",
  "rate_limit",
  "timeout",
  "schema_validation",
];

export function shouldRetry(
  kind: FailureKind,
  completedAttempts: number,
  options: RetryOptions = {},
  fallbackCount = 0,
): boolean {
  const primaryAttempts = options.attempts ?? 3;
  const totalAttempts = primaryAttempts + fallbackCount;
  return (options.retryOn ?? DEFAULT_RETRY_ON).includes(kind) && completedAttempts < totalAttempts;
}

export function computeBackoffMs(
  attemptNumber: number,
  backoff: BackoffType | BackoffOptions = "exponential",
  random: () => number = Math.random,
): number {
  const options: BackoffOptions = typeof backoff === "string" ? { type: backoff } : backoff;
  const initialMs = options.initialMs ?? 500;
  const maxMs = options.maxMs ?? 30_000;
  const retryIndex = Math.max(1, attemptNumber);

  const raw =
    options.type === "fixed"
      ? initialMs
      : options.type === "linear"
        ? initialMs * retryIndex
        : initialMs * 2 ** (retryIndex - 1);
  const bounded = Math.min(maxMs, raw);
  return options.jitter ? Math.floor(bounded * (0.5 + random() * 0.5)) : bounded;
}

export function modelForAttempt(
  primary: string | undefined,
  fallbackModels: readonly string[],
  primaryAttempts: number,
  attemptNumber: number,
  discoveredPrimary?: string,
): string | undefined {
  if (attemptNumber <= primaryAttempts) return primary ?? discoveredPrimary;
  return fallbackModels[attemptNumber - primaryAttempts - 1];
}
