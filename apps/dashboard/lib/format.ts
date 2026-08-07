export function formatDuration(ms?: number): string {
  if (ms === undefined) return "—";
  return ms < 1_000 ? `${ms}ms` : `${(ms / 1_000).toFixed(1)}s`;
}

export function formatRelative(date: Date): string {
  const seconds = Math.round((Date.now() - date.getTime()) / 1_000);
  if (seconds < 60) return `${Math.max(0, seconds)}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString();
}

export function formatTokens(input?: number, output?: number): string {
  if (input === undefined && output === undefined) return "—";
  return new Intl.NumberFormat("en-US").format((input ?? 0) + (output ?? 0));
}

export function formatCost(value?: number): string {
  return value === undefined ? "—" : `$${value.toFixed(value < 0.01 ? 4 : 2)}`;
}
