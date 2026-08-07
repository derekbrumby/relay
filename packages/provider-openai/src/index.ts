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

export interface OpenAIProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  pricing?: Record<string, ModelPrice>;
  store?: boolean;
}

interface OpenAIResponse {
  id: string;
  output_text?: string;
  output?: Array<{ content?: Array<{ type: string; text?: string; refusal?: string }> }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
  };
}

export function createOpenAIProvider(options: OpenAIProviderOptions = {}): AIProvider {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  const request = options.fetch ?? globalThis.fetch;
  const baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");

  const generate = async (
    input: GenerateTextInput,
    format?: { name: string; schema: unknown },
  ): Promise<ModelResult<string>> => {
    if (!apiKey)
      throw new RelayFailure({
        kind: "application_error",
        retryable: false,
        message: "OPENAI_API_KEY is not configured",
        provider: "openai",
        model: input.model,
      });
    const response = await request(`${baseUrl}/responses`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        input: [
          ...(input.system ? [{ role: "developer", content: input.system }] : []),
          { role: "user", content: input.prompt },
        ],
        store: options.store ?? false,
        ...(input.maxOutputTokens === undefined
          ? {}
          : { max_output_tokens: input.maxOutputTokens }),
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(format
          ? {
              text: {
                format: {
                  type: "json_schema",
                  name: format.name,
                  schema: format.schema,
                  strict: true,
                },
              },
            }
          : {}),
        ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (!response.ok) throw await apiFailure(response, "openai", input.model);
    const body = (await response.json()) as OpenAIResponse;
    const text =
      body.output_text ??
      body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === "output_text")
        ?.text;
    const refusal = body.output
      ?.flatMap((item) => item.content ?? [])
      .find((item) => item.refusal)?.refusal;
    if (!text)
      throw new RelayFailure({
        kind: "provider_error",
        retryable: false,
        message: refusal ?? "OpenAI returned no text output",
        provider: "openai",
        model: input.model,
      });
    const usage = mapUsage(body.usage);
    return {
      value: text,
      provider: "openai",
      model: input.model,
      providerRequestId: body.id,
      ...(usage ? { usage } : {}),
      ...costFields(input.model, usage, options.pricing),
    };
  };

  return {
    id: "openai",
    generateText: (input) => generate(input),
    generateObject: async <T>(input: GenerateObjectInput<T>) => {
      const result = await generate(input, {
        name: input.schemaName ?? "relay_output",
        schema: z.toJSONSchema(input.schema),
      });
      let parsed: unknown;
      try {
        parsed = JSON.parse(result.value);
      } catch (error) {
        throw new RelayFailure(
          {
            kind: "schema_validation",
            retryable: true,
            message: "OpenAI returned invalid JSON",
            provider: "openai",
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
          message: "OpenAI output did not match the requested schema",
          provider: "openai",
          model: input.model,
          details: value.error.issues,
        });
      return { ...result, value: value.data };
    },
  };
}

function mapUsage(usage: OpenAIResponse["usage"]): TokenUsage | undefined {
  if (!usage) return undefined;
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    ...(usage.input_tokens_details?.cached_tokens === undefined
      ? {}
      : { cachedInputTokens: usage.input_tokens_details.cached_tokens }),
  };
}

function costFields(
  model: string,
  usage: TokenUsage | undefined,
  pricing: OpenAIProviderOptions["pricing"],
) {
  const price = pricing?.[model];
  if (!usage || !price) return {};
  return {
    estimatedCost:
      (usage.inputTokens * price.inputPerMillion + usage.outputTokens * price.outputPerMillion) /
      1_000_000,
  };
}

async function apiFailure(
  response: Response,
  provider: string,
  model: string,
): Promise<RelayFailure> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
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
    provider,
    model,
    ...(body.error?.code === undefined ? {} : { code: body.error.code }),
  });
}
