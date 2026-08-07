import type { AIProvider, AnyTask, Logger } from "@relay-ai/core";

export interface RelayConfig {
  databaseUrl?: string;
  tasks: readonly AnyTask[];
  providers: readonly AIProvider[];
  logger?: Logger;
  worker?: {
    leaseMs?: number;
    pollIntervalMs?: number;
  };
  dashboard?: {
    port?: number;
  };
  telemetry?: {
    enabled?: boolean;
    endpoint?: string;
    serviceName?: string;
  };
}

export function defineConfig(config: RelayConfig): RelayConfig {
  return config;
}
