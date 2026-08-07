import type { Logger } from "./types.js";
import { redactSecrets } from "./privacy.js";

export const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

export function createJsonLogger(write: (line: string) => void = console.log): Logger {
  const log = (level: string, event: string, fields: Record<string, unknown> = {}) => {
    write(
      JSON.stringify({
        level,
        event,
        ...(redactSecrets(fields) as Record<string, unknown>),
        timestamp: new Date().toISOString(),
      }),
    );
  };
  return {
    debug: (event, fields) => log("debug", event, fields),
    info: (event, fields) => log("info", event, fields),
    warn: (event, fields) => log("warn", event, fields),
    error: (event, fields) => log("error", event, fields),
  };
}
