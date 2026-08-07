import { SpanStatusCode, trace, type Attributes, type Span, type Tracer } from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";

export interface RelaySpan {
  readonly traceId: string;
  setAttributes(attributes: Attributes): void;
  recordException(error: Error): void;
  fail(message?: string): void;
}

export interface RelayTelemetry {
  withSpan<T>(
    name: string,
    attributes: Attributes,
    fn: (span: RelaySpan) => Promise<T>,
  ): Promise<T>;
}

class OpenTelemetrySpan implements RelaySpan {
  constructor(private readonly span: Span) {}
  get traceId(): string {
    return this.span.spanContext().traceId;
  }
  setAttributes(attributes: Attributes): void {
    this.span.setAttributes(attributes);
  }
  recordException(error: Error): void {
    this.span.recordException(error);
  }
  fail(message?: string): void {
    this.span.setStatus({
      code: SpanStatusCode.ERROR,
      ...(message === undefined ? {} : { message }),
    });
  }
}

export function createRelayTelemetry(
  tracer: Tracer = trace.getTracer("@relay-ai/runtime"),
): RelayTelemetry {
  return {
    withSpan: (name, attributes, fn) =>
      tracer.startActiveSpan(name, { attributes }, async (span) => {
        const relaySpan = new OpenTelemetrySpan(span);
        try {
          return await fn(relaySpan);
        } catch (error) {
          const normalized = error instanceof Error ? error : new Error(String(error));
          relaySpan.recordException(normalized);
          relaySpan.fail(normalized.message);
          throw error;
        } finally {
          span.end();
        }
      }),
  };
}

export const noopTelemetry: RelayTelemetry = {
  withSpan: async (_name, _attributes, fn) =>
    fn({
      traceId: "",
      setAttributes() {},
      recordException() {},
      fail() {},
    }),
};

export interface TelemetrySdk {
  telemetry: RelayTelemetry;
  shutdown(): Promise<void>;
}

export function initializeOpenTelemetry(
  options: {
    serviceName?: string;
    endpoint?: string;
  } = {},
): TelemetrySdk {
  const exporter = new OTLPTraceExporter({
    url:
      options.endpoint ??
      process.env.OTEL_EXPORTER_OTLP_ENDPOINT ??
      "http://localhost:4318/v1/traces",
  });
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: options.serviceName ?? "relay-worker",
    }),
    spanProcessors: [new BatchSpanProcessor(exporter)],
  });
  provider.register();
  return {
    telemetry: createRelayTelemetry(trace.getTracer("@relay-ai/runtime", "0.1.0")),
    shutdown: () => provider.shutdown(),
  };
}
