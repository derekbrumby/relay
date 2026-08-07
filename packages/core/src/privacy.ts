const SECRET_KEY = /(?:api[-_]?key|authorization|password|secret|token|ssn)/i;

export function redactSecrets(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => redactSecrets(entry, seen));

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      SECRET_KEY.test(key) ? "[REDACTED]" : redactSecrets(entry, seen),
    ]),
  );
}
