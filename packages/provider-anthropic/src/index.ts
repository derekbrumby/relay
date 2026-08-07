import {
  RelayFailure,
  type AIProvider,
  type GenerateObjectInput,
  type GenerateTextInput,
  type ModelResult,
  type TokenUsage,
} from "@relay-ai/core";
import { z } from "zod";

export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
}

export interface AnthropicProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  apiVersion?: string;
  fetch?: typeof globalThis.fetch;
  pricing?: Record<string, ModelPrice>;
}

interface AnthropicResponse {
  id: string;
  model?: string;
  content?: Array<{ type: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
}

export function createAnthropicProvider(options: AnthropicProviderOptions = {}): AIProvider {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
  const request = options.fetch ?? globalThis.fetch;
  const baseUrl = (options.baseUrl ?? "https://api.anthropic.com/v1").replace(/\/$/, "");

  const generate = async (
    input: GenerateTextInput,
    schema?: unknown,
  ): Promise<ModelResult<string>> => {
    if (!apiKey)
      throw new RelayFailure({
        kind: "application_error",
        retryable: false,
        message: "ANTHROPIC_API_KEY is not configured",
        provider: "anthropic",
        model: input.model,
      });
    const response = await request(`${baseUrl}/messages`, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": options.apiVersion ?? "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        max_tokens: input.maxOutputTokens ?? 4_096,
        messages: [{ role: "user", content: input.prompt }],
        ...(input.system === undefined ? {} : { system: input.system }),
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(schema === undefined
          ? {}
          : { output_config: { format: { type: "json_schema", schema } } }),
        ...(input.metadata === undefined ? {} : { metadata: { user_id: input.metadata.userId } }),
      }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (!response.ok) throw await apiFailure(response, input.model);
    const body = (await response.json()) as AnthropicResponse;
    const text = body.content?.find((item) => item.type === "text")?.text;
    if (!text)
      throw new RelayFailure({
        kind: "provider_error",
        retryable: false,
        message: "Anthropic returned no text output",
        provider: "anthropic",
        model: input.model,
      });
    const usage = mapUsage(body.usage);
    return {
      value: text,
      provider: "anthropic",
      model: body.model ?? input.model,
      providerRequestId: body.id,
      ...(usage ? { usage } : {}),
      ...costFields(body.model ?? input.model, usage, options.pricing),
    };
  };

  return {
    id: "anthropic",
    generateText: (input) => generate(input),
    generateObject: async <T>(input: GenerateObjectInput<T>) => {
      const result = await generate(input, z.toJSONSchema(input.schema));
      let parsed: unknown;
      try {
        parsed = JSON.parse(result.value);
      } catch (error) {
        throw new RelayFailure(
          {
            kind: "schema_validation",
            retryable: true,
            message: "Anthropic returned invalid JSON",
            provider: "anthropic",
            model: input.model,
          },
          { cause: error },
        );
      }
      const value = await input.schema.safeParseAsync(parsed);
      if (!value.success)
        throw new RelayFailure({
          kind: "schema_validation",
          retryable: true,
          message: "Anthropic output did not match the requested schema",
          provider: "anthropic",
          model: input.model,
          details: value.error.issues,
        });
      return { ...result, value: value.data };
    },
  };
}

function mapUsage(usage: AnthropicResponse["usage"]): TokenUsage | undefined {
  if (!usage) return undefined;
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    ...(usage.cache_read_input_tokens === undefined
      ? {}
      : { cachedInputTokens: usage.cache_read_input_tokens }),
  };
}

function costFields(
  model: string,
  usage: TokenUsage | undefined,
  pricing: AnthropicProviderOptions["pricing"],
) {
  const price = pricing?.[model];
  if (!usage || !price) return {};
  return {
    estimatedCost:
      (usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion) /
      1_000_000,
  };
}

async function apiFailure(response: Response, model: string): Promise<RelayFailure> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string; type?: string };
  };
  const kind =
    response.status === 429
      ? "rate_limit"
      : response.status === 408 || response.status === 504
        ? "timeout"
        : "provider_error";
  return new RelayFailure({
    kind,
    retryable: response.status === 429 || response.status === 408 || response.status >= 500,
    message: body.error?.message ?? `Provider request failed with status ${response.status}`,
    provider: "anthropic",
    model,
    ...(body.error?.type === undefined ? {} : { code: body.error.type }),
  });
}
